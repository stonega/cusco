import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const APP_ID = 'io.github.stonega.Cusco';
const SHORTCUT = 'quick-prompt-shortcut';

export class TaskMenu {
    constructor() {
        this._button = new PanelMenu.Button(0, 'Cusco tasks', false);
        this._label = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        this._button.add_child(this._label);
        this._button.hide();
        Main.panel.addToStatusArea('cusco-tasks', this._button);
        this._watch = Gio.bus_watch_name(Gio.BusType.SESSION, APP_ID,
            Gio.BusNameWatcherFlags.NONE, (bus, _name, owner) => {
                this._disconnect();
                this._actions = Gio.DBusActionGroup.get(bus, owner, '/io/github/stonega/Cusco');
                this._signals = ['action-added::tasks', 'action-removed::tasks', 'action-state-changed::tasks']
                    .map(signal => this._actions.connect(signal, () => this._update()));
                this._actions.list_actions();
                this._update();
            }, () => this._disconnect());

        const schema = Gio.SettingsSchemaSource.get_default().lookup(APP_ID, true);
        if (schema?.has_key(SHORTCUT)) {
            this._settings = new Gio.Settings({settings_schema: schema});
            Main.wm.addKeybinding(SHORTCUT, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, () => {
                    Main.overview.hide();
                    if (this._actions?.has_action('quick-prompt'))
                        this._actions.activate_action('quick-prompt', null);
                    else
                        Shell.AppSystem.get_default().lookup_app(APP_ID + '.desktop')
                            ?.launch_action('quick-prompt', global.get_current_time(), -1);
                });
        }
    }

    _disconnect() {
        for (const id of this._signals ?? [])
            this._actions.disconnect(id);
        this._signals = [];
        this._actions = null;
        this._button.hide();
        this._button.menu.removeAll();
    }

    _activate(name, id) {
        this._actions?.activate_action(name, new GLib.Variant('s', id));
    }

    _update() {
        const state = this._actions.get_action_state('tasks');
        let tasks = [];
        try {
            const items = JSON.parse(state?.get_string()[0] ?? '[]');
            if (Array.isArray(items))
                tasks = items.filter(item => typeof item?.id === 'string'
                    && typeof item.turn === 'string' && typeof item.title === 'string');
        } catch {
            // Ignore an incompatible client.
        }
        const menu = this._button.menu;
        menu.removeAll();
        this._button.visible = tasks.length > 0;
        if (!tasks.length)
            return;
        this._label.text = 'Cusco ' + tasks.length + (tasks.some(task => task.waiting) ? ' !' : '');
        for (const task of tasks) {
            const title = task.title || 'New Chat';
            const item = new PopupMenu.PopupBaseMenuItem();
            const labels = new St.BoxLayout({x_expand: true, style_class: 'cusco-task-text'});
            if ('orientation' in labels)
                labels.orientation = Clutter.Orientation.VERTICAL;
            else
                labels.vertical = true;
            const label = new St.Label({text: title});
            const status = task.waiting || (task.preview ? 'Using desktop' : 'Working');
            labels.add_child(label);
            labels.add_child(new St.Label({text: status, style_class: 'cusco-task-status'}));
            item.add_child(labels);
            item.label_actor = label;
            item.accessible_name = title + ', ' + status;
            item.connect('activate', () => this._activate('open-chat', task.id));
            const stop = new St.Button({
                child: new St.Icon({icon_name: 'media-playback-stop-symbolic', style_class: 'popup-menu-icon'}),
                accessible_name: 'Stop ' + title,
                style_class: 'button cusco-task-stop', can_focus: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            stop.connect('clicked', () => this._activate('stop-turn', task.turn));
            item.add_child(stop);
            menu.addMenuItem(item);
            if (task.preview)
                menu.addAction('View Agent Desktop', () => this._activate('preview-turn', task.turn));
        }
        if (tasks.length > 1) {
            menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            menu.addAction('Stop All', () => {
                for (const task of tasks)
                    this._activate('stop-turn', task.turn);
            });
        }
    }

    destroy() {
        if (this._settings)
            Main.wm.removeKeybinding(SHORTCUT);
        Gio.bus_unwatch_name(this._watch);
        this._disconnect();
        this._button.destroy();
    }
}
