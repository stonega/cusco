import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

// Shell watches this read-only action through the application's D-Bus action group.
export class DesktopTasks {
    constructor(application, getWindow) {
        this._application = application;
        this._getWindow = getWindow;
        this._state = Gio.SimpleAction.new_stateful('tasks', null, new GLib.Variant('s', '[]'));
        this._state.set_enabled(false);
        application.add_action(this._state);

        const action = (name, callback) => {
            const item = Gio.SimpleAction.new(name, new GLib.VariantType('s'));
            item.connect('activate', (_action, parameter) => callback(parameter.get_string()[0]));
            application.add_action(item);
        };
        action('open-chat', id => {
            application.activate();
            getWindow()?.selectConversation(id);
        });
        action('stop-turn', id => {
            const window = getWindow();
            for (const [chat, turn] of window?._activeTurnsByConversation ?? []) {
                if (turn.turnId === id)
                    window._turnCoordinator.stop(chat);
            }
        });
        action('preview-turn', id => {
            const window = getWindow();
            if (this._snapshot().some(task => task.turn === id && task.preview))
                window._backgroundDesktopPreview.openWindow();
        });
    }

    _snapshot() {
        const window = this._getWindow();
        const tasks = [];
        for (const [id, turn] of window?._activeTurnsByConversation ?? []) {
            const chat = window._conversations.getConversation(id);
            if (!chat?.agentModeEnabled && !turn.quickPrompt)
                continue;
            const computer = window._computerUse;
            tasks.push({
                id,
                turn: turn.turnId,
                title: chat.title.replace(/\s+/g, ' ').trim().slice(0, 64),
                waiting: turn.waiting ?? '',
                preview: computer.mode === 'background' && computer.backgroundRunning
                    && window._appSettings.computerUseCaptureEnabled
                    && computer.activeTurnCancellable === turn.cancellable,
            });
        }
        return tasks;
    }

    sync() {
        const state = JSON.stringify(this._snapshot());
        if (this._state.get_state().get_string()[0] !== state)
            this._state.set_state(new GLib.Variant('s', state));
    }

    notify(id, title) {
        const window = this._getWindow();
        if (!window || window._closePersistencePromise
            || (window.is_active && window._isActiveConversationId(id)))
            return;
        const notification = Gio.Notification.new(title);
        notification.set_default_action_and_target('app.open-chat', new GLib.Variant('s', id));
        this._application.send_notification('task-' + id, notification);
    }

    wait(id, reason, promise) {
        const turn = this._getWindow()?._activeTurnsByConversation.get(id);
        if (!turn)
            return promise;
        turn.waiting = reason;
        this.sync();
        this.notify(id, reason);
        return promise.finally(() => {
            turn.waiting = '';
            this._application.withdraw_notification('task-' + id);
            this.sync();
        });
    }
}
