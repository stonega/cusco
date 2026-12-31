#!/usr/bin/env bash
# Collect host-side GNOME files separately from the portable applications.
set -euo pipefail
build=${1:?Specify the configured Meson build directory}
id=io.github.stonega.Cusco
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
common="$work/common/share"
image="$work/appimage/share"
mkdir -p "$common/gnome-shell/extensions" "$image/dbus-1/services" dist
cp -r data/gnome-shell/extensions/cusco-computer-use@stonega "$common/gnome-shell/extensions/"
install -Dm644 "data/$id.gschema.xml" "$common/glib-2.0/schemas/$id.gschema.xml"
install -Dm644 data/nautilus/cusco.py "$common/nautilus-python/extensions/cusco.py"
glib-compile-schemas --strict --dry-run "$common/glib-2.0/schemas"

# Flatpak already exports its own desktop entry, icons and search provider.
install -Dm755 packaging/gnome/cusco-flatpak "$work/flatpak/bin/cusco"
install -Dm644 "$build/data/$id.desktop" "$image/applications/$id.desktop"
desktop-file-validate "$image/applications/$id.desktop"
install -Dm644 "data/$id.search-provider.ini" "$image/gnome-shell/search-providers/$id.search-provider.ini"
sed 's|^Exec=.*/cusco |Exec=/usr/bin/env cusco |' "$build/data/$id.service" > "$image/dbus-1/services/$id.service"
for icon in data/icons/hicolor/*/apps/"$id.png"; do
    install -Dm644 "$icon" "$image/${icon#data/}"
done
cp packaging/gnome/README.md LICENSE "$work/"
tar -C "$work" -czf dist/Cusco-gnome-integration.tar.gz README.md LICENSE common appimage flatpak
