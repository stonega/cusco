# Cusco GNOME integration preview

This archive is for manual testing in a separate GNOME account. It includes
the Shell extension, its shortcut schema and the Nautilus menu. The extensions
run on the host. Review them before enabling them. Use a profile without an
existing native Cusco installation or a second copy of the extension.

1. Install the matching Flatpak or download and mark the AppImage executable.
   Ensure `~/.local/bin` is on the desktop session's PATH.
2. Copy the contents of `common/` into `~/.local/`. Select one additional
   directory. For Flatpak, copy the contents of `flatpak/` there. For AppImage,
   copy the contents of `appimage/` there and create a symlink called
   `~/.local/bin/cusco` pointing to the AppImage. Keep its target up to date.
3. Run `glib-compile-schemas ~/.local/share/glib-2.0/schemas`. Install
   `nautilus-python` or `python3-nautilus` for the Files menu. Log out and
   back in, then enable **Cusco Computer Use** in GNOME Extensions.
4. Check Super+Shift+Enter, the top-bar task list and **Ask Cusco** in Files.
   The Flatpak launcher forwards selected paths with temporary read/write
   access through the document portal. This does not enable desktop control
   or give Cusco access to arbitrary host commands.

To remove the integration, disable the extension, remove only the files added
above, recompile the schemas and log back in. Keep your application data.
