# Setup

## Dependencies

Cusco uses GJS, GTK 4, libadwaita, GtkSourceView 5, WebKitGTK 6.0, libsecret, libsoup 3, GNOME Online Accounts, Meson, and Ninja. WebKitGTK is used only for sandboxed HTML artifacts; the application shell remains native GTK/libadwaita.

Fedora provides the required GTK 4 WebKit and GOA runtimes as `webkitgtk6.0` and `gnome-online-accounts-libs`. Debian and Ubuntu provide their GObject-introspection bindings as `gir1.2-webkit-6.0` and `gir1.2-goa-1.0`.

Quick smoke check:

```sh
scripts/check.sh
```

Run the current shell:

```sh
gjs -m src/main.js
```

## Built-in Web Search

Cusco's default fallback queries DuckDuckGo's non-JavaScript search page with
the existing libsoup runtime and normalizes its cited results in-process. No
API key, container, daemon, or additional dependency is required. Moderate
Safe Search remains enabled, DuckDuckGo is attributed in the transcript, and
sponsored results remain visibly labeled.

Providers → Web Search can instead select Exa Search or DeepSeek Search and
store an API key in Secret Service. DeepSeek Search uses the same stored key
as DeepSeek chat, or `DEEPSEEK_API_KEY` from the environment. Search works
even when the DeepSeek chat provider is disabled, and always uses the official
`https://api.deepseek.com/v1/tools/search` endpoint. See the
[DeepSeek Search API guide](https://api-docs.deepseek.com/guides/search/) for
search operators and account limits.

Configure and compile:

```sh
meson setup builddir
meson compile -C builddir
```

Install for the current user:

```sh
scripts/install-user.sh
```

The installer configures the build with the `$HOME/.local` prefix and refuses
to run as root, so it cannot overwrite the system-wide installation. To
perform the same steps manually:

```sh
meson setup --reconfigure builddir --prefix "$HOME/.local"
meson compile -C builddir
meson install -C builddir --no-rebuild
```

Build a system package from a fresh `/usr`-prefix build directory:

```sh
meson setup rpm-builddir --prefix /usr
meson compile -C rpm-builddir
DESTDIR="$PWD/rpm-root" meson install -C rpm-builddir --no-rebuild
```

## Release Automation

Pushing a `v*` tag runs the native checks and builds RPM, DEB, tar.zst,
x86_64 Flatpak and x86_64 AppImage packages. The release job waits for all
three build jobs, checks the files, generates and verifies `SHA256SUMS`, and
uses the matching section of `CHANGELOG.md` as the release notes. Prepare the
version and changelog before tagging.

Run **Build and Release** manually on a branch to test the portable packages
without publishing. Select **Also test the portable packages on native ARM64
runners** to include aarch64. Manual runs also produce a
[GNOME integration preview](../../packaging/gnome/README.md) and a Flatpak
manifest pinned to the selected commit for Flathub review. Test these using a
commit present in the upstream repository. Only x86_64 portable packages go
into a tagged release. Flathub submission and desktop integration testing
remain separate steps.

### Reproduce the portable builds

Use a clean Git checkout. Both scripts stage tracked application files with
their working-tree contents. Add new application files to Git before building.
Each script runs the packaged launcher twice with disposable user data to check
module imports, TLS, schemas, bundled and imported skills, and plugin state.

For Flatpak, install `flatpak-builder`, GNOME Platform 51 and GNOME SDK 51.
The manifest builds the Online Accounts client and introspection data needed
by the mail connectors. The sandbox grants network, display and graphics
access. The single-file bundle includes the Flathub runtime repository URL.

```sh
scripts/package-flatpak.sh "dist/Cusco-$(uname -m).flatpak"
```

For AppImage, use a clean Ubuntu 24.04 environment with the build dependencies
from the [workflow](../../.github/workflows/build-and-release.yml). The
packaging script expects Ubuntu's multiarch layout. It checks the hashes of
appimagetool and the type 2 runtime. Set `APPIMAGE_TOOLS_DIR` to a directory
containing `appimagetool` and `runtime` to use cached copies.

```sh
scripts/package-appimage.sh "dist/Cusco-$(uname -m).AppImage"
```

The AppImage keeps host glibc and prefers the host graphics stack. WebKitGTK
uses a relocated helper path and retains its process sandbox. After a WebKitGTK
upgrade, verify that the helper path still matches and test an HTML artifact
under the registered application ID. Test the main window, Quick Prompt,
attachments, key storage, local and HTTP MCP, and [desktop features](../user/desktop-tasks.md)
in a disposable GNOME profile before expanding support. The headless package
checks do not exercise graphical surfaces or real account credentials.

### Fedora COPR

Publish Fedora COPR builds from your local machine after publishing each
release. GitHub Actions does not submit COPR builds or need COPR credentials.

Install `copr-cli` locally. Sign in to the
[Fedora COPR API page](https://copr.fedorainfracloud.org/api/) and save the
complete generated configuration to `~/.config/copr` with permissions `600`.
Keep this file outside the repository. To rotate potentially exposed
credentials, select **Generate a new token** on that page and replace the
local configuration; generating a new token invalidates the old credentials.
Delete the obsolete `COPR_CONFIG` secret from the repository's GitHub Actions
settings.

From the repository, submit the published tag's spec with its release version
(replace `0.5.56` with the version being published):

```sh
(
  set -eu
  version=0.5.56
  spec_dir="$(mktemp -d)"
  trap 'rm -rf "$spec_dir"' EXIT
  git show "v${version}:cusco.spec" > "$spec_dir/cusco.spec"
  sed -i -E \
    -e "s/^(Version:[[:space:]]*).*/\\1${version}/" \
    -e 's/^(Release:[[:space:]]*).*/\11%{?dist}/' \
    "$spec_dir/cusco.spec"
  copr-cli build stonegate/cusco "$spec_dir/cusco.spec"
)
```

The command waits for the configured COPR builds to finish. Resolve any build
failures locally and retry the submission as needed.

## Schema Warnings During Install

Cusco installs one GSettings schema, `io.github.stonega.Cusco.gschema.xml`,
using the path `/io/github/stonega/Cusco/`. Warnings about deprecated
`/apps/`, `/desktop/`, or `/system/` paths in schemas such as IBus, Seahorse,
or `org.gnome.system.proxy` come from the host system schema cache step, not
from Cusco.

Validate Cusco's schema directly with:

```sh
glib-compile-schemas --strict --dry-run data
```

For distro packaging, install through `DESTDIR`; Meson skips live schema cache
updates in that mode and lets the package manager run its normal GLib schema
trigger. RPM specs should not add manual `%post` or `%postun`
`glib-compile-schemas` calls for Cusco; those compile every host schema and can
print unrelated system warnings as Cusco install output.

## Runtime Verification

Run `gjs -m tests/remote-provider-http-smoke.js` to exercise native loopback streaming, protocol reduction, interruption handling, and retry behavior without contacting external providers.
