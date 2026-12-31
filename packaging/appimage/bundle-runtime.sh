#!/usr/bin/env bash
# Stage the Ubuntu 24.04 GJS runtime in an existing Meson DESTDIR.
set -euo pipefail
prefix="$1/usr"
lib="$prefix/lib"
system="/usr/lib/$(uname -m)-linux-gnu"
webkit=webkitgtk-6.0
pixbuf="$system/gdk-pixbuf-2.0"
mkdir -p "$lib"/{girepository-1.0,gio/modules,fallback} "$prefix/share/doc"

# GJS loads libraries by name from typelibs, so ldd on gjs alone misses them.
cp -L /usr/bin/gjs "$pixbuf/gdk-pixbuf-query-loaders" "$prefix/bin/"
cp "$system"/gjs/girepository-1.0/GjsPrivate-*.typelib "$lib/girepository-1.0/"
for namespace in Adw Atk Atspi DBus Gdk GdkPixbuf Gio GioUnix GLib GLibUnix GModule \
    GObject GIRepository Goa Graphene Gsk Gtk GtkSource HarfBuzz JavaScriptCore \
    Pango PangoCairo Secret Soup WebKit Xdp cairo fontconfig freetype2 xlib; do
    cp "$system/girepository-1.0/$namespace"-*.typelib "$lib/girepository-1.0/"
done
cp -L "$system"/{libadwaita-1.so.0,libatspi.so.0,libgoa-1.0.so.0,libgtk-4.so.1,libgtksourceview-5.so.0,libportal.so.1,libsecret-1.so.0,libsoup-3.0.so.0,libwebkitgtk-6.0.so.4} "$lib/"
cp "$system"/gio/modules/{libgiognutls,libdconfsettings}.so "$lib/gio/modules/"
gio-querymodules "$lib/gio/modules"
cp -r "$pixbuf/2.10.0/loaders" "$lib/"
test -f "$lib/loaders/libpixbufloader-svg.so"
mkdir "$lib/$webkit"
cp -r "$system/$webkit"/{WebKit*Process,injected-bundle} "$lib/$webkit/"

# Keep the host's dynamic loader and libc. Prefer the desktop's own graphics
# and C++ stack so newer drivers can resolve their Wayland and C++ symbols.
ldd "$prefix/bin/gjs" "$prefix/bin/gdk-pixbuf-query-loaders" "$lib"/*.so.* \
    "$lib/gio/modules/"*.so "$lib/loaders/"*.so "$lib/$webkit"/WebKit*Process \
    "$lib/$webkit"/injected-bundle/*.so > "$1/dependencies"
if grep 'not found' "$1/dependencies"; then exit 1; fi
awk '$2 == "=>" && $3 ~ /^\// {print $3}' "$1/dependencies" | sort -u |
while read -r path; do
    case "${path##*/}" in
        libc.so.*|libm.so.*|libdl.so.*|librt.so.*|libpthread.so.*|libresolv.so.*|libutil.so.*) continue ;;
        libGL*.so.*|libEGL.so.*|libgbm.so.*|libdrm*.so.*|libvulkan.so.*|libwayland-*.so.*|\
        libgcc_s.so.*|libstdc++.so.*|libfontconfig.so.*) cp -L "$path" "$lib/fallback/" ;;
        *) cp -L "$path" "$lib/" ;;
    esac
done
rm "$1/dependencies"

# RPATH on these executables keeps our libraries out of host Bash, hooks and MCP.
host_dirs="$system:/usr/lib64:/usr/lib"
for executable in "$prefix/bin/gjs" "$prefix/bin/gdk-pixbuf-query-loaders"; do
    patchelf --force-rpath --set-rpath "\$ORIGIN/../lib:$host_dirs:\$ORIGIN/../lib/fallback" "$executable"
done
for executable in "$lib/$webkit"/WebKit*Process; do
    patchelf --force-rpath --set-rpath "\$ORIGIN/..:$host_dirs:\$ORIGIN/../fallback" "$executable"
done

# Ubuntu WebKitGTK hardcodes its helper directory. Relocate that single
# NUL-terminated path, leaving the separate injected-bundle path untouched.
python3 - "$lib/libwebkitgtk-6.0.so.4" "$system/$webkit" <<'PY'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
original = sys.argv[2].encode() + b'\0'
relative = pathlib.Path(sys.argv[2]).name.encode()
data = path.read_bytes()
if data.count(original) != 1:
    raise SystemExit('Unexpected WebKitGTK helper directory layout')
path.write_bytes(data.replace(original, relative.ljust(len(original), b'\0')))
PY

cp -r /usr/share/gtksourceview-5 "$prefix/share/"
cp -r /usr/share/icons/Adwaita "$prefix/share/icons/"
cp /usr/share/icons/hicolor/index.theme "$prefix/share/icons/hicolor/"
cp /usr/share/glib-2.0/schemas/{org.gtk.gtk4.*,org.gnome.desktop.*,org.gnome.system.*}.xml \
    "$prefix/share/glib-2.0/schemas/"
glib-compile-schemas --strict "$prefix/share/glib-2.0/schemas"

# Include the dependency copyright and license notices from the build image.
cp -r /usr/share/common-licenses "$prefix/share/"
for notice in /usr/share/doc/*/copyright; do
    package=$(basename "$(dirname "$notice")")
    install -Dm644 "$notice" "$prefix/share/doc/$package/copyright"
done
