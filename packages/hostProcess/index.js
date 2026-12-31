import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

// Only restore the environment for a launcher running inside Cusco's own
// AppImage. A native Cusco can also be started by another AppImage.
const appDir = GLib.getenv('APPDIR');
export const appImageRoot = appDir && Gio.File.new_for_path(
    `${appDir}/usr/share/cusco/packages/hostProcess/index.js`,
).get_uri() === import.meta.url ? appDir : null;

export function hostWorkingDirectory() {
    const original = appImageRoot && GLib.getenv('CUSCO_APPIMAGE_CWD');
    if (original && GLib.file_test(original, GLib.FileTest.IS_DIR))
        return original;
    return appImageRoot ? GLib.get_home_dir() : GLib.get_current_dir();
}

export function createHostLauncher({ flags }) {
    if (!appImageRoot)
        return new Gio.SubprocessLauncher({ flags });

    const launcher = new Gio.SubprocessLauncher({
        flags: flags | Gio.SubprocessFlags.SEARCH_PATH_FROM_ENVP,
    });
    for (const name of [
        'PATH', 'GJS_PATH', 'GI_TYPELIB_PATH', 'XDG_DATA_DIRS', 'GIO_MODULE_DIR',
        'WEBKIT_INJECTED_BUNDLE_PATH', 'GDK_PIXBUF_MODULEDIR', 'GDK_PIXBUF_MODULE_FILE',
    ]) {
        const original = GLib.getenv(`CUSCO_HOST_${name}`);
        if (original === null)
            launcher.unsetenv(name);
        else
            launcher.setenv(name, original, true);
        launcher.unsetenv(`CUSCO_HOST_${name}`);
    }
    for (const name of ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD', 'CUSCO_APPIMAGE_CWD'])
        launcher.unsetenv(name);
    launcher.set_cwd(hostWorkingDirectory());
    return launcher;
}
