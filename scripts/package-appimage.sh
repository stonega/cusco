#!/usr/bin/env bash
set -euo pipefail

output=$(realpath -m "${1:?Specify the output .AppImage path}")
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
id=io.github.stonega.Cusco
app="$work/AppDir"

# Allow an offline build with the same verified tools as CI.
fetch() {
    local name=$1 url=$2 checksum=$3
    if [[ -n ${APPIMAGE_TOOLS_DIR:-} ]]; then
        cp "$APPIMAGE_TOOLS_DIR/$name" "$work/$name"
    else
        curl --fail --silent --show-error --location --retry 3 "$url" -o "$work/$name"
    fi
    echo "$checksum  $work/$name" | sha256sum --check -
}
arch=$(uname -m)
case "$arch" in
    x86_64)
        tool_hash=ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0
        runtime_hash=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d ;;
    aarch64)
        tool_hash=f0837e7448a0c1e4e650a93bb3e85802546e60654ef287576f46c71c126a9158
        runtime_hash=00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444 ;;
    *) echo "Unsupported AppImage architecture: $arch" >&2; exit 1 ;;
esac
fetch appimagetool "https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-$arch.AppImage" "$tool_hash"
fetch runtime "https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-$arch" "$runtime_hash"
chmod +x "$work/appimagetool"

packaging/stage-source.sh "$work/source"
meson setup "$work/build" "$work/source" --prefix=/usr
meson install -C "$work/build" --destdir "$app"
packaging/appimage/bundle-runtime.sh "$app"
install -Dm755 packaging/appimage/AppRun "$app/AppRun"
install -Dm644 LICENSE "$app/usr/share/doc/cusco/LICENSE"
install -Dm644 THIRD_PARTY_NOTICES.md "$app/usr/share/doc/cusco/THIRD_PARTY_NOTICES.md"
ln -s "usr/share/applications/$id.desktop" "$app/$id.desktop"
ln -s "usr/share/icons/hicolor/256x256/apps/$id.png" "$app/$id.png"
ln -s "$id.png" "$app/.DirIcon"

# No FUSE or host installation is required on the build runner.
ARCH="$arch" "$work/appimagetool" --appimage-extract-and-run --runtime-file "$work/runtime" \
    "$app" "$work/Cusco.AppImage"
unset CUSCO_REPOSITORY_ROOT XDG_CONFIG_HOME XDG_CACHE_HOME XDG_STATE_HOME
export HOME="$work/home" XDG_DATA_HOME="$work/cusco-package-test"
export CUSCO_PKGDATADIR="$PWD/tests/packaging"
mkdir -p "$HOME"
for phase in first restart; do
    "$work/Cusco.AppImage" --appimage-extract-and-run "$phase"
done
mkdir -p "$(dirname "$output")"
install -m755 "$work/Cusco.AppImage" "$output"
