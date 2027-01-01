import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

import {
    appendToolOutputPreview,
    attachAssistantActivityToAssistant,
    createToolCallFromResult,
    createToolCallFromRequest,
    latestOutputLines,
    normalizeToolCallDisplay,
    queueAssistantReasoningMessage,
    toolCallBelongsToFollowingAssistant,
} from '../src/tools/display.js';
import {
    calculateExpression,
    commandUsesSudo,
    extractDeepSeekSearchResults,
    extractDuckDuckGoSearchResults,
    extractExaSearchResults,
    formatToolResultForTranscript,
    normalizeBashTimeoutSeconds,
    parseToolRequest,
    redactSensitiveText,
    runBashCommand,
    searchWeb,
    summarizeStructuredData,
    ToolManager,
} from '../src/tools/tools.js';

if (calculateExpression('2 + 3 * (4 - 1)') !== 11)
    throw new Error('Calculator expression did not evaluate correctly');

if (!summarizeStructuredData('[{"name":"A","count":1}]').includes('fields: name, count'))
    throw new Error('JSON structured data summary was not produced');

const searchResults = extractExaSearchResults({
    results: [
        {
            title: 'Cusco',
            url: 'https://example.com/cusco',
            highlights: ['Cusco summary'],
            publishedDate: '2026-07-27T00:00:00.000Z',
        },
        {
            title: 'Extra',
            url: 'https://example.com/extra',
            summary: 'Extra result',
        },
    ],
});

if (searchResults.length !== 2
    || searchResults[0].url !== 'https://example.com/cusco'
    || searchResults[0].snippet !== 'Cusco summary'
    || searchResults[0].publishedAt !== '2026-07-27T00:00:00.000Z') {
    throw new Error('Exa search results with citations were not extracted');
}

const duckDuckGoFixture = `
<div class="result results_links results_links_deep web-result">
  <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fcusco&amp;rut=test">Cusco &amp; GNOME</a>
  <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fcusco">Native <b>GNOME</b> chat</a>
</div>
<div class="result results_links result--ad web-result">
  <a class="result__a" href="https://example.com/sponsor">Sponsor</a>
  <a class="result__snippet" href="https://example.com/sponsor">Sponsored result</a>
</div>`;
const duckDuckGoResults = extractDuckDuckGoSearchResults(duckDuckGoFixture);

if (duckDuckGoResults.length !== 2
    || duckDuckGoResults[0].title !== 'Cusco & GNOME'
    || duckDuckGoResults[0].url !== 'https://example.com/cusco'
    || duckDuckGoResults[0].snippet !== 'Native GNOME chat'
    || !duckDuckGoResults[1].sponsored
    || !duckDuckGoResults[1].title.startsWith('Sponsored:')) {
    throw new Error('DuckDuckGo HTML search results were not normalized');
}

let duckDuckGoSearchUrl = '';
let duckDuckGoSearchOptions = null;
const duckDuckGoSearchResult = await searchWeb('native GNOME chat app', {
    id: 'duckduckgo',
    fetcher: async (url, options) => {
        duckDuckGoSearchUrl = url;
        duckDuckGoSearchOptions = options;
        return duckDuckGoFixture;
    },
});

if (duckDuckGoSearchResult.providerId !== 'duckduckgo'
    || !duckDuckGoSearchUrl.startsWith('https://html.duckduckgo.com/html/?')
    || !duckDuckGoSearchUrl.includes('q=native%20GNOME%20chat%20app')
    || !duckDuckGoSearchUrl.includes('kp=-1')
    || !duckDuckGoSearchUrl.includes('k1=1')
    || duckDuckGoSearchOptions.headers.Accept !== 'text/html,application/xhtml+xml') {
    throw new Error('Built-in DuckDuckGo search request was not configured correctly');
}

if (!formatToolResultForTranscript({
    ...duckDuckGoSearchResult,
    name: 'search',
    input: 'native GNOME chat app',
}).includes('via DuckDuckGo')) {
    throw new Error('DuckDuckGo attribution was not included in the search transcript');
}

let exaSearchUrl = '';
let exaSearchOptions = null;
const exaSearchResult = await searchWeb('native GNOME chat app', {
    id: 'exa-search',
    apiKey: 'exa-test-key',
    fetcher: async (url, options) => {
        exaSearchUrl = url;
        exaSearchOptions = options;
        return {
            results: [{
                title: 'Cusco',
                url: 'https://example.com/cusco',
                highlights: ['Cusco summary'],
            }],
        };
    },
});

if (exaSearchResult.providerId !== 'exa-search'
    || exaSearchUrl !== 'https://api.exa.ai/search'
    || exaSearchOptions.method !== 'POST'
    || exaSearchOptions.headers['x-api-key'] !== 'exa-test-key'
    || exaSearchOptions.body.query !== 'native GNOME chat app'
    || exaSearchOptions.body.type !== 'auto'
    || exaSearchOptions.body.numResults !== 5
    || exaSearchOptions.body.contents.highlights.maxCharacters !== 500) {
    throw new Error('Exa Search fallback request was not configured correctly');
}

const deepSeekFixture = {
    results: [
        {
            title: 'Cusco',
            url: 'https://example.com/cusco',
            summary: 'A model-facing summary with &amp; entities.',
            snippet: 'Short UI snippet',
            date: '2026-10-17T00:00:00+00:00',
        },
        { url: 'https://example.com/cusco', summary: 'Duplicate' },
        { title: 'No URL' },
        null,
        { url: 'https://example.com/extra', snippet: 'Snippet fallback', date: null },
    ],
};
const deepSeekResults = extractDeepSeekSearchResults(deepSeekFixture);
if (deepSeekResults.length !== 2
    || deepSeekResults[0].snippet !== 'A model-facing summary with & entities.'
    || deepSeekResults[0].publishedAt !== '2026-10-17T00:00:00+00:00'
    || deepSeekResults[1].title !== 'https://example.com/extra'
    || deepSeekResults[1].snippet !== 'Snippet fallback'
    || 'publishedAt' in deepSeekResults[1]) {
    throw new Error('DeepSeek results did not preserve citations, prefer summaries, and discard duplicates');
}

const boundedDeepSeekResults = extractDeepSeekSearchResults({
    results: Array.from({ length: 8 }, (_, index) => ({
        url: `https://example.com/${index}`,
        summary: 's'.repeat(1200),
    })),
});
if (boundedDeepSeekResults.length !== 5 || boundedDeepSeekResults[0].snippet.length !== 800)
    throw new Error('DeepSeek result count and summary length were not bounded');

let deepSeekSearchUrl = '';
let deepSeekSearchOptions = null;
const deepSeekCancellable = new Gio.Cancellable();
const deepSeekSearchResult = await searchWeb('  GNOME site:gnome.org lang:en  ', {
    id: 'deepseek-search',
    apiKey: 'deepseek-test-key',
    timeoutSeconds: 23,
    cancellable: deepSeekCancellable,
    fetcher: async (url, options) => {
        deepSeekSearchUrl = url;
        deepSeekSearchOptions = options;
        return deepSeekFixture;
    },
});
if (deepSeekSearchResult.providerId !== 'deepseek-search'
    || deepSeekSearchUrl !== 'https://api.deepseek.com/v1/tools/search'
    || deepSeekSearchOptions.method !== 'POST'
    || deepSeekSearchOptions.headers.Authorization !== 'Bearer deepseek-test-key'
    || deepSeekSearchOptions.body.query !== 'GNOME site:gnome.org lang:en'
    || deepSeekSearchOptions.body.count !== 5
    || deepSeekSearchOptions.body.need_content !== false
    || deepSeekSearchOptions.cancellable !== deepSeekCancellable
    || deepSeekSearchOptions.timeoutSeconds !== 23) {
    throw new Error('DeepSeek Search request did not match the documented API contract');
}

if (!formatToolResultForTranscript({
    ...deepSeekSearchResult,
    name: 'search',
    input: deepSeekSearchResult.query,
}).includes('via DeepSeek Search')) {
    throw new Error('DeepSeek Search attribution was not included in the transcript');
}

const unicodeDeepSeekResult = await searchWeb('😀'.repeat(128), {
    id: 'deepseek-search',
    apiKey: 'test-key',
    fetcher: async () => ({ results: [] }),
});
if (unicodeDeepSeekResult.results.length !== 0)
    throw new Error('DeepSeek empty results were not accepted for a valid Unicode query');

for (const { query, apiKey, response, expected } of [
    { query: '😀'.repeat(129), apiKey: 'test-key', expected: '128 characters' },
    { query: '   ', apiKey: 'test-key', expected: 'cannot be empty' },
    { query: 'GNOME', apiKey: '', expected: 'Configure DeepSeek Search credentials' },
    { query: 'GNOME', apiKey: 'test-key', response: {}, expected: 'invalid search response' },
]) {
    let failure = null;
    let requested = false;
    try {
        await searchWeb(query, {
            id: 'deepseek-search',
            apiKey,
            fetcher: async () => {
                requested = true;
                return response;
            },
        });
    } catch (error) {
        failure = error;
    }
    if (!failure?.userMessage?.includes(expected) || (response === undefined && requested))
        throw new Error(`DeepSeek Search did not reject invalid input or response: ${expected}`);
}

const configuredSearchManager = new ToolManager({
    searchConfig: () => ({
        id: 'duckduckgo',
        fetcher: async () => duckDuckGoFixture,
    }),
});
const configuredSearchResult = await configuredSearchManager.runRequest(
    configuredSearchManager.createRequest('search', 'configured local search'),
    { providerId: 'kimi' },
);

if (configuredSearchResult.providerId !== 'duckduckgo')
    throw new Error('The active chat provider overrode the configured search fallback');

const deepSeekSearchManager = new ToolManager({
    searchConfig: () => ({
        id: 'deepseek-search',
        apiKey: 'test-key',
        fetcher: async () => deepSeekFixture,
    }),
});
const managedDeepSeekResult = await deepSeekSearchManager.runRequest(
    deepSeekSearchManager.createRequest('search', 'native GNOME chat'),
    { providerId: 'kimi' },
);
if (managedDeepSeekResult.providerId !== 'deepseek-search' || managedDeepSeekResult.results.length !== 2)
    throw new Error('The configured DeepSeek fallback was not used for another chat provider');

const request = parseToolRequest('/search native GNOME chat app');

if (!request?.requiresPermission || request.name !== 'search')
    throw new Error('Search tool request was not parsed with permission requirement');

if (!commandUsesSudo('sudo systemctl status')
    || !commandUsesSudo('/usr/bin/sudo systemctl status')
    || commandUsesSudo('printf sudoers')) {
    throw new Error('Bash sudo command detection failed');
}

const manager = new ToolManager();
const listedTools = manager.listTools();

if (!listedTools.find((tool) => tool.name === 'calc')?.description)
    throw new Error('Tool metadata did not include descriptions');

if (manager.createRequest('search', 'native GNOME chat app').permissionPolicy !== 'ask')
    throw new Error('Tool request did not preserve permission policy');

for (const toolName of ['file_list', 'file_read', 'bash']) {
    if (manager.createRequest(toolName, '/tmp').permissionPolicy !== 'ask')
        throw new Error(`${toolName} did not require approval`);
}

const calcResult = await manager.runRequest(parseToolRequest('/calc 10 / 2 + 7'));

if (calcResult.output !== '12')
    throw new Error(`Tool manager calculator result was wrong: ${calcResult.output}`);

let releaseFirstExclusiveTool;
let markFirstExclusiveToolStarted;
let activeExclusiveTools = 0;
let maximumActiveExclusiveTools = 0;
const firstExclusiveToolStarted = new Promise((resolve) => {
    markFirstExclusiveToolStarted = resolve;
});
manager.registerTool({
    name: 'exclusive_test',
    label: 'Exclusive test',
    permissionPolicy: 'allow',
    concurrencySafe: false,
    async run(input) {
        activeExclusiveTools += 1;
        maximumActiveExclusiveTools = Math.max(maximumActiveExclusiveTools, activeExclusiveTools);

        if (input === 'first') {
            markFirstExclusiveToolStarted();
            await new Promise((resolve) => {
                releaseFirstExclusiveTool = resolve;
            });
        }

        activeExclusiveTools -= 1;
        return input;
    },
});
const firstExclusiveRun = manager.runRequest(manager.createRequest('exclusive_test', 'first'));
await firstExclusiveToolStarted;
const secondExclusiveCancellable = new Gio.Cancellable();
const secondExclusiveRun = manager.runRequest(
    manager.createRequest('exclusive_test', 'second'),
    { cancellable: secondExclusiveCancellable },
);
await Promise.resolve();

if (maximumActiveExclusiveTools !== 1 || activeExclusiveTools !== 1)
    throw new Error('Conversation turns ran an exclusive registered tool concurrently');

secondExclusiveCancellable.cancel();
const secondExclusiveCancelled = await secondExclusiveRun.then(
    () => false,
    (error) => error.matches?.(Gio.io_error_quark(), Gio.IOErrorEnum.CANCELLED) ?? false,
);

if (!secondExclusiveCancelled || activeExclusiveTools !== 1)
    throw new Error('A cancelled conversation kept waiting for an exclusive registered tool');

releaseFirstExclusiveTool();
await firstExclusiveRun;
await manager.runRequest(manager.createRequest('exclusive_test', 'third'));

if (maximumActiveExclusiveTools !== 1)
    throw new Error('Exclusive registered tool serialization was not preserved');

let releaseInFlightTool;
let markInFlightToolStarted;
const inFlightToolStarted = new Promise((resolve) => {
    markInFlightToolStarted = resolve;
});
manager.registerTool({
    name: 'inflight_cancel_test',
    label: 'In-flight cancellation test',
    permissionPolicy: 'allow',
    concurrencySafe: false,
    async run() {
        markInFlightToolStarted();
        await new Promise((resolve) => {
            releaseInFlightTool = resolve;
        });
        return 'settled';
    },
});
const inFlightCancellable = new Gio.Cancellable();
let inFlightSettled = false;
const inFlightRun = manager.runRequest(
    manager.createRequest('inflight_cancel_test', ''),
    { cancellable: inFlightCancellable },
).finally(() => {
    inFlightSettled = true;
});
await inFlightToolStarted;
inFlightCancellable.cancel();
await Promise.resolve();

if (inFlightSettled)
    throw new Error('Cancellation detached an already-started exclusive tool from its caller');

releaseInFlightTool();
const inFlightResult = await inFlightRun;

if (inFlightResult.output !== 'settled')
    throw new Error('An already-started exclusive tool did not report its final result');

let releaseBuiltInSearch;
let markBuiltInSearchStarted;
let registeredAfterSearchStarted = false;
const builtInSearchStarted = new Promise((resolve) => {
    markBuiltInSearchStarted = resolve;
});
const builtInManager = new ToolManager({
    searchConfig: () => ({
        id: 'duckduckgo',
        fetcher: async () => {
            markBuiltInSearchStarted();
            await new Promise((resolve) => {
                releaseBuiltInSearch = resolve;
            });
            return duckDuckGoFixture;
        },
    }),
});
builtInManager.registerTool({
    name: 'registered_after_search',
    label: 'Registered after search',
    permissionPolicy: 'allow',
    concurrencySafe: false,
    async run() {
        registeredAfterSearchStarted = true;
        return 'done';
    },
});
const builtInSearchRun = builtInManager.runRequest(
    builtInManager.createRequest('search', 'serialized search'),
);
await builtInSearchStarted;
const registeredAfterSearchRun = builtInManager.runRequest(
    builtInManager.createRequest('registered_after_search', ''),
);
await Promise.resolve();

if (registeredAfterSearchStarted)
    throw new Error('A built-in non-concurrency-safe tool bypassed the exclusive tool queue');

releaseBuiltInSearch();
await builtInSearchRun;
await registeredAfterSearchRun;

if (!formatToolResultForTranscript(calcResult).includes('Calculator result'))
    throw new Error('Tool result transcript formatting failed');

const bashDisplay = normalizeToolCallDisplay(createToolCallFromRequest(
    manager.createRequest('bash', 'printf hello'),
));

if (bashDisplay.action !== 'Running command')
    throw new Error('Bash tool display metadata was not normalized');

if (!toolCallBelongsToFollowingAssistant({ name: 'search' })
    || toolCallBelongsToFollowingAssistant({ name: 'search', agentMode: true })
    || toolCallBelongsToFollowingAssistant({})) {
    throw new Error('Explicit tool calls were not assigned to the following assistant response');
}

let removedStandaloneTool = false;
const attachedToolMessages = [];
const pendingToolEntries = [{
    message: {
        role: 'system',
        toolCall: { name: 'search' },
    },
    view: {
        remove: () => {
            removedStandaloneTool = true;
        },
    },
}];
const attachedToolCount = attachAssistantActivityToAssistant(pendingToolEntries, {
    append_tool_result: (message) => {
        attachedToolMessages.push(message);
        return {};
    },
});

if (attachedToolCount !== 1
    || pendingToolEntries.length !== 0
    || attachedToolMessages.length !== 1
    || !removedStandaloneTool) {
    throw new Error('Explicit tool result was not moved into the following assistant response');
}

let removedToolWithoutAdapter = false;
const toolEntryWithoutAdapter = {
    kind: 'tool',
    message: {
        role: 'system',
        toolCall: { name: 'search' },
    },
    view: {
        remove: () => {
            removedToolWithoutAdapter = true;
        },
    },
};
const pendingToolWithoutAdapter = [toolEntryWithoutAdapter];
const missingAdapterCount = attachAssistantActivityToAssistant(
    pendingToolWithoutAdapter,
    {},
);

if (missingAdapterCount !== 0
    || pendingToolWithoutAdapter.length !== 1
    || pendingToolWithoutAdapter[0] !== toolEntryWithoutAdapter
    || removedToolWithoutAdapter) {
    throw new Error('Tool activity was lost when the assistant append adapter was missing');
}

const retriedMissingAdapterCount = attachAssistantActivityToAssistant(
    pendingToolWithoutAdapter,
    { append_tool_result: () => ({}) },
);

if (retriedMissingAdapterCount !== 1
    || pendingToolWithoutAdapter.length !== 0
    || !removedToolWithoutAdapter) {
    throw new Error('Tool activity did not attach after its missing adapter became available');
}

const reasoningEntryRejectedByAdapter = {
    kind: 'reasoning',
    message: {
        role: 'assistant',
        content: '',
        reasoning: { content: 'Retained thought', agentMode: true },
    },
    embeddedView: null,
};
const pendingReasoningRejectedByAdapter = [reasoningEntryRejectedByAdapter];
const rejectedAdapterCount = attachAssistantActivityToAssistant(
    pendingReasoningRejectedByAdapter,
    { append_reasoning_segment: () => null },
);

if (rejectedAdapterCount !== 0
    || pendingReasoningRejectedByAdapter.length !== 1
    || pendingReasoningRejectedByAdapter[0] !== reasoningEntryRejectedByAdapter
    || reasoningEntryRejectedByAdapter.embeddedView !== null) {
    throw new Error('Reasoning activity was lost when its append adapter returned null');
}

const retriedRejectedAdapterCount = attachAssistantActivityToAssistant(
    pendingReasoningRejectedByAdapter,
    { append_reasoning_segment: () => ({}) },
);

if (retriedRejectedAdapterCount !== 1
    || pendingReasoningRejectedByAdapter.length !== 0
    || !reasoningEntryRejectedByAdapter.embeddedView) {
    throw new Error('Reasoning activity did not attach after a null adapter result was retried');
}

const pendingAssistantActivity = [];
const originalReasoningMessage = {
    role: 'assistant',
    content: '',
    reasoning: { content: 'First thought', agentMode: true },
};
const updatedReasoningMessage = {
    ...originalReasoningMessage,
    reasoning: { content: 'Complete thought', agentMode: true },
};
const pendingReasoningView = queueAssistantReasoningMessage(
    pendingAssistantActivity,
    originalReasoningMessage,
);
pendingAssistantActivity.push({
    kind: 'tool',
    message: {
        role: 'system',
        toolCall: { name: 'search', agentMode: true },
    },
});
pendingReasoningView.update_reasoning_message(updatedReasoningMessage);

const attachedAssistantActivity = [];
let updatedEmbeddedReasoning = null;
const attachedActivityCount = attachAssistantActivityToAssistant(pendingAssistantActivity, {
    append_reasoning_segment: (message) => {
        attachedAssistantActivity.push(['reasoning', message]);
        return {
            update_reasoning_message: (nextMessage) => {
                updatedEmbeddedReasoning = nextMessage;
            },
        };
    },
    append_tool_result: (message) => {
        attachedAssistantActivity.push(['tool', message]);
        return {};
    },
});

if (attachedActivityCount !== 2
    || pendingAssistantActivity.length !== 0
    || attachedAssistantActivity[0]?.[0] !== 'reasoning'
    || attachedAssistantActivity[0]?.[1] !== updatedReasoningMessage
    || attachedAssistantActivity[1]?.[0] !== 'tool') {
    throw new Error('Leading Agent activity was not attached to the following assistant in order');
}

const finalReasoningMessage = {
    ...originalReasoningMessage,
    reasoning: { content: 'Final thought', agentMode: true },
};
pendingReasoningView.update_reasoning_message(finalReasoningMessage);

if (updatedEmbeddedReasoning !== finalReasoningMessage)
    throw new Error('Queued Agent reasoning stopped updating after it was attached');

manager.registerTool({
    name: 'image_gen',
    label: 'Image Generation',
    description: 'Generate a test image.',
    inputDescription: 'Image prompt.',
    requiresPermission: true,
    run: async (input) => ({
        prompt: input,
        providerName: 'Test Provider',
        modelId: 'test-image-model',
        imagePath: '/tmp/test-image.png',
        mimeType: 'image/png',
        detail: 'Test Provider · test-image-model',
        output: 'Generated image saved to /tmp/test-image.png',
    }),
});

const imageResult = await manager.runRequest(manager.createRequest('image_gen', 'A mountain at sunrise'));

if (imageResult.imagePath !== '/tmp/test-image.png' || imageResult.prompt !== 'A mountain at sunrise')
    throw new Error('Registered image generation tool result metadata was not preserved');

if (!formatToolResultForTranscript(imageResult).includes('Generated image'))
    throw new Error('Image generation transcript formatting failed');

const imageDisplay = normalizeToolCallDisplay(createToolCallFromResult(imageResult));

if (imageDisplay.action !== 'Generated image' || !imageDisplay.detail.includes('test-image-model'))
    throw new Error('Image generation display metadata was not normalized');

const latestPreview = latestOutputLines('one\ntwo\nthree\nfour');

if (latestPreview !== 'two\nthree\nfour')
    throw new Error(`Bash preview was not limited to three lines: ${latestPreview}`);

const tempRoot = GLib.build_filenamev([
    GLib.get_tmp_dir(),
    `cusco-tools-${GLib.uuid_string_random()}`,
]);
const tempFile = GLib.build_filenamev([tempRoot, 'note.txt']);

GLib.mkdir_with_parents(tempRoot, 0o700);
GLib.file_set_contents(tempFile, 'Cusco file read smoke');

const listResult = await manager.runRequest(manager.createRequest('file_list', tempRoot));

if (!listResult.output.includes('note.txt') || !formatToolResultForTranscript(listResult).includes(tempRoot))
    throw new Error('File list tool did not return the temporary file');

const readResult = await manager.runRequest(manager.createRequest('file_read', tempFile));

if (!readResult.content.includes('Cusco file read smoke') || !formatToolResultForTranscript(readResult).includes('```text'))
    throw new Error('File read tool did not return the temporary file contents');

const longFile = GLib.build_filenamev([tempRoot, 'long.txt']);
GLib.file_set_contents(longFile, 'HEADER' + 'x'.repeat(24000) + 'OMIT_ME' + 'y'.repeat(58000) + 'LAST_ERROR');
const longRead = await manager.runRequest(manager.createRequest('file_read', longFile));
if (!longRead.truncated || longRead.content.length > 60000
    || !longRead.content.startsWith('HEADER') || !longRead.content.endsWith('LAST_ERROR')
    || !longRead.content.includes('[Output truncated') || longRead.content.includes('OMIT_ME')) {
    throw new Error('Long file content did not retain both ends within the character limit');
}

const bashResult = await manager.runRequest(manager.createRequest('bash', 'printf cusco-bash-smoke'));

if (bashResult.exitStatus !== 0 || !bashResult.stdout.includes('cusco-bash-smoke'))
    throw new Error(`Bash tool failed: ${bashResult.output}`);

const failedBash = await manager.runRequest(manager.createRequest(
    'bash', JSON.stringify({
        cmd: "printf 'start\\r\\n10%%\\r50%%\\r100%%\\n'; printf 'failure' >&2; exit 7",
        timeout: 8,
    }), { agentMode: true },
));
if (!failedBash.failed || failedBash.timedOut || failedBash.exitStatus !== 7
    || failedBash.stdout !== 'start\n100%\n' || failedBash.stderr !== 'failure'
    || normalizeToolCallDisplay(createToolCallFromResult(failedBash)).action !== 'Command failed'
    || !formatToolResultForTranscript(failedBash).includes('Timeout: 8s')
    || !bashResult.output.includes('timeout: 300s')
    || latestOutputLines('begin\r\n0%\r100%\r') !== 'begin\n100%') {
    throw new Error(`Bash lost failure status, timeout or progress information: ${failedBash.output}`);
}

const unicode = await runBashCommand("printf '%4095s🌐中文'; printf '%4095s错误' >&2");
if (!unicode.stdout.endsWith('🌐中文') || !unicode.stderr.endsWith('错误'))
    throw new Error('A split pipe read corrupted UTF-8 output');

const longError = await runBashCommand(
    "printf 'ERROR '; printf '%0150000d' 0; printf ' FINAL'; printf 'TRACE %0150000d FAILURE' 0 >&2; exit 2",
);
if (!longError.failed || !longError.stdoutTruncated || !longError.stderrTruncated
    || longError.stdout.length > 40000 || longError.stderr.length > 40000
    || !longError.stdout.startsWith('ERROR ') || !longError.stdout.endsWith(' FINAL')
    || !longError.stderr.startsWith('TRACE ') || !longError.stderr.endsWith(' FAILURE')
    || longError.stdout.split('[Output truncated').length !== 2
    || longError.stdout.indexOf('[Output truncated') > 14000) {
    throw new Error('Long Bash streams lost the start or end of the command diagnostics');
}

const googleToken = 'ya29.test_token_that_must_not_be_visible';
const context7Key = 'ctx7sk-test-key-that-must-not-be-visible';
const redacted = redactSensitiveText(JSON.stringify({
    access_token: googleToken,
    CONTEXT7_API_KEY: context7Key,
}));

if (redacted.includes(googleToken)
    || redacted.includes(context7Key)
    || !redacted.includes('[REDACTED_')) {
    throw new Error('Credential text redaction did not remove OAuth and API key material');
}

const secretOutputResult = await runBashCommand(
    `printf '%s\\n%s\\n' '${googleToken}' '${context7Key}'`,
);
const secretOutputTranscript = formatToolResultForTranscript({
    ...secretOutputResult,
    name: 'bash',
});

if (secretOutputResult.stdout.includes(googleToken)
    || secretOutputResult.stdout.includes(context7Key)
    || secretOutputResult.command.includes(googleToken)
    || secretOutputTranscript.includes(context7Key)) {
    throw new Error('Bash results or transcripts retained credential material');
}

// A credential can straddle both a pipe read and the collector's rolling window.
let secretPreview = '';
const splitSecret = await runBashCommand(
    "printf '%81910sya29.demo_' ''; sleep 0.15; printf 'private_suffix\\n'",
    { onOutput: ({ text }) => { secretPreview += text; } },
);
for (const text of [splitSecret.stdout, secretPreview]) {
    if (!text.includes('[REDACTED_GOOGLE_OAUTH_TOKEN]') || text.includes('private_suffix'))
        throw new Error('Split credential leaked into the command preview or retained tail');
}

let goaTokenExtractionBlocked = false;

try {
    await runBashCommand(
        'gdbus call --session --dest org.gnome.OnlineAccounts --method org.gnome.OnlineAccounts.OAuth2Based.GetAccessToken',
    );
} catch (error) {
    goaTokenExtractionBlocked = error.message.includes('Direct extraction');
}

if (!goaTokenExtractionBlocked)
    throw new Error('Bash allowed direct GNOME Online Accounts token extraction');

let sudoPasswordRequested = false;
const noSudoPromptResult = await runBashCommand('printf no-sudo-prompt', {
    requestSudoPassword: async () => {
        sudoPasswordRequested = true;
        return 'unused';
    },
});

if (sudoPasswordRequested || !noSudoPromptResult.stdout.includes('no-sudo-prompt'))
    throw new Error('Bash requested a sudo password for a non-sudo command');

const emptyBashResult = await manager.runRequest(manager.createRequest('bash', 'true'));
const emptyBashTranscript = formatToolResultForTranscript(emptyBashResult);

if (emptyBashResult.output.includes('stdout: <empty>')
    || emptyBashResult.output.includes('stderr: <empty>')
    || emptyBashTranscript.includes('stdout: <empty>')
    || emptyBashTranscript.includes('stderr: <empty>')) {
    throw new Error('Empty bash output streams should be hidden');
}

let streamedOutput = '';
const streamedBashResult = await manager.runRequest(
    manager.createRequest('bash', "printf 'one\\n'; sleep 0.1; printf 'two\\nthree\\nfour\\n'"),
    {
        onOutput: (chunk) => {
            streamedOutput = appendToolOutputPreview(streamedOutput, chunk.text);
        },
    },
);

if (streamedBashResult.exitStatus !== 0 || !streamedOutput.includes('four'))
    throw new Error(`Bash output was not streamed to the preview callback: ${streamedOutput}`);

if (latestOutputLines(streamedOutput).split('\n').length > 3)
    throw new Error('Streamed bash preview exceeded three visible lines');

const bashCancellable = new Gio.Cancellable();
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
    bashCancellable.cancel();
    return GLib.SOURCE_REMOVE;
});

const cancelledBashResult = await manager.runRequest(
    manager.createRequest('bash', 'printf before-cancel; sleep 2; printf after-cancel'),
    { cancellable: bashCancellable, timeoutSeconds: 5 },
);

if (!cancelledBashResult.cancelled || cancelledBashResult.exitStatus !== 130)
    throw new Error(`Bash cancellation was not reported: ${cancelledBashResult.output}`);

if (!formatToolResultForTranscript(cancelledBashResult).includes('(cancelled)'))
    throw new Error('Cancelled bash result was not formatted as cancelled');

if (normalizeBashTimeoutSeconds() !== 300
    || normalizeBashTimeoutSeconds(60) !== 60
    || normalizeBashTimeoutSeconds(1000) !== 300) {
    throw new Error('Bash timeout normalization did not preserve the bounded heavy-task window');
}

let outputCallbackCount = 0;
let uiHeartbeatCount = 0;
const uiHeartbeatSourceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 10, () => {
    uiHeartbeatCount++;
    return GLib.SOURCE_CONTINUE;
});
const heavyOutputResult = await runBashCommand(
    "yes '0123456789abcdef0123456789abcdef' | head -c 16777216",
    {
        onOutput: () => {
            outputCallbackCount++;
        },
    },
);
GLib.source_remove(uiHeartbeatSourceId);

if (heavyOutputResult.exitStatus !== 0)
    throw new Error(`Heavy-output bash command failed: ${heavyOutputResult.output}`);

if (outputCallbackCount > 8)
    throw new Error(`Heavy bash output was not coalesced: ${outputCallbackCount} UI callbacks`);

if (uiHeartbeatCount < 2)
    throw new Error(`Heavy bash output starved the UI main context: ${uiHeartbeatCount} heartbeats`);

const timeoutStartedAt = GLib.get_monotonic_time();
const processTreeResult = await manager.runRequest(
    manager.createRequest('bash', JSON.stringify({
        command: "sleep 5 & child=$!; printf '%s\\n' \"$child\"; wait",
        timeoutSeconds: 30,
    }), { agentMode: true }),
    { timeoutSeconds: 1 },
);
const timeoutElapsedMs = (GLib.get_monotonic_time() - timeoutStartedAt) / 1000;
const childPid = processTreeResult.stdout.trim().split('\n')[0];

await new Promise((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    });
});

if (!processTreeResult.timedOut || !processTreeResult.failed || processTreeResult.exitStatus !== 124
    || !processTreeResult.output.includes('timeout: 1s (timed out)'))
    throw new Error(`Timed-out bash process tree was not reported correctly: ${processTreeResult.output}`);

if (timeoutElapsedMs > 2500)
    throw new Error(`Timed-out bash process held its pipes for ${timeoutElapsedMs.toFixed(0)}ms`);

if (/^\d+$/.test(childPid) && GLib.file_test(`/proc/${childPid}`, GLib.FileTest.EXISTS))
    throw new Error(`Timed-out bash descendant ${childPid} was left running`);

print('Cusco tools smoke passed');
