import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

import { savePastedImageTexture } from './chat/attachments.js';
import { isImageAttachmentName } from './composer/attachmentPresentation.js';

const prompts = new Map([
    ['ask', ''],
    ['summarize', 'Summarize the selected documents.'],
    ['translate', 'Translate the selected documents into '],
    ['analyze', 'Analyze the selected images.'],
    ['organize', 'Propose a plan to organize the selected items. Show me the changes and ask for confirmation before modifying anything.'],
    ['folder', ''],
]);

export function parseDesktopCommand(args) {
    if (args.every(arg => arg === '--new-chat' || arg === '--quick-prompt'))
        return { newChat: args.includes('--new-chat'), quick: args.includes('--quick-prompt') };
    const [option, action, ...paths] = args;
    if (option !== '--quick-prompt' || !prompts.has(action) || !paths.length
        || !paths.every(path => GLib.path_is_absolute(path)))
        return null;
    return { quick: true, text: prompts.get(action), paths: [...new Set(paths)] };
}

export function inspectPath(path) {
    const info = Gio.File.new_for_path(path).query_info(
        'standard::type,standard::size,access::can-read', Gio.FileQueryInfoFlags.NONE, null,
    );
    const directory = info.get_file_type() === Gio.FileType.DIRECTORY;
    if (!directory && info.get_file_type() !== Gio.FileType.REGULAR)
        throw new Error('Only regular files and folders can be attached.');
    if (!info.get_attribute_boolean('access::can-read'))
        throw new Error('Cannot read ' + path);
    if (!directory && info.get_size() > 32 * 1024 * 1024)
        throw new Error('Attachment exceeds 32 MiB: ' + path);
    return { path, directory, size: info.get_size(), name: GLib.path_get_basename(path) };
}

export function prepareQuickPrompt({ text, items, agent }, controller) {
    const files = [];
    const folders = [];
    const images = [];
    let total = 0;
    for (const item of items) {
        if (item.texture) {
            images.push(item.texture);
            continue;
        }
        const { path, directory, size } = inspectPath(item.path);
        if (directory !== item.directory)
            throw new Error('The selection changed. Select the items again.');
        if (directory) {
            folders.push(path);
            continue;
        }
        total += size;
        if (total > 64 * 1024 * 1024)
            throw new Error('Selected files exceed 64 MiB.');
        files.push(path);
    }
    if ((images.length || files.some(isImageAttachmentName)) && !controller.supportsImages())
        throw new Error(controller.unsupportedMessage());
    const attachments = files.map(path => controller.createAttachmentFromPath(path));
    for (const texture of images) {
        const path = savePastedImageTexture(texture);
        attachments.push({ kind: 'image', path, name: GLib.path_get_basename(path) });
    }
    if (folders.length)
        text += '\n\nSelected folders: ' + JSON.stringify(folders);
    return {
        text, attachments, agent,
        workingDirectory: agent && folders.length === 1 ? folders[0] : '',
    };
}
