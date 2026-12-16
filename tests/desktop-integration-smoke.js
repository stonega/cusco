import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

import { DesktopTasks } from '../src/desktopTasks.js';
import { isComposerSendKey } from '../src/composer/widgets.js';
import { inspectPath, parseDesktopCommand, prepareQuickPrompt } from '../src/quickPromptContext.js';
import { runBashCommand } from '../packages/toolRuntime/tools.js';

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

assert(isComposerSendKey(Gdk.KEY_Return, 0, true), 'Enter did not send');
assert(!isComposerSendKey(Gdk.KEY_Return, 0, false), 'Ignored Enter preference');
assert(isComposerSendKey(Gdk.KEY_KP_Enter, Gdk.ModifierType.CONTROL_MASK, false),
    'Ctrl+Enter did not send');
assert(!isComposerSendKey(Gdk.KEY_Return, Gdk.ModifierType.SHIFT_MASK, true),
    'Shift+Enter should insert a newline');

const root = GLib.dir_make_tmp('cusco-desktop-XXXXXX');
const path = root + '/--test $name.txt';
try {
    GLib.file_set_contents(path, 'example');
    const command = parseDesktopCommand(['--quick-prompt', 'summarize', path, path, root]);
    assert(command.paths.length === 2 && command.text.includes('Summarize'), 'Bad Files command');
    assert(!parseDesktopCommand(['--quick-prompt', 'ask', 'relative']), 'Accepted relative paths');
    assert(!parseDesktopCommand(['--quick-prompt', 'run', path]), 'Accepted unknown preset');
    assert(parseDesktopCommand(['--new-chat']).newChat, 'Lost new chat action');
    const prompt = prepareQuickPrompt({
        agent: true, text: command.text, items: command.paths.map(inspectPath),
    }, { createAttachmentFromPath: file => ({ path: file }) });
    assert(prompt.attachments[0].path === path && prompt.attachments.length === 1,
        'File and folder selection got mixed up');
    assert(prompt.workingDirectory === root && prompt.text.includes(root), 'Missing folder context');
    const result = await runBashCommand('pwd', { workingDirectory: root });
    assert(result.stdout.trim() === root, 'Folder was not the Bash working directory');
} finally {
    GLib.unlink(path);
    GLib.rmdir(root);
}

const app = new Gio.SimpleActionGroup();
const notices = new Map();
app.send_notification = (id, message) => notices.set(id, message);
app.withdraw_notification = id => notices.delete(id);
const stopped = [];
const window = {
    _activeTurnsByConversation: new Map([
        ['a', { turnId: 'first' }], ['b', { turnId: 'second' }],
    ]),
    _conversations: { getConversation: id => ({ title: id, agentModeEnabled: true }) },
    _turnCoordinator: { stop: id => stopped.push(id) },
    _computerUse: { mode: 'background', backgroundRunning: false },
};
const tasks = new DesktopTasks(app, () => window);
const read = () => JSON.parse(app.get_action_state('tasks').get_string()[0]);
tasks.sync();
assert(read().length === 2, 'Missing parallel tasks');
const done = tasks.wait('b', 'Needs input', Promise.resolve('example'));
assert(read()[1].waiting && notices.has('task-b'), 'Missing decision notification');
assert(await done === 'example' && !read()[1].waiting && !notices.size, 'Decision did not clear');
app.activate_action('stop-turn', new GLib.Variant('s', 'second'));
window._activeTurnsByConversation.set('b', { turnId: 'replacement' });
app.activate_action('stop-turn', new GLib.Variant('s', 'second'));
assert(stopped.join() === 'b', 'Stale stop request cancelled another turn');
window._activeTurnsByConversation.clear();
tasks.sync();
assert(!read().length, 'Task indicator did not clear');
print('Desktop integration smoke passed');
