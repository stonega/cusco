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

Pushing a `v*` tag builds and publishes the GitHub release artifacts. Publish
Fedora COPR builds from your local machine after publishing each release;
GitHub Actions does not submit COPR builds or need COPR credentials.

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
