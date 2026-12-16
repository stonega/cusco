import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import { APP_ID } from './appInfo.js';
import { CuscoWindow } from './window.js';
import { DesktopTasks } from './desktopTasks.js';
import { QuickPrompt } from './quickPrompt.js';
import { parseDesktopCommand } from './quickPromptContext.js';
import { installSearchProvider } from './searchProvider.js';
import { getDefaultCatalogService } from './providers/catalog.js';

export { APP_ID };

let applicationStylesInstalled = false;

function installApplicationStyles() {
    if (applicationStylesInstalled)
        return;

    const display = Gdk.Display.get_default();

    if (!display)
        return;

    const provider = new Gtk.CssProvider();

    for (const path of getStylesheetPaths()) {
        if (!GLib.file_test(path, GLib.FileTest.EXISTS))
            continue;

        provider.load_from_path(path);
        Gtk.StyleContext.add_provider_for_display(
            display,
            provider,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
        );
        applicationStylesInstalled = true;
        return;
    }
}

function getStylesheetPaths() {
    const modulePath = Gio.File.new_for_uri(import.meta.url).get_path();

    if (!modulePath)
        return [];

    const moduleDir = GLib.path_get_dirname(modulePath);

    return [
        GLib.build_filenamev([moduleDir, 'resources', 'style.css']),
        GLib.build_filenamev([moduleDir, '..', 'data', 'resources', 'style.css']),
    ];
}

export const CuscoApplication = GObject.registerClass(
class CuscoApplication extends Adw.Application {
    _init() {
        super._init({
            application_id: APP_ID,
            flags: Gio.ApplicationFlags.HANDLES_COMMAND_LINE,
        });
    }

    vfunc_startup() {
        super.vfunc_startup();
        this._installActions();
        this.desktopTasks = new DesktopTasks(this, () => this.mainWindow);
        this.connect('window-removed', () => this.desktopTasks.sync());
        this._searchProvider = installSearchProvider(this);
        getDefaultCatalogService().start();
    }

    vfunc_shutdown() {
        getDefaultCatalogService().stop();
        super.vfunc_shutdown();
    }

    get mainWindow() {
        return this.get_windows().find(window => window instanceof CuscoWindow);
    }

    _ensureMainWindow() {
        installApplicationStyles();
        return this.mainWindow ?? new CuscoWindow(this);
    }

    vfunc_activate() {
        const window = this._ensureMainWindow();
        window.present();
    }

    vfunc_command_line(commandLine) {
        const command = parseDesktopCommand(commandLine.get_arguments().slice(1));
        if (!command)
            return 1;

        if (command.quick) {
            this._openQuickPrompt(command);
        } else {
            this.activate();
            if (command.newChat)
                this.mainWindow.createNewConversation();
        }
        return 0;
    }

    _openQuickPrompt(command = {}) {
        installApplicationStyles();
        this._prompts ??= new Set();
        if (!this._prompt || command.paths?.length) {
            const prompt = new QuickPrompt(this, draft => {
                const window = this._ensureMainWindow();
                try {
                    window.sendQuickPrompt(draft);
                } catch (error) {
                    if (!window.get_visible() && !window._activeTurnsByConversation.size)
                        window.closeAfterTask();
                    throw error;
                }
            });
            this._prompts.add(prompt);
            prompt.window.connect('close-request', () => {
                this._prompts.delete(prompt);
                return false;
            });
            prompt.present(command);
            return;
        }
        this._prompt.present(command);
    }

    get _prompt() {
        const prompts = Array.from(this._prompts ?? []);
        return prompts.find(prompt => prompt.window.is_active) ?? prompts.at(-1);
    }

    _installActions() {
        const quick = new Gio.SimpleAction({ name: 'quick-prompt' });
        quick.connect('activate', () => this._openQuickPrompt());
        this.add_action(quick);

        const newChatAction = new Gio.SimpleAction({ name: 'new-chat' });
        newChatAction.connect('activate', () => {
            this.activate();
            this.mainWindow.createNewConversation();
        });
        this.add_action(newChatAction);
        this.set_accels_for_action('app.new-chat', ['<primary>n']);

        const preferencesAction = new Gio.SimpleAction({ name: 'preferences' });
        preferencesAction.connect('activate', () => {
            this.activate();
            this.mainWindow.showSettings();
        });
        this.add_action(preferencesAction);
        this.set_accels_for_action('app.preferences', ['<primary>comma']);

        const commandPaletteAction = new Gio.SimpleAction({ name: 'command-palette' });
        commandPaletteAction.connect('activate', () => {
            this.activate();
            this.mainWindow.showCommandPalette();
        });
        this.add_action(commandPaletteAction);
        this.set_accels_for_action('app.command-palette', ['<primary>k']);

        const focusComposerAction = new Gio.SimpleAction({ name: 'focus-composer' });
        focusComposerAction.connect('activate', () => {
            if (this._prompt?.window.is_active)
                this._prompt.focus();
            else
                this.mainWindow?.focusComposer();
        });
        this.add_action(focusComposerAction);
        this.set_accels_for_action('app.focus-composer', ['<primary>l']);

        const quitAction = new Gio.SimpleAction({ name: 'quit' });
        quitAction.connect('activate', () => this.quit());
        this.add_action(quitAction);
        this.set_accels_for_action('app.quit', ['<primary>q']);
    }
});
