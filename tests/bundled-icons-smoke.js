import Gio from 'gi://Gio?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import { createBundledIcon, getBundledIconForeground } from '../src/bundledIcons.js';

if (getBundledIconForeground() !== '#2e3436'
    || getBundledIconForeground({ dark: true }) !== '#deddda'
    || getBundledIconForeground({ highContrast: true }) !== '#000000'
    || getBundledIconForeground({ dark: true, highContrast: true }) !== '#ffffff') {
    throw new Error('Bundled icon theme foreground colors are invalid');
}

const resourceDirectory = Gio.File.new_for_path('data/resources');
const multicolorIconPalettes = new Map([
    ['plugins-symbolic.svg', ['#3584e4', '#9141ac', '#26a269', '#ff7800']],
    ['usage-symbolic.svg', ['#3584e4', '#ff7800', '#9141ac']],
]);
const files = resourceDirectory.enumerate_children(
    'standard::name,standard::type',
    Gio.FileQueryInfoFlags.NONE,
    null
);
let symbolicIconCount = 0;

for (let info = files.next_file(null); info; info = files.next_file(null)) {
    const filename = info.get_name();

    if (info.get_file_type() !== Gio.FileType.REGULAR || !filename.endsWith('-symbolic.svg'))
        continue;

    const icon = resourceDirectory.get_child(filename);
    const [, contents] = icon.load_contents(null);
    const svg = new TextDecoder().decode(contents);

    if (svg.includes('currentColor')) {
        throw new Error(
            `${filename} uses currentColor, which is not reliably resolved before `
            + 'GTK symbolic recoloring on Ubuntu'
        );
    }

    const multicolorPalette = multicolorIconPalettes.get(filename);
    if (multicolorPalette) {
        for (const color of multicolorPalette) {
            if (!svg.includes(color))
                throw new Error(`${filename} is missing its expected ${color} color`);
        }
        multicolorIconPalettes.delete(filename);
    } else if (!svg.includes('#2e3436')) {
        throw new Error(`${filename} does not use GTK's symbolic foreground base color`);
    }

    symbolicIconCount++;
}

if (symbolicIconCount === 0)
    throw new Error('No bundled symbolic SVG icons were checked');
if (multicolorIconPalettes.size > 0)
    throw new Error(`Missing bundled multicolor icons: ${[...multicolorIconPalettes.keys()].join(', ')}`);

files.close(null);

if (Gtk.init_check()) {
    for (const [button, file, size] of [
        [new Gtk.Button(), 'attachment-symbolic.svg', 16],
        [new Gtk.MenuButton(), 'prompt-symbolic.svg', 16],
        [new Gtk.Button(), 'plugins-symbolic.svg', 18],
    ]) {
        const icon = createBundledIcon(file, 'image-missing', { pixelSize: size });
        button.set_child(icon);
        button.allocate(64, 64, -1, null);
        if (!icon.get_paintable() || icon.get_width() !== size || icon.get_height() !== size)
            throw new Error(`${file} should stay ${size}×${size} inside a larger button`);
    }
}

print(`bundled icon smoke checks passed (${symbolicIconCount} icons)`);
