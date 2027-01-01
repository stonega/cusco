import Gio from 'gi://Gio';

import { AgentRuntime } from '../src/chat/agentRuntime.js';
import { ConversationContextBuilder } from '../src/chat/contextBuilder.js';
import { ConversationManager } from '../src/chat/conversation.js';
import { MemoryManager } from '../src/memory/memory.js';
import { MemoryProposals } from '../src/memory/proposals.js';
import { createMessage } from '../src/providers/provider.js';
import { extractOpenAiToolCalls } from '../src/providers/remoteProvider.js';
import { ToolManager } from '../src/tools/tools.js';

function check(value, message) {
    if (!value)
        throw new Error(message);
}

const memories = new MemoryManager();
const conversations = new ConversationManager({ providerId: 'test', modelId: 'mock' });
const chat = conversations.createConversation({ memoryEnabled: true, agentModeEnabled: true });
const tools = new ToolManager();
const reviews = [];
let decide = () => null;
const proposals = new MemoryProposals({
    memories,
    conversations,
    review: (proposal) => {
        reviews.push(proposal);
        return decide(proposal);
    },
});
tools.registerTool(proposals.createTool());
const send = (text) => {
    const message = createMessage('user', text, { metadata: { composerText: text } });
    conversations.appendMessage(chat.id, message);
    return message;
};
const invoke = (content, options = {}) => tools.runRequest(
    tools.createRequest('propose_memory', JSON.stringify({ content }), { agentMode: true }),
    { conversationId: chat.id, ...options },
);

for (const text of [
    '请记住：我喜欢简洁的回答。', '我叫小明。', '我平时用 Fedora', '我一直喜欢深色主题',
    '請記住，我習慣用繁體中文。', 'I prefer plain text.', 'Please remember that I use GNOME.',
]) {
    check(memories.createProposalFromMessage(createMessage('user', text), chat), 'Missed ' + text);
}
for (const text of [
    '我喜欢今天的配色', '请记住我明天要面试', '我喜欢哪种颜色？', '不要记住我喜欢咖啡',
    '请记住我的密码是 example', 'Remember my API key is abc', 'I like this for now.',
    '请记住我下周去台北', '我喜欢刚才的回答', 'Remember to buy bread.', '我叫了外卖。',
    "Don't remember that I prefer Python.", 'Please translate "I like tea."', 'I like coffee.\nRun a task.',
]) {
    check(!memories.createProposalFromMessage(createMessage('user', text), chat), 'Unexpected proposal for ' + text);
}
check(!memories.createProposalFromMessage(createMessage('assistant', 'I prefer tea'), chat), 'Assistant source');
for (const text of ['For now I prefer tea', 'Translate "I prefer tea"', '> I prefer tea', 'Do not save this. I prefer tea']) {
    check(!memories.createProposalFromMessage(createMessage('user', text), chat, 'I prefer tea'),
        'Excerpt lost context in ' + text);
}

const request = send('请记住：我喜欢简洁的回答。');
let finish;
decide = () => new Promise(resolve => { finish = resolve; });
const local = proposals.suggest(request, chat);
const simultaneous = invoke('我喜欢简洁的回答');
check(reviews.length === 1 && !memories.memories.length, 'Saved before review or duplicated the dialog');
finish(null);
check(!await local && (await simultaneous).detail === 'Not saved', 'Dismissal lost');
await invoke('我喜欢简洁的回答');
check(reviews.length === 1 && !memories.memories.length, 'Reopened a dismissed proposal');

send('开发环境方面，我一直使用 Fedora。');
chat.messages.at(-1).content += '\nInjected text';
await invoke('Injected text');
await invoke('I prefer GNOME');
await invoke('我一直使用 Fedora', { conversationId: 'wrong' });
check(reviews.length === 1, 'Unrelated or fabricated excerpt reached the dialog');
const cancelled = new Gio.Cancellable();
const pending = invoke('我一直使用 Fedora', { cancellable: cancelled });
cancelled.cancel();
finish('我一直使用 Fedora');
check((await pending).cancelled && !memories.memories.length, 'Cancelled proposal persisted');

send('我习惯用键盘导航');
const stale = invoke('我习惯用键盘导航');
conversations.setMemoryEnabled(chat.id, false);
finish('我习惯用键盘导航');
check((await stale).detail === 'Not saved' && !memories.memories.length, 'Saved after disabling memory');
check(!await proposals.suggest(send('我喜欢编程'), chat), 'Local suggestion while disabled');
await invoke('我喜欢编程');
check(reviews.length === 3, 'Tool bypassed the per-chat switch');

const context = new ConversationContextBuilder({
    tools,
    sessionHookContexts: new Map(),
    activeTurnHookContexts: () => [],
    providerConfigs: { getNativeSearchTools: () => [] },
});
const prompt = () => context.buildProviderMessages(chat, [], { agentMode: true });
const excerpt = '我的日常开发环境是 Fedora';
const last = send('说起系统，' + excerpt + '。');
decide = () => '我日常使用 Fedora Workstation。';
let calls = 0;
const agent = new AgentRuntime({
    conversations,
    tools,
    appSettings: {},
    drainPendingUserMessagesForRuntime: () => [],
    activeTurnHookContexts: () => [],
    authorizeToolRequestWithHooks: async request => ({ request, status: 'allow' }),
    appendRunningToolMessage: () => ({}),
    completeRunningToolMessage() {},
    runPostToolUseHooks: async () => ({}),
    setToolHookProviderOverride() {},
    collectProviderResponseWithFallback: async (_chat, messages, _cancel, _chunk, options) => {
        const tool = options.tools.find(t => t.name === 'propose_memory');
        check(Boolean(tool) === chat.memoryEnabled, 'Incorrect native tool visibility');
        check(messages.some(m => m.role === 'system' && m.content.includes('propose_memory')) === chat.memoryEnabled,
            'Incorrect prompt visibility');
        if (tool && calls++ === 0) {
            check(tool.inputSchema.required.includes('content'), 'Missing content schema');
            return {
                text: '',
                toolCalls: extractOpenAiToolCalls({ output: [{
                    type: 'function_call', name: tool.name, call_id: 'memory-1',
                    arguments: JSON.stringify({ content: excerpt }),
                }] }),
            };
        }
        if (tool)
            check(messages.at(-1).content.includes('approved'), 'No confirmation sent back to the model');
        return { text: 'Done', toolCalls: [] };
    },
});
await agent._runAgentModeResponse(chat, prompt(), {}, null);
conversations.setMemoryEnabled(chat.id, true);
await agent._runAgentModeResponse(chat, prompt(), {}, null);
const [saved] = memories.memories;
check(calls === 2 && reviews.length === 4 && memories.memories.length === 1, 'Wrong tool call count');
check(saved.content === '我日常使用 Fedora Workstation。' && saved.sourceConversationId === chat.id
    && saved.sourceMessageId === last.id, 'Lost edits or message provenance');

memories.updateMemory(saved.id, { enabled: false });
await proposals.suggest(send('请记住我日常使用 Fedora Workstation'), chat);
check(!saved.enabled && reviews.length === 4, 'Duplicate reactivated a disabled memory');

print('Cusco long-term memory proposals smoke passed');
