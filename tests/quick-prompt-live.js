// Run inside a temporary BackgroundComputerUseSession with a disposable profile.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import { CuscoApplication } from '../src/application.js';

function assert(test, message) {
    if (!test)
        throw new Error(message);
}

function delay(ms) {
    return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
}

Adw.init();
const app = new CuscoApplication();
assert(app.register(null) && !app.get_is_remote(), 'Requires an isolated desktop');
app.activate();
const window = app.mainWindow;
try {
    const original = window._conversations.activeConversation.id;
    window.setComposerText('Draft in progress');
    app._openQuickPrompt({ paths: [GLib.get_tmp_dir()], text: 'First draft' });
    app._openQuickPrompt({ paths: [GLib.get_tmp_dir()], text: 'Second draft' });
    assert(app._prompts.size === 2, 'Files requests shared a draft');
    const quick = app._prompt;
    assert(quick._agent instanceof Gtk.Switch && quick._agent.active, 'Missing Agent switch');
    assert(quick._rows.get_first_child().has_css_class('cusco-composer-attachment-preview'),
        'Quick Prompt did not use the shared attachment card');
    assert(quick._editor.has_css_class('cusco-composer-text')
        && window._composer.has_css_class('cusco-composer-text'), 'Inconsistent input styles');
    quick._editor.buffer.set_text('Some longer input\n'.repeat(30), -1);
    await delay(300);
    const scroller = quick._editor.get_parent();
    const frame = scroller.get_parent().get_parent();
    assert(frame.has_css_class('cusco-composer-input')
        && frame.get_last_child() === quick._send.get_parent().get_parent()
        && scroller.get_vadjustment().get_upper() > scroller.get_height(),
        'Long drafts should scroll above the shared toolbar');
    for (const draft of app._prompts)
        draft.window.close();
    window._providerConfigs.isProviderAvailable = () => true;
    window._ensureTurnSessionHooks = async () => true;
    window._runUserPromptHooks = async () => true;
    window._streamAssistantResponse = async (_id, { cancellable, assistantView }) => {
        while (!cancellable.is_cancelled())
            await delay(30);
        assistantView.remove();
        return {};
    };
    for (const text of ['Review notes', 'Compare documents']) {
        const count = window._activeTurnsByConversation.size;
        app.activate_action('quick-prompt', null);
        const prompt = app._prompt;
        prompt.present({ text, paths: [GLib.get_tmp_dir()] });
        assert(window._activeTurnsByConversation.size === count,
            'Prompt submitted without user action');
        prompt._sendPrompt();
        assert(!app._prompt, 'Quick Prompt did not close');
        await delay(250);
        assert(window._conversations.activeConversation.id === original
            && window._getComposerText() === 'Draft in progress', 'Original draft was changed');
    }
    const state = () => JSON.parse(app.get_action_state('tasks').get_string()[0]);
    assert(state().length === 2, 'Missing active turns');
    const [first, second] = state();
    assert(first.title === 'Review notes', 'Selected paths leaked into the task title');
    let answer;
    const waiting = app.desktopTasks.wait(second.id, 'Cusco needs your answer',
        new Promise(resolve => { answer = resolve; }));
    await delay(3000);
    assert(state()[1].waiting, 'Missing task decision');
    answer();
    await waiting;
    app.activate_action('stop-turn', new GLib.Variant('s', first.turn));
    await delay(250);
    assert(state().length === 1 && state()[0].id === second.id, 'Incorrect stop target');
    app.activate_action('open-chat', new GLib.Variant('s', second.id));
    assert(window._conversations.activeConversation.id === second.id, 'Incorrect selection');
    app.activate_action('stop-turn', new GLib.Variant('s', second.turn));
    await delay(250);
    assert(!state().length, 'Tasks did not clear');
} finally {
    window.close();
    await delay(300);
}

app.activate_action('quick-prompt', null);
const hidden = app._ensureMainWindow();
hidden._providerConfigs.isProviderAvailable = () => true;
hidden._ensureTurnSessionHooks = async () => true;
hidden._runUserPromptHooks = async () => true;
hidden._streamAssistantResponse = async (_id, { assistantView }) => {
    assistantView.remove();
    return {};
};
app._prompt.present({ text: 'Hidden task' });
app._prompt._sendPrompt();
assert(!hidden.get_visible(), 'Quick Prompt raised the main window');
await delay(900);
assert(!app.mainWindow, 'Hidden window remained after the last task');
print('Quick Prompt live check passed');
