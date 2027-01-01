import {
    buildAgentModeSystemPrompt,
    createAgentToolFailurePrompt,
    createAgentToolResultPrompt,
    createAgentToolRuntimeMessages,
    createNativeToolIntegrityFailureResults,
    createNativeToolRuntimeBatch,
    decideNativeToolIntegrityRecovery,
    DEFAULT_AGENT_MAX_ITERATIONS,
    formatAgentToolCall,
    isPartialAgentToolCall,
    parseAgentToolCall,
    pruneComputerUseObservationImages,
} from '../src/chat/agentMode.js';
import { attachAssistantActivityToAssistant } from '../src/tools/display.js';
import { AgentRuntime } from '../src/chat/agentRuntime.js';
import { buildOpenAiResponsesBody, extractOpenAiToolCalls } from '../src/providers/remoteProvider.js';
import { HookCoordinator } from '../src/hooks/coordinator.js';
import { MessagePresenter } from '../src/chat/messagePresenter.js';
import { CuscoWindow } from '../src/window.js';
import { createToolPermissionDecision, TOOL_PERMISSION_DENY } from '../src/tools/permissions.js';
import { createAskUserTool } from '../src/tools/askUser.js';
import { ToolManager } from '../src/tools/tools.js';

const tools = new ToolManager();

const reasoningOptionsHarness = Object.create(MessagePresenter.prototype);
let forwardedReasoningOptions = null;

reasoningOptionsHarness._agentActivityPresenter = {
    _createAgentReasoningSegment(_message, options) {
        forwardedReasoningOptions = options;
        return null;
    },
};
reasoningOptionsHarness._createAgentReasoningSegment({}, { loading: true });

if (forwardedReasoningOptions?.loading !== true)
    throw new Error('Message presenter dropped the live reasoning loading state');

const prompt = buildAgentModeSystemPrompt(tools.listTools(), { maxIterations: 2 });
const defaultPrompt = buildAgentModeSystemPrompt(tools.listTools());
const nativeSearchPrompt = buildAgentModeSystemPrompt(
    tools.listTools().filter((tool) => tool.name !== 'search'),
    { nativeSearchTools: ['google_search', 'url_context'] },
);
const nativeToolPrompt = buildAgentModeSystemPrompt([
    ...tools.listTools(),
    createAskUserTool(async () => ({ answers: null })),
    {
        name: 'computer_list',
        label: 'List desktop windows',
        permissionPolicy: 'ask',
    },
    {
        name: 'computer_launch',
        label: 'Open application on computer desktop',
        permissionPolicy: 'ask',
    },
    {
        name: 'computer_step',
        label: 'Act and observe desktop window',
        permissionPolicy: 'ask',
    },
    {
        name: 'computer_act',
        label: 'Control GNOME desktop',
        permissionPolicy: 'ask',
    },
    {
        name: 'computer_observe_region',
        label: 'Zoom into desktop window region',
        permissionPolicy: 'ask',
    },
    {
        name: 'computer_exit',
        label: 'Exit computer use',
        permissionPolicy: 'allow',
    },
], { nativeToolCalling: true });
const backgroundToolPrompt = buildAgentModeSystemPrompt([
    { name: 'computer_list', label: 'List desktop windows' },
    { name: 'computer_step', label: 'Act and observe desktop window' },
    { name: 'computer_launch', label: 'Open application on computer desktop' },
]);

const orderedConversationMessages = [];
const orderedConversation = {
    id: 'ordered-reasoning-conversation',
    providerId: 'kimi',
    modelId: 'kimi-k3',
    thinkingLevel: 'max',
    messages: orderedConversationMessages,
};
const orderingHarness = {
    _appSettings: { thinkingLevel: 'max' },
    _conversations: {
        appendMessage(_conversationId, message) {
            orderedConversationMessages.push(message);
            return message;
        },
        updateMessageReasoning(_conversationId, messageId, reasoning) {
            const message = orderedConversationMessages.find((candidate) => candidate.id === messageId);
            message.reasoning = reasoning;
            return message;
        },
        updateMessageContent(_conversationId, messageId, content) {
            const message = orderedConversationMessages.find((candidate) => candidate.id === messageId);
            message.content = content;
            return message;
        },
    },
    _isActiveConversationId: () => false,
    _addMessageIfActiveConversation(_conversationId, _message, options) {
        this.reasoningPresentationOptions = options;
        return { update_reasoning_message: () => {} };
    },
    _scheduleUsageDisplayUpdate: () => {},
    _scrollToBottom: () => {},
    _createAgentReasoningPayload: CuscoWindow.prototype._createAgentReasoningPayload,
};
const orderingAssistantView = CuscoWindow.prototype._createStreamingAssistantView.call(
    orderingHarness,
    orderedConversation,
);

let orderingReasoningSegment = CuscoWindow.prototype._appendOrUpdateAgentReasoningSegment.call(
    orderingHarness,
    orderedConversation,
    null,
    'Kimi reasoning',
);
orderingReasoningSegment = CuscoWindow.prototype._appendOrUpdateAgentReasoningSegment.call(
    orderingHarness,
    orderedConversation,
    orderingReasoningSegment,
    'Updated Kimi reasoning',
);

if (orderedConversationMessages.length !== 1
    || orderedConversationMessages[0].content !== ''
    || orderedConversationMessages[0].reasoning?.content !== 'Updated Kimi reasoning'
    || orderingHarness.reasoningPresentationOptions?.reasoningLoading !== true) {
    throw new Error('Agent reasoning created a blank owner assistant before response content');
}

orderingAssistantView.set_stream_text('Kimi answer', 'Kimi answer');

if (orderedConversationMessages.length !== 2
    || orderedConversationMessages[0].reasoning?.content !== 'Updated Kimi reasoning'
    || orderedConversationMessages[1].role !== 'assistant'
    || orderedConversationMessages[1].content !== 'Kimi answer'
    || orderedConversationMessages[1].reasoning) {
    throw new Error('Agent activity was not persisted before the following assistant response');
}

const legacyReasoningMessage = orderedConversationMessages[0];
let removedStandaloneTool = false;
const replayHarness = {
    _lastAssistantMessageView: null,
    _pendingAssistantActivityEntries: [],
    _scrollToBottom: () => {},
    _addToolMessage: () => ({
        remove: () => {
            removedStandaloneTool = true;
        },
    }),
};
const queuedReasoningView = CuscoWindow.prototype._addMessage.call(
    replayHarness,
    '',
    'assistant',
    legacyReasoningMessage,
);
const replayToolMessage = {
    role: 'system',
    content: '',
    toolCall: {
        name: 'search',
        agentMode: true,
    },
};
CuscoWindow.prototype._addMessage.call(
    replayHarness,
    '',
    'system',
    replayToolMessage,
);

if (replayHarness._pendingAssistantActivityEntries.length !== 2
    || replayHarness._pendingAssistantActivityEntries[0].message !== legacyReasoningMessage
    || replayHarness._pendingAssistantActivityEntries[1].message !== replayToolMessage
    || typeof queuedReasoningView.update_reasoning_message !== 'function') {
    throw new Error('Leading Agent activity rendered separately instead of waiting for its response');
}

const replayedActivity = [];
const replayedAssistantView = {
    append_reasoning_segment: (message) => {
        replayedActivity.push(['reasoning', message]);
        return {};
    },
    append_tool_result: (message) => {
        replayedActivity.push(['tool', message]);
        return {};
    },
};
const replayedActivityCount = attachAssistantActivityToAssistant(
    replayHarness._pendingAssistantActivityEntries,
    replayedAssistantView,
);

if (replayedActivityCount !== 2
    || replayHarness._pendingAssistantActivityEntries.length !== 0
    || replayedActivity[0]?.[0] !== 'reasoning'
    || replayedActivity[0]?.[1] !== legacyReasoningMessage
    || replayedActivity[1]?.[0] !== 'tool'
    || replayedActivity[1]?.[1] !== replayToolMessage
    || !removedStandaloneTool) {
    throw new Error('Queued Agent activity did not embed into the following assistant in order');
}

if (DEFAULT_AGENT_MAX_ITERATIONS < 100
    || !defaultPrompt.includes(`at most ${DEFAULT_AGENT_MAX_ITERATIONS} tool-use iterations`)) {
    throw new Error(`Agent Mode max iteration default is too low: ${DEFAULT_AGENT_MAX_ITERATIONS}`);
}

if (!prompt.includes('Agent is enabled')
    || !prompt.includes('calc')
    || !prompt.includes('<cusco_tool_call>')
    || !prompt.includes(tools.getTool('calc').inputDescription)
    || prompt.includes('mcp__')
    || prompt.includes('mcp_server_')) {
    throw new Error('Agent Mode prompt did not describe the tool protocol');
}

const nativePrompt = buildAgentModeSystemPrompt(tools.listTools(), { nativeToolCalling: true });
const nativeBody = buildOpenAiResponsesBody([{ role: 'system', content: nativePrompt }], 'test', {
    tools: tools.listTools(),
});
if (nativePrompt.includes('Available tools:') || nativePrompt.includes('ask_user')
    || nativePrompt.includes('mcp__') || nativePrompt.includes('mcp_server_')
    || !nativePrompt.includes('facts supplied in the task')) {
    throw new Error('Native mode repeated tool definitions or advertised unavailable tools');
}
for (const tool of tools.listTools()) {
    const definition = nativeBody.tools.find(item => item.name === tool.name);
    if (!definition?.parameters.required.includes('input')
        || definition.parameters.properties.input.description !== tool.inputDescription
        || definition.description.includes(tool.inputDescription)
        || nativePrompt.includes(tool.description)) {
        throw new Error(`Expected one input contract for ${tool.name}`);
    }
}
const mcpPrompt = buildAgentModeSystemPrompt([{ name: 'mcp__server__read' }], { nativeToolCalling: true });
const managementPrompt = buildAgentModeSystemPrompt([{ name: 'mcp_server_status' }], { nativeToolCalling: true });
if (!mcpPrompt.includes('mcp__') || mcpPrompt.includes('mcp_server_')
    || !managementPrompt.includes('mcp_server_') || managementPrompt.includes('mcp__')) {
    throw new Error('MCP instructions must follow the tools actually registered');
}

if (!nativeSearchPrompt.includes('Provider-managed tools are enabled: google_search, url_context')
    || !nativeSearchPrompt.includes('Use URL Context when the user supplies complete public URLs')
    || nativeSearchPrompt.includes('- search: Web Search')) {
    throw new Error('Agent Mode prompt did not route Gemini provider-managed tools');
}

if (!nativeToolPrompt.includes('native function-calling interface')
    || !nativeToolPrompt.includes('call ask_user instead of asking in ordinary assistant text')
    || !nativeToolPrompt.includes('prefer computer_step')
    || !nativeToolPrompt.includes('reuse a suitable window if one is already present on the selected desktop')
    || !nativeToolPrompt.includes('move_to_new_workspace')
    || !nativeToolPrompt.includes('Maximize the target when canMaximize is true')
    || !nativeToolPrompt.includes('prefer keypress Down followed by Return')
    || !nativeToolPrompt.includes('include an expect entry')
    || !nativeToolPrompt.includes('coordinate click without a matching expectation as unverified')
    || !nativeToolPrompt.includes('stale_observation')
    || !nativeToolPrompt.includes('no coordinate action was dispatched')
    || !nativeToolPrompt.includes('Menus, dropdowns, popovers')
    || !nativeToolPrompt.includes('autoZoom.applied')
    || !nativeToolPrompt.includes('visualStateCycleDetected')
    || !nativeToolPrompt.includes('single automatically enlarged view')
    || !nativeToolPrompt.includes('interactionGuard.localBounds')
    || !nativeToolPrompt.includes('rejects clicks outside')
    || !nativeToolPrompt.includes('retainedRegion.applied')
    || !nativeToolPrompt.includes('click the visual center')
    || !nativeToolPrompt.includes('simultaneous chord, not a sequence')
    || !nativeToolPrompt.includes('prefer native paste_text over direct simulated typing')
    || !nativeToolPrompt.includes('copies the complete value to the clipboard')
    || !nativeToolPrompt.includes('sensitive values that should not enter clipboard history')
    || !nativeToolPrompt.includes('when the target rejects pasted input')
    || !nativeToolPrompt.includes('call computer_observe_region')
    || !nativeToolPrompt.includes('one computer_step paste_text action containing x, y, and text')
    || !nativeToolPrompt.includes('Add replace:true when the field already contains text')
    || !nativeToolPrompt.includes('click and inspect before later keyboard input')
    || !nativeToolPrompt.includes('complete value')
    || !nativeToolPrompt.includes('multiple Chrome or Chromium profiles')
    || !nativeToolPrompt.includes('call ask_user with their visible names')
    || !nativeToolPrompt.includes('known payload was deterministically typed or pasted')
    || !nativeToolPrompt.includes('Long opaque values')
    || !nativeToolPrompt.includes('Never repair individual characters')
    || !nativeToolPrompt.includes('visualConfirmationRequired true')
    || !nativeToolPrompt.includes('semantic verification was unavailable, not that the action failed')
    || !nativeToolPrompt.includes('text lands in browser chrome')
    || !nativeToolPrompt.includes('synthetic coordinate grid')
    || !nativeToolPrompt.includes('If this turn used Current desktop')
    || !nativeToolPrompt.includes('{"mode":"current-desktop"}')
    || !nativeToolPrompt.includes('starts each new agent turn')
    || !nativeToolPrompt.includes('Cusco window and its workspaceIndex')
    || !nativeToolPrompt.includes('computer_act with switch_workspace for that workspace')
    || !nativeToolPrompt.includes('last desktop-control action computer_act with focus for the Cusco window')
    || !nativeToolPrompt.includes('call computer_exit automatically')
    || !nativeToolPrompt.includes('Do not ask the user whether to exit')
    || !nativeToolPrompt.includes('final computer-use tool')
    || nativeToolPrompt.includes('<cusco_tool_call>')) {
    throw new Error('Native Agent Mode prompt mixed native and XML tool protocols');
}

if (!backgroundToolPrompt.includes('independent Background desktop')
    || !backgroundToolPrompt.includes('computer_launch')
    || backgroundToolPrompt.includes('last desktop-control action computer_act with focus for the Cusco window')) {
    throw new Error('Background Agent Mode prompt did not target the isolated desktop.');
}

const runtimeMessages = [
    {
        role: 'user',
        content: 'Tool result for computer_observe:\n{}',
        attachments: [
            { kind: 'image', path: '/tmp/old-observation.png' },
            { kind: 'file', path: '/tmp/keep.txt' },
        ],
    },
    {
        role: 'user',
        content: 'Tool result for image_gen:\n{}',
        attachments: [{ kind: 'image', path: '/tmp/generated.png' }],
    },
    {
        role: 'tool',
        toolName: 'computer_step',
        content: '{}',
        attachments: [{ kind: 'image', path: '/tmp/old-step.png' }],
    },
    {
        role: 'tool',
        toolName: 'computer_observe_region',
        content: '{}',
        attachments: [{ kind: 'image', path: '/tmp/old-region.png' }],
    },
];

if (pruneComputerUseObservationImages(runtimeMessages) !== 3
    || runtimeMessages[0].attachments.length !== 1
    || runtimeMessages[1].attachments.length !== 1
    || runtimeMessages[2].attachments.length !== 0
    || runtimeMessages[3].attachments.length !== 0) {
    throw new Error('Superseded computer-use observations were not pruned');
}

const parsedCall = parseAgentToolCall('<cusco_tool_call>{"name":"calc","input":"2 + 2"}</cusco_tool_call>');

if (parsedCall.name !== 'calc' || parsedCall.input !== '2 + 2')
    throw new Error('Agent tool call was not parsed');

const formattedCall = parseAgentToolCall(formatAgentToolCall({
    name: 'mcp__context7__resolve_library_id',
    input: '{"query":"React","libraryName":"React"}',
}));

if (formattedCall.name !== 'mcp__context7__resolve_library_id'
    || !formattedCall.input.includes('libraryName')) {
    throw new Error('Formatted Agent tool call was not parsed');
}

const objectInput = parseAgentToolCall('<cusco_tool_call>{"tool":"data","input":{"a":1}}</cusco_tool_call>');

if (objectInput.name !== 'data' || objectInput.input !== '{"a":1}')
    throw new Error('Agent tool call object input was not stringified');

if (!isPartialAgentToolCall('<cusco_tool_call>{"name":"calc"'))
    throw new Error('Partial Agent Mode tool call was not detected');

let invalidJsonFailed = false;

try {
    parseAgentToolCall('<cusco_tool_call>{"name":</cusco_tool_call>');
} catch (error) {
    invalidJsonFailed = error.userMessage?.includes('invalid tool request');
}

if (!invalidJsonFailed)
    throw new Error('Invalid Agent Mode tool call did not produce a user-visible error');

const calcRequest = tools.createRequest('calc', '4 * 5');
const calcResult = await tools.runRequest(calcRequest);

if (calcResult.output !== '20')
    throw new Error(`Agent Mode calculator request returned ${calcResult.output}`);

const agent = new AgentRuntime({
    tools,
    conversations: { appendMessage() {} },
    addMessageIfActiveConversation() {},
});
const feedback = [];
function agentRequest(name, args) {
    const [call] = extractOpenAiToolCalls({
        output: [{ type: 'function_call', name, call_id: 'test-call', arguments: JSON.stringify(args) }],
    });
    return agent._createAgentToolRequest(call, '', { id: 'agent-test' }, feedback, call);
}
const bash = agentRequest('bash', { cmd: 'echo hi', timeout: 4 });
if (bash.input !== 'echo hi' || bash.timeoutSeconds !== 4 || !bash.requiresPermission
    || agentRequest('file_read', { file_path: '~/test' }).input !== '~/test'
    || agentRequest('file_list', { path: '/tmp' }).input !== '/tmp'
    || agentRequest('search', { query: 'gnome' }).input !== 'gnome'
    || agentRequest('calc', { expression: '1+2' }).input !== '1+2'
    || agentRequest('data', { cmd: 'echo hi' }).input !== '{"cmd":"echo hi"}'
    || tools.parseRequest('/bash {"cmd":"echo hi"}').input !== '{"cmd":"echo hi"}') {
    throw new Error('Agent argument aliases changed approvals, slash commands or structured data');
}
for (const [name, args, expected] of [
    ['bash', {}, '"input"'],
    ['bash', { input: { cmd: 'echo hi' } }, '"input"'],
    ['bash', { cmd: 'a', command: 'b' }, '"input"'],
    ['bash', { input: 'echo hi', timeoutSeconds: 301 }, '"timeoutSeconds"'],
    ['file_read', { path: null }, '"input"'],
    ['file_list', { other: '/' }, '"input"'],
]) {
    if (agentRequest(name, args) !== null || feedback.at(-1)?.toolCallId !== 'test-call'
        || !feedback.at(-1).content.includes(expected)) {
        throw new Error(`Invalid ${name} arguments did not produce actionable tool feedback`);
    }
}

const coordinator = new HookCoordinator({ tools });
const hookInput = coordinator._hookToolInput(bash);
const rewritten = coordinator._requestWithHookInput(bash, { command: 'echo approved' });
if (hookInput.command !== 'echo hi' || hookInput.timeoutSeconds !== 4
    || rewritten.timeoutSeconds !== 4 || rewritten.input !== 'echo approved'
    || !createToolPermissionDecision(rewritten).requiresUserApproval) {
    throw new Error('Hook rewrite lost the actual command, time limit or approval gate');
}

const searchRequest = tools.createRequest('search', 'GNOME AI chat app');
const searchDecision = createToolPermissionDecision(searchRequest);

if (searchDecision.status !== 'ask' || !searchDecision.requiresUserApproval)
    throw new Error('Search tool did not require approval');

tools.registerTool({
    name: 'blocked',
    label: 'Blocked Tool',
    permissionPolicy: TOOL_PERMISSION_DENY,
    run: () => 'should not run',
});
const denyDecision = createToolPermissionDecision(tools.createRequest('blocked', 'test'));

if (denyDecision.status !== 'deny')
    throw new Error('Denied tool policy was not preserved');

const autoModeDecision = createToolPermissionDecision(tools.createRequest('blocked', 'test'), {
    autoModeEnabled: true,
});

if (autoModeDecision.status !== 'allow' || autoModeDecision.requiresUserApproval)
    throw new Error('Auto Mode did not allow a blocked tool without approval');

if (!createAgentToolResultPrompt(calcRequest, 'Calculator result').includes('Tool result for calc'))
    throw new Error('Agent tool result prompt was not formatted');

if (!createAgentToolFailurePrompt(calcRequest, 'nope').includes('could not be run'))
    throw new Error('Agent tool failure prompt was not formatted');

const legacyResultMessages = createAgentToolRuntimeMessages(
    calcRequest,
    '',
    '20',
    { attachments: [{ kind: 'file', path: '/tmp/result.txt' }] },
);

if (legacyResultMessages.length !== 2
    || legacyResultMessages[0].role !== 'assistant'
    || legacyResultMessages[1].role !== 'user'
    || !legacyResultMessages[1].content.includes('Tool result for calc')
    || legacyResultMessages[1].attachments[0].path !== '/tmp/result.txt') {
    throw new Error('Legacy Agent tool results were not preserved');
}

const nativeFailureCall = {
    id: 'call-failed-calc',
    name: 'calc',
    input: 'not-an-expression',
};
const nativeFailureMessages = createAgentToolRuntimeMessages(
    calcRequest,
    '',
    'Calculator input was invalid.',
    { failed: true, nativeToolCall: nativeFailureCall },
);

if (nativeFailureMessages.length !== 2
    || nativeFailureMessages[0].role !== 'assistant'
    || nativeFailureMessages[0].toolCalls[0] !== nativeFailureCall
    || nativeFailureMessages[1].role !== 'tool'
    || nativeFailureMessages[1].toolCallId !== nativeFailureCall.id
    || nativeFailureMessages[1].toolName !== nativeFailureCall.name
    || !nativeFailureMessages[1].content.includes('could not be run')
    || !nativeFailureMessages[1].content.includes('correct the request and retry')
    || !nativeFailureMessages[1].content.includes('Calculator input was invalid.')) {
    throw new Error('Native Agent tool failures were not returned as tool results');
}

const parallelNativeCalls = [
    {
        id: 'call-observe',
        name: 'computer_observe',
        input: '{}',
        thoughtSignature: 'gemini-parallel-signature',
    },
    {
        id: 'call-list',
        name: 'computer_list',
        input: '{}',
    },
];
const parallelRuntimeBatch = createNativeToolRuntimeBatch(
    '',
    parallelNativeCalls,
    [
        ...createAgentToolRuntimeMessages(calcRequest, '', 'observed', {
            nativeToolCall: parallelNativeCalls[0],
        }),
        ...createAgentToolRuntimeMessages(calcRequest, '', 'listed', {
            nativeToolCall: parallelNativeCalls[1],
        }),
    ],
    {
        reasoning: 'Inspect both targets before acting.',
        providerParts: [{
            toolCall: { id: 'server-search-1', toolType: 'GOOGLE_SEARCH_WEB' },
            thoughtSignature: 'server-search-signature',
        }],
    },
);

if (parallelRuntimeBatch.length !== 3
    || parallelRuntimeBatch[0].role !== 'assistant'
    || parallelRuntimeBatch[0].toolCalls.length !== 2
    || parallelRuntimeBatch[0].providerParts[0].toolCall.id !== 'server-search-1'
    || parallelRuntimeBatch[0].providerParts[0].thoughtSignature !== 'server-search-signature'
    || parallelRuntimeBatch[0].reasoning !== 'Inspect both targets before acting.'
    || parallelRuntimeBatch[0].toolCalls[0].thoughtSignature !== 'gemini-parallel-signature'
    || parallelRuntimeBatch[0].toolCalls[1].thoughtSignature !== undefined
    || parallelRuntimeBatch[1].role !== 'tool'
    || parallelRuntimeBatch[2].role !== 'tool') {
    throw new Error('Parallel native tool calls were not preserved as one assistant turn');
}

const invalidNativeBatch = [{
    id: 'call-invalid-json',
    name: 'artifact_create',
    input: '',
    rawArguments: '{"content":"unfinished',
    argumentsValid: false,
}, {
    id: 'call-valid-sibling',
    name: 'calc',
    input: '2 + 2',
    rawArguments: '{"input":"2 + 2"}',
    argumentsValid: true,
}];
const truncatedIntegrity = {
    status: 'truncated',
    reason: 'max_output_with_incomplete_tool_call',
};
const firstIntegrityDecision = decideNativeToolIntegrityRecovery(
    invalidNativeBatch,
    truncatedIntegrity,
    { recoveryUsed: false },
);
const repeatedIntegrityDecision = decideNativeToolIntegrityRecovery(
    invalidNativeBatch,
    truncatedIntegrity,
    { recoveryUsed: true },
);
const integrityFailureResults = createNativeToolIntegrityFailureResults(
    invalidNativeBatch,
    truncatedIntegrity,
);

if (firstIntegrityDecision.action !== 'retry'
    || !firstIntegrityDecision.userMessage.includes('smaller')
    || repeatedIntegrityDecision.action !== 'stop'
    || !repeatedIntegrityDecision.userMessage.includes('repeatedly')) {
    throw new Error('Native tool integrity retry policy was not bounded');
}

if (integrityFailureResults.length !== 2
    || integrityFailureResults.some((message) => message.role !== 'tool')
    || !integrityFailureResults[0].content.includes('output limit')
    || !integrityFailureResults[1].content.includes('not executed')
    || !integrityFailureResults[1].content.includes('reissue')) {
    throw new Error('Native tool integrity failure results were not classified per call');
}

function createAgentIntegrityWindow(responses) {
    const providerCalls = [];
    const createdRequests = [];
    const runRequests = [];
    const systemMessages = [];
    const view = {
        set_status() {},
        clear_status() {},
        set_usage() {},
    };
    const window = {
        _tools: {
            listTools() {
                return [];
            },
        },
        _drainPendingUserMessagesForRuntime() {
            return [];
        },
        _appendOrUpdateAgentReasoningSegment() {
            return null;
        },
        _parseAgentToolCallForRuntime() {
            return null;
        },
        async _collectProviderResponseWithFallback(_conversation, runtimeMessages) {
            providerCalls.push(runtimeMessages.map((message) => ({ ...message })));
            return responses.shift() ?? {
                text: 'Done',
                reasoning: '',
                toolCalls: [],
                toolCallIntegrity: { status: 'valid', reason: '' },
                providerParts: [],
            };
        },
        _createAgentToolRequest(toolCall) {
            createdRequests.push(toolCall);
            return { id: toolCall.id, name: toolCall.name, input: toolCall.input };
        },
        async _runAgentToolRequest(request, _responseText, _conversation, runtimeMessages) {
            runRequests.push(request);
            runtimeMessages.push({
                role: 'tool',
                content: 'ok',
                toolCallId: request.id,
                toolName: request.name,
            });
            return true;
        },
        _conversations: {
            appendMessage(_conversationId, message) {
                systemMessages.push(message);
            },
        },
        _addMessageIfActiveConversation() {},
    };

    return {
        window,
        providerCalls,
        createdRequests,
        runRequests,
        systemMessages,
        assistantViewState: { view, workingStartedAt: 0 },
    };
}

let reasoningLoadingFinished = false;
const reasoningLifecycleRun = createAgentIntegrityWindow([{
    text: 'Answer after reasoning',
    reasoning: 'Reasoning still loading',
    toolCalls: [],
    toolCallIntegrity: { status: 'valid', reason: '' },
    providerParts: [],
}]);
reasoningLifecycleRun.window._appendOrUpdateAgentReasoningSegment = (
    _conversation,
    segment,
) => segment ?? {
    view: {
        finish_reasoning_loading() {
            reasoningLoadingFinished = true;
        },
    },
};
await CuscoWindow.prototype._runAgentModeResponse.call(
    reasoningLifecycleRun.window,
    { id: 'reasoning-lifecycle-conversation' },
    [{ role: 'user', content: 'Think first' }],
    reasoningLifecycleRun.assistantViewState,
    null,
);

if (!reasoningLoadingFinished)
    throw new Error('Agent reasoning kept its loading preview after the provider response completed');

const integrityRecoveryCases = [{
    name: 'malformed',
    integrity: { status: 'malformed', reason: 'invalid_tool_arguments' },
    invalidCallGuidance: ['malformed JSON', 'complete, valid JSON arguments'],
    siblingGuidance: ['another call in the same batch was incomplete', 'reissue every required call'],
}, {
    name: 'truncated',
    integrity: truncatedIntegrity,
    invalidCallGuidance: ['cut off by the output limit', 'smaller payload or split the work'],
    siblingGuidance: ['another call in the same batch was incomplete', 'reissue every required call'],
}, {
    name: 'output_limited',
    integrity: { status: 'output_limited', reason: 'max_output' },
    invalidCallGuidance: ['reached the output limit', 'smaller payload or split the work'],
    siblingGuidance: ['reached the output limit', 'smaller payload or split the work'],
}];

for (const recoveryCase of integrityRecoveryCases) {
    const recoveredText = `Recovered from ${recoveryCase.name}.`;
    const recoveredIntegrityRun = createAgentIntegrityWindow([
        {
            text: '',
            reasoning: '',
            toolCalls: invalidNativeBatch,
            toolCallIntegrity: recoveryCase.integrity,
            providerParts: [],
        },
        {
            text: recoveredText,
            reasoning: '',
            toolCalls: [],
            toolCallIntegrity: { status: 'valid', reason: '' },
            providerParts: [],
        },
    ]);
    const recoveredIntegrityText = await CuscoWindow.prototype._runAgentModeResponse.call(
        recoveredIntegrityRun.window,
        { id: `conversation-integrity-${recoveryCase.name}` },
        [{ role: 'user', content: 'Create the artifact' }],
        recoveredIntegrityRun.assistantViewState,
        null,
    );
    const rejectedBatchResults = (recoveredIntegrityRun.providerCalls[1] ?? [])
        .filter((message) => message.role === 'tool');

    if (recoveredIntegrityText !== recoveredText
        || recoveredIntegrityRun.providerCalls.length !== 2
        || recoveredIntegrityRun.createdRequests.length !== 0
        || recoveredIntegrityRun.runRequests.length !== 0
        || rejectedBatchResults.length !== 2
        || rejectedBatchResults[0].toolCallId !== 'call-invalid-json'
        || rejectedBatchResults[0].toolName !== 'artifact_create'
        || rejectedBatchResults[1].toolCallId !== 'call-valid-sibling'
        || rejectedBatchResults[1].toolName !== 'calc'
        || recoveryCase.invalidCallGuidance.some(
            guidance => !rejectedBatchResults[0].content.includes(guidance),
        )
        || recoveryCase.siblingGuidance.some(
            guidance => !rejectedBatchResults[1].content.includes(guidance),
        )) {
        throw new Error(`${recoveryCase.name} native batch did not recover exactly once without tool side effects`);
    }

    const repeatedIntegrityRun = createAgentIntegrityWindow([
        {
            text: '',
            reasoning: '',
            toolCalls: invalidNativeBatch,
            toolCallIntegrity: recoveryCase.integrity,
            providerParts: [],
        },
        {
            text: '',
            reasoning: '',
            toolCalls: invalidNativeBatch,
            toolCallIntegrity: recoveryCase.integrity,
            providerParts: [],
        },
        {
            text: 'This response must not be requested.',
            reasoning: '',
            toolCalls: [],
            toolCallIntegrity: { status: 'valid', reason: '' },
            providerParts: [],
        },
    ]);
    const repeatedIntegrityText = await CuscoWindow.prototype._runAgentModeResponse.call(
        repeatedIntegrityRun.window,
        { id: `conversation-integrity-repeat-${recoveryCase.name}` },
        [{ role: 'user', content: 'Create the artifact' }],
        repeatedIntegrityRun.assistantViewState,
        null,
    );

    if (repeatedIntegrityRun.providerCalls.length !== 2
        || repeatedIntegrityRun.createdRequests.length !== 0
        || repeatedIntegrityRun.runRequests.length !== 0
        || repeatedIntegrityRun.systemMessages.length !== 1
        || repeatedIntegrityText !== repeatedIntegrityRun.systemMessages[0].content
        || !repeatedIntegrityText.includes('repeatedly')) {
        throw new Error(`Repeated ${recoveryCase.name} native batch did not stop deterministically`);
    }
}

const finalIterationResponses = Array.from(
    { length: DEFAULT_AGENT_MAX_ITERATIONS - 1 },
    (_value, index) => ({
        text: '',
        reasoning: '',
        toolCalls: [{
            id: `call-valid-${index}`,
            name: 'calc',
            input: '2 + 2',
            argumentsValid: true,
        }],
        toolCallIntegrity: { status: 'valid', reason: '' },
        providerParts: [],
    }),
);
finalIterationResponses.push(
    {
        text: '',
        reasoning: '',
        toolCalls: invalidNativeBatch,
        toolCallIntegrity: truncatedIntegrity,
        providerParts: [],
    },
    {
        text: 'Recovered on the dedicated slot.',
        reasoning: '',
        toolCalls: [],
        toolCallIntegrity: { status: 'valid', reason: '' },
        providerParts: [],
    },
);
const finalIterationRun = createAgentIntegrityWindow(finalIterationResponses);
const finalIterationText = await CuscoWindow.prototype._runAgentModeResponse.call(
    finalIterationRun.window,
    { id: 'conversation-integrity-final-slot' },
    [{ role: 'user', content: 'Use tools repeatedly' }],
    finalIterationRun.assistantViewState,
    null,
);

if (finalIterationText !== 'Recovered on the dedicated slot.'
    || finalIterationRun.providerCalls.length !== DEFAULT_AGENT_MAX_ITERATIONS + 1
    || finalIterationRun.createdRequests.length !== DEFAULT_AGENT_MAX_ITERATIONS - 1) {
    throw new Error('Integrity recovery did not retain a slot after the final ordinary iteration');
}

print('Cusco Agent Mode smoke passed');
