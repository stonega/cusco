import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango?version=1.0';

import { createBundledIcon } from './bundledIcons.js';
import { clipboardFormatsContainImage, composerHintPresentation } from './chat/presentation.js';
import { createAttachmentPreviewCard } from './composer/attachmentsController.js';
import { createAttachButton, createAttachmentRow, createComposerInput, isComposerSendKey } from './composer/widgets.js';
let quickPromptImageViewerModulePromise = null;
function loadQuickPromptImageViewerModule() {
    quickPromptImageViewerModulePromise ??= import('./imageEditor/window.js').catch((error) => {
        quickPromptImageViewerModulePromise = null;
        throw error;
    });
    return quickPromptImageViewerModulePromise;
}
import { AppSettingsStore } from './settings/appSettings.js';
import { inspectPath } from './quickPromptContext.js';

function button(icon, label, activate) {
    const child = new Gtk.Button({ icon_name: icon, tooltip_text: label });
    child.add_css_class('flat');
    child.add_css_class('circular');
    child.update_property([Gtk.AccessibleProperty.LABEL], [label]);
    child.connect('clicked', activate);
    return child;
}

export class QuickPrompt {
    constructor(application, submit) {
        this._submit = submit;
        this._items = [];
        this._cancel = new Gio.Cancellable();
        this.window = new Adw.Window({
            application, title: 'Ask Cusco', default_width: 540, resizable: false,
        });
        this.window.connect('close-request', () => {
            this._cancel.cancel();
            return false;
        });
        this._settings = application.mainWindow?._appSettings ?? new AppSettingsStore();
        const toolbar = new Adw.ToolbarView();
        this.window.set_content(toolbar);
        const header = new Adw.HeaderBar();
        header.set_title_widget(new Adw.WindowTitle({ title: this.window.title }));
        const agentRow = new Gtk.Box({ spacing: 8, margin_start: 6 });
        this._agent = new Gtk.Switch({ active: true, valign: Gtk.Align.CENTER, tooltip_text: 'Agent' });
        this._agent.update_property([Gtk.AccessibleProperty.LABEL], ['Agent']);
        agentRow.append(new Gtk.Label({ label: 'Agent' }));
        agentRow.append(this._agent);
        header.pack_start(agentRow);
        toolbar.add_top_bar(header);

        const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
        box.add_css_class('cusco-floating-composer');
        toolbar.set_content(box);
        const attachments = createAttachmentRow();
        this._rows = attachments.attachmentPreviewList;
        this._selection = attachments.attachmentRow;
        box.append(this._selection);

        const input = createComposerInput(new Gtk.TextBuffer());
        this._editor = input.composer;
        this._editor.update_property([Gtk.AccessibleProperty.LABEL], ['Message Cusco']);
        input.composerScroller.set_vexpand(true);
        box.append(input.frame);
        this._error = new Gtk.Label({
            xalign: 0, wrap: true, visible: false, max_width_chars: 58,
            wrap_mode: Pango.WrapMode.WORD_CHAR,
        });
        this._error.add_css_class('error');
        box.append(this._error);

        const bar = input.composerInlineControls;
        bar.append(createAttachButton(() => this._chooseFiles()));
        bar.append(button('edit-paste-symbolic', 'Paste clipboard', () => this._paste(false)));
        bar.append(button('edit-select-all-symbolic', 'Paste selected text', () => this._paste(true)));
        bar.append(button('camera-photo-symbolic', 'Capture a window, area or screen', () => this._capture()));

        this._send = button('mail-send-symbolic', 'Send', () => this._sendPrompt());
        this._send.set_child(createBundledIcon('paper-plane-symbolic.svg', 'mail-send-symbolic'));
        this._send.set_sensitive(false);
        const sendBox = new Gtk.Box({
            halign: Gtk.Align.END, valign: Gtk.Align.END, margin_end: 8, margin_bottom: 5,
        });
        sendBox.add_css_class('cusco-composer-inline-controls');
        sendBox.append(this._send);
        input.footer.append(sendBox);
        this._editor.buffer.connect('changed', () => {
            input.composerPlaceholder.set_visible(!this._editor.buffer.text);
            this._send.set_sensitive(Boolean(this._editor.buffer.text.trim()));
            this._error.hide();
        });
        this.window.connect('notify::is-active', () => {
            if (this.window.is_active)
                this._syncPreferences();
        });
        const keys = new Gtk.EventControllerKey();
        keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
        keys.connect('key-pressed', (_controller, key, _code, state) => {
            if (key === Gdk.KEY_Escape) {
                this.window.close();
                return true;
            }
            if (this._editor.has_focus && isComposerSendKey(key, state, this._settings.sendWithEnter)) {
                this._sendPrompt();
                return true;
            }
            return false;
        });
        this.window.add_controller(keys);
    }

    _syncPreferences() {
        this._settings = this.window.application.mainWindow?._appSettings ?? this._settings;
        this._send.set_tooltip_text(composerHintPresentation(this._settings.sendWithEnter, false, false).label);
        for (const [name, enabled] of [
            ['cusco-high-contrast', this._settings.highContrastEnabled],
            ['cusco-reduced-motion', this._settings.reducedMotionEnabled],
        ]) {
            if (enabled)
                this.window.add_css_class(name);
            else
                this.window.remove_css_class(name);
        }
    }

    present({ paths = [], text = '' } = {}) {
        this._syncPreferences();
        this.window.present();
        this.focus();
        if (text && !this._editor.buffer.text)
            this._editor.buffer.set_text(text, -1);
        if (paths.length)
            this._addFiles(paths);
    }

    focus() {
        this._editor.grab_focus();
    }

    _showError(error) {
        if (this._cancel.is_cancelled() || error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
            return;
        this._error.set_label(error.message);
        this._error.show();
    }

    _addFiles(paths) {
        try {
            const items = paths.map(inspectPath);
            for (const item of items) {
                if (!this._items.some(other => other.path === item.path))
                    this._addItem(item);
            }
        } catch (error) {
            this._showError(error);
        }
    }

    _addItem(item) {
        this._items.push(item);
        const row = createAttachmentPreviewCard(item, {
            onOpen: (image) => {
                loadQuickPromptImageViewerModule()
                    .then(({ presentImageViewer }) => presentImageViewer({ parent: this.window, image }))
                    .catch((error) => logError(error, 'Failed to open image viewer'));
            },
            onRemove: () => {
                this._items.splice(this._items.indexOf(item), 1);
                this._rows.remove(row);
                this._selection.set_visible(this._items.length > 0);
                this.focus();
            },
        });
        this._rows.append(row);
        this._selection.show();
    }

    _chooseFiles() {
        const dialog = new Gtk.FileDialog({ title: 'Attach Files' });
        dialog.open_multiple(this.window, this._cancel, (_source, result) => {
            try {
                const files = dialog.open_multiple_finish(result);
                const paths = [];
                for (let i = 0; i < files.get_n_items(); i++) {
                    const path = files.get_item(i).get_path();
                    if (!path)
                        throw new Error('Only local files can be attached.');
                    paths.push(path);
                }
                this._addFiles(paths);
            } catch (error) {
                if (!error.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                    this._showError(error);
            }
        });
    }

    _paste(primary) {
        const display = this.window.get_display();
        const clipboard = primary ? display.get_primary_clipboard() : display.get_clipboard();
        const image = !primary && clipboardFormatsContainImage(clipboard.get_formats());
        const finish = (source, result) => {
            if (this._cancel.is_cancelled())
                return;
            try {
                if (image) {
                    const texture = source.read_texture_finish(result);
                    if (!texture)
                        throw new Error('No image on the clipboard.');
                    this._addItem({ texture, name: 'Clipboard image' });
                } else {
                    const text = source.read_text_finish(result);
                    if (!text)
                        throw new Error(primary ? 'No text selected.' : 'No text on the clipboard.');
                    this._editor.buffer.insert_at_cursor(text, -1);
                }
                this.focus();
            } catch (error) {
                this._showError(error);
            }
        };
        if (image)
            clipboard.read_texture_async(this._cancel, finish);
        else
            clipboard.read_text_async(this._cancel, finish);
    }

    async _capture() {
        try {
            const { default: Xdp } = await import('gi://Xdp?version=1.0').catch(() => {
                throw new Error('Install libportal to capture screenshots.');
            });
            if (this._cancel.is_cancelled())
                return;
            const portal = new Xdp.Portal();
            this.window.hide();
            const uri = await new Promise((resolve, reject) => {
                portal.take_screenshot(null, Xdp.ScreenshotFlags.INTERACTIVE, this._cancel, (source, result) => {
                    try {
                        resolve(source.take_screenshot_finish(result));
                    } catch (error) {
                        reject(error);
                    }
                });
            });
            if (uri && !this._cancel.is_cancelled()) {
                const texture = Gdk.Texture.new_from_file(Gio.File.new_for_uri(uri));
                this._addItem({ texture, name: 'Screenshot' });
            }
        } catch (error) {
            this._showError(error);
        } finally {
            if (!this._cancel.is_cancelled())
                this.present();
        }
    }

    _sendPrompt() {
        const text = this._editor.buffer.text.trim();
        if (!text)
            return;
        try {
            this._submit({ text, items: this._items, agent: this._agent.active });
            this.window.close();
        } catch (error) {
            this._showError(error);
        }
    }
}
