import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import { BUNDLED_CATALOG, CATALOG_SCHEMA, CATALOG_OPTIONS, CatalogSnapshot, CatalogService,
    FileCatalogStorage, clone } from '../src/providers/catalog.js';
import { ProviderConfigStore } from '../src/providers/config.js';
import { MemoryApiKeyStore } from '../src/secrets/apiKeyStore.js';
import { buildOpenAiResponsesBody, buildOpenAiCompatibleChatBody, buildAnthropicMessagesBody,
    buildGeminiGenerateContentBody } from '../src/providers/remoteProvider.js';
import { generateImageForProvider } from '../src/providers/imageGeneration.js';

function assert(value, message) { if (!value) throw new Error(message); }
function equal(actual, expected, message) {
    assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)}`);
}
function rejects(callback, message) {
    let failed = false;
    try { callback(); } catch (_) { failed = true; }
    assert(failed, message);
}
const BASE_REVISION = BUNDLED_CATALOG.revision;

function catalog(revision = BASE_REVISION + 1, modify = () => {}) {
    const data = clone(BUNDLED_CATALOG.data);
    data.revision = revision;
    modify(data);
    return data;
}
function snapshot(data) { return new CatalogSnapshot(data, CATALOG_SCHEMA, CATALOG_OPTIONS); }
function provider(data, id = 'openai') { return data.providers.find(item => item.id === id); }

class MemoryStorage {
    constructor() { this.cache = null; this.state = null; this.failCache = false; this.failState = false; }
    loadCache() { return this.cache && clone(this.cache); }
    loadState() { return this.state && clone(this.state); }
    saveCache(value) { if (this.failCache) throw new Error('Disk full'); this.cache = clone(value); }
    saveState(value) { if (this.failState) throw new Error('Settings unwritable'); this.state = clone(value); }
}
function service(fetch, storage = new MemoryStorage()) {
    return new CatalogService({ bundled: BUNDLED_CATALOG, schema: CATALOG_SCHEMA,
        validationOptions: CATALOG_OPTIONS, storage, fetch, now: () => 1000000, random: () => 0 });
}
function ok(data, etag = '"updated-catalog"') { return { status: 200, text: JSON.stringify(data), headers: { etag } }; }

equal(BUNDLED_CATALOG.data.providers.length, 7, 'Provider count changed');
equal(BUNDLED_CATALOG.data.providers.reduce((n, p) => n + p.models.length, 0), 43, 'Chat model count changed');
equal(BUNDLED_CATALOG.data.providers.reduce((n, p) => n + p.imageModels.length, 0), 10, 'Image model count changed');
equal(BUNDLED_CATALOG.getModel('kimi', 'kimi-k3').thinking.maxOutputTokensParameter,
    'max_completion_tokens', 'Kimi output token parameter was lost');
equal(BUNDLED_CATALOG.getModel('anthropic', 'claude-haiku-4-5').thinking.budgets,
    { auto: 2048, low: 1024, medium: 2048, high: 3072 }, 'Budget reasoning was lost');
assert(BUNDLED_CATALOG.getModel('openai', 'gpt-4.1').thinking === false, 'Explicit reasoning disable was lost');
assert(BUNDLED_CATALOG.getModel('grok', 'grok-4.3').thinking.offEffort === 'none', 'Off effort mapping was lost');
assert(BUNDLED_CATALOG.getModel('anthropic', 'claude-fable-5').maxOutputTokens === undefined,
    'Unknown documented limit became an invented number');

for (const mutate of [
    data => { data.schemaVersion = 2; },
    data => { data.minAppVersion = '99.0.0'; },
    data => { data.requiredRuntimeFeatures.push('unimplemented-adapter'); },
    data => { data.providers[1] = clone(data.providers[0]); },
    data => { provider(data).models.push(clone(provider(data).models[0])); },
    data => { provider(data).defaultModelId = 'missing'; },
    data => { provider(data).baseUrl = 'https://example.invalid'; },
    data => { provider(data).aliases = { a: 'b', b: 'a' }; },
    data => { provider(data).models[0].thinking.defaultLevel = 'invalid'; },
    data => { const thinking = provider(data).models[0].thinking; thinking.alwaysOn = true; thinking.levels.push('off'); },
    data => { provider(data).models[0].thinking.api = 'anthropic-adaptive'; },
    data => { provider(data).models[0].thinking.levels.push('minimal'); },
    data => { provider(data).modelDefaults.nativeSearch.tools = ['code_interpreter']; },
    data => { provider(data).models[0].maxOutputTokens = -1; },
    data => { provider(data).models[0].parameters = { magic: { support: 'supported', type: 'number', runtime: true } }; },
    data => { provider(data).models[0].parameters = { temperature: { support: 'supported', type: 'number', runtime: true, minimum: 0, maximum: 1, default: 2 } }; },
    data => { provider(data).models[0].parameters = { temperature: { support: 'supported', type: 'object', runtime: true } }; },
    data => { provider(data).models[0].thinking = JSON.parse('{"api":"openai-responses","levels":["low"],"__proto__":{}}'); },
]) rejects(() => snapshot(catalog(BASE_REVISION + 1, mutate)), 'Invalid or incompatible catalog was accepted');

// Check retained fields against the fixture captured before the catalog migration.
const fixtureFile = Gio.File.new_for_uri(import.meta.url).get_parent().resolve_relative_path('fixtures/model-catalog-baseline.json');
const [, baselineBytes] = fixtureFile.load_contents(null);
const baseline = JSON.parse(new TextDecoder().decode(baselineBytes));
for (const model of baseline.find(item => item.id === 'deepseek').models) {
    if (['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'].includes(model.id)) {
        model.id = 'deepseek-flash';
        model.name = 'DeepSeek Flash';
        model.description = 'DeepSeek V4.1 Flash model with text and image input.';
    }
}
const defaults = new ProviderConfigStore(undefined, { settings: null, apiKeyStore: new MemoryApiKeyStore(), envLookup: () => '' });
for (const [providerId, key, oldId, newId] of [
    ['gemini', 'defaultModelId', 'gemini-3.7-flash', 'gemini-3.8-flash'],
    ['gemini', 'defaultImageModelId', 'gemini-3.1-flash-image', 'gemini-nano-banana-2.1'],
    ['grok', 'defaultImageModelId', 'grok-imagine-image-quality', 'grok-imagine-image-2.0'],
]) {
    const image = key === 'defaultImageModelId';
    const modelsKey = image ? 'imageModels' : 'models';
    const original = baseline.find(item => item.id === providerId);
    equal(BUNDLED_CATALOG.normalizeId(providerId, oldId, image), newId, 'Saved model migration changed');
    original[key] = newId;
    original[modelsKey] = original[modelsKey].filter(model => model.id !== oldId);
}
const geminiBaseline = baseline.find(item => item.id === 'gemini');
geminiBaseline.defaultModelId = 'gemini-4-neon';
for (const [retiredId, targetId] of [
    ['gemini-3.6-flash', 'gemini-3.8-flash'],
    ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
    ['gemini-3.1-pro-preview', 'gemini-4-carbon'],
]) {
    equal(BUNDLED_CATALOG.normalizeId('gemini', retiredId, false), targetId, 'Retired Gemini alias changed');
    geminiBaseline.models = geminiBaseline.models.filter(model => model.id !== retiredId);
}
baseline.find(item => item.id === 'kimi').defaultModelId = 'kimi-k3.1-pro';
const grokBaseline = baseline.find(item => item.id === 'grok');
grokBaseline.defaultModelId = 'grok-4.7';
grokBaseline.models.find(model => model.id === 'grok-4.5').contextWindowTokens = 500000;
for (const oldProvider of baseline) {
    const current = defaults.getProvider(oldProvider.id);
    for (const [key, expected] of Object.entries(oldProvider)) {
        if (['models', 'imageModels'].includes(key)) {
            // New models may be inserted; legacy models keep their relative order.
            const baselineIds = [...new Set(expected.map(model => model.id))];
            equal(current[key].map(model => model.id).filter(id => baselineIds.includes(id)), baselineIds, `${oldProvider.id} order`);
            for (const oldModel of expected) {
                const model = current[key].find(item => item.id === oldModel.id);
                for (const [field, value] of Object.entries(oldModel))
                    equal(model[field], value, `${oldProvider.id}/${model.id}.${field}`);
            }
        } else if (!['apiKeyConfigured', 'enabled'].includes(key))
            equal(current[key], expected, `${oldProvider.id}.${key}`);
    }
}

// Resolve the new catalog entry through the store and serialize its API request.
const kimiK31 = defaults.resolve('kimi', 'kimi-k3.1-pro');
for (const level of ['low', 'high', 'max']) {
    const body = buildOpenAiCompatibleChatBody([], kimiK31.model.id, {
        provider: kimiK31.provider,
        model: kimiK31.model,
        maxOutputTokens: kimiK31.model.maxOutputTokens,
        thinkingLevel: level,
    });
    equal(body.model, 'kimi-k3.1-pro', 'Kimi K3.1 Pro resolved to another model');
    equal(body.reasoning_effort, level, 'Kimi K3.1 Pro reasoning choice did not reach the API');
    equal(body.max_completion_tokens, 131072, 'Kimi K3.1 Pro request default became its documented maximum');
    assert(!['max_tokens', 'thinking', 'temperature', 'top_p', 'frequency_penalty', 'presence_penalty']
        .some(field => field in body), 'Kimi K3.1 Pro sent unsupported request fields');
}
equal(defaults.getDefaultThinkingLevel('kimi', 'kimi-k3.1-pro'), 'max',
    'Kimi K3.1 Pro did not default to Max reasoning');
assert(!defaults.getThinkingLevels('kimi', 'kimi-k3.1-pro').includes('off'),
    'Kimi K3.1 Pro allowed thinking to be disabled');

const geminiHelium = defaults.resolve('gemini', 'gemini-helium');
equal(geminiHelium.model.id, 'gemini-helium', 'Gemini Helium resolved to another model');
equal(geminiHelium.model.contextWindowTokens, 1048576, 'Gemini Helium context window mismatch');
equal(geminiHelium.model.maxOutputTokens, 65536, 'Gemini Helium max output tokens mismatch');
equal(defaults.getThinkingLevels('gemini', 'gemini-helium'), ['minimal', 'low', 'medium', 'high', 'xhigh'],
    'Gemini Helium thinking levels mismatch');
equal(defaults.getDefaultThinkingLevel('gemini', 'gemini-helium'), 'high',
    'Gemini Helium default thinking level mismatch');

const grokMultiAgent = defaults.resolve('grok', 'grok-4.20-multi-agent');
equal(grokMultiAgent.model.id, 'grok-4.20-multi-agent', 'Grok 4.20 Multi-Agent resolved to another model');
equal(grokMultiAgent.model.contextWindowTokens, 1000000, 'Grok 4.20 Multi-Agent context window mismatch');
equal(defaults.getThinkingLevels('grok', 'grok-4.20-multi-agent'), ['low', 'medium', 'high', 'xhigh'],
    'Grok 4.20 Multi-Agent thinking levels mismatch');
equal(defaults.getDefaultThinkingLevel('grok', 'grok-4.20-multi-agent'), 'low',
    'Grok 4.20 Multi-Agent default thinking level mismatch');
equal(defaults.resolve('grok', 'grok-4.5').model.contextWindowTokens, 500000,
    'Grok 4.5 context window should match xAI documentation');
for (const [alias, canonical] of [
    ['grok-4.7-latest', 'grok-4.7'],
    ['grok-4.20-multi-agent-0309', 'grok-4.20-multi-agent'],
    ['grok-3', 'grok-4.3'],
    ['grok-4-0709', 'grok-4.3'],
    ['grok-code-fast-1', 'grok-4.5'],
    ['grok-build-0.1', 'grok-4.5'],
]) {
    equal(BUNDLED_CATALOG.normalizeId('grok', alias, false), canonical,
        `Grok alias ${alias} did not resolve to ${canonical}`);
}
equal(BUNDLED_CATALOG.normalizeId('grok', 'grok-imagine-image-pro', true), 'grok-imagine-image-2.0',
    'Retired grok-imagine-image-pro did not resolve to grok-imagine-image-2.0');

let calls = 0;
const storage = new MemoryStorage();
const updates = service(async ({ etag }) => {
    calls++;
    if (calls === 1) return ok(catalog());
    assert(etag === '"updated-catalog"', 'Accepted payload ETag was not reused');
    return { status: 304, headers: {} };
}, storage);
assert(calls === 0 && storage.state === null, 'Constructor performed network or writes');
let changes = 0;
updates.subscribe((_status, changed) => { if (changed) changes++; });
const first = updates.refresh();
assert(updates.refresh() === first, 'Concurrent checks did not share one promise');
assert((await first).updated && changes === 1 && calls === 1, 'Valid update was not applied once');
assert(storage.cache.current.etag === '"updated-catalog"', 'ETag was not committed with payload');
assert(!(await updates.refresh()).updated && calls === 1, 'Daily check interval was ignored');
assert(!(await updates.refresh({ force: true })).updated && changes === 1 && calls === 2, '304 changed the catalog');
const offline = service(async () => { throw new Error('Offline'); }, storage);
assert(offline.snapshot.revision === BASE_REVISION + 1, 'Offline startup lost cached catalog');
await offline.refresh({ force: true });
assert(offline.snapshot.revision === BASE_REVISION + 1 && offline.getStatus().error === 'Offline', 'Offline failure replaced cached catalog');
assert(offline.getStatus().nextAttemptAt > 1000000, 'Retry backoff was not persisted');
offline.setEnabled(false);
const disabled = service(async () => { throw new Error('Must not request'); }, storage);
assert(!disabled.getStatus().enabled, 'Automatic update preference was not retained');
await disabled.refresh();
assert(disabled.getStatus().error === 'Offline', 'Disabled updater made a request');

for (const response of [
    { status: 200, text: '{', headers: {} },
    ok(catalog(BASE_REVISION)),
    ok(catalog(BASE_REVISION + 1, data => { provider(data).models[0].name = 'Changed without revision'; })),
    ok(catalog(BASE_REVISION + 2, data => { data.minAppVersion = '99.0.0'; })),
    { status: 200, text: ' '.repeat(1024 * 1024 + 1), headers: {} },
    { status: 500, headers: {} },
]) {
    const failing = service(async () => response, storage);
    const before = JSON.stringify(storage.cache);
    const result = await failing.refresh({ force: true });
    assert(Boolean(result.error), 'Invalid update did not report an error');
    assert(failing.snapshot.revision === BASE_REVISION + 1 && JSON.stringify(storage.cache) === before, 'Invalid update modified the accepted cache');
}
const disk = new MemoryStorage();
disk.failCache = true;
const unwritable = service(async () => ok(catalog()), disk);
assert((await unwritable.refresh()).error && unwritable.snapshot.revision === BASE_REVISION, 'Failed atomic write published the snapshot');
let rateLimitRequests = 0;
const rateLimited = service(async () => { rateLimitRequests++; return { status: 429, headers: { 'retry-after': '600' } }; });
await rateLimited.refresh();
assert(rateLimited.getStatus().nextAttemptAt >= 1000600, 'Retry-After was not respected');
await rateLimited.refresh({ force: true });
assert(rateLimitRequests === 1, 'Manual refresh bypassed a server rate limit');
const missing = service(async () => ({ status: 404, headers: {} }));
await missing.refresh();
assert(missing.getStatus().nextAttemptAt >= 1086400, 'Missing feed retried too soon');

// A rate limit longer than the one-day scheduling cap must keep scheduling
// after its first wakeup, without making an early network request.
let later = 1000000;
let longLimitCalls = 0;
const longLimit = new CatalogService({ bundled: BUNDLED_CATALOG, schema: CATALOG_SCHEMA,
    validationOptions: CATALOG_OPTIONS, storage: new MemoryStorage(), now: () => later,
    fetch: async () => { longLimitCalls++; return { status: 429, headers: { 'retry-after': '172800' } }; },
});
await longLimit.refresh();
longLimit.start();
GLib.Source.remove(longLimit._timer);
longLimit._timer = 0;
later += 86400;
await longLimit.refresh();
assert(longLimitCalls === 1 && longLimit._timer > 0, 'Long rate limit stopped automatic scheduling');
longLimit.stop();

const corrupt = new MemoryStorage();
corrupt.cache = { current: { data: { broken: true } }, previous: { data: catalog(BASE_REVISION + 1), etag: 'older' } };
assert(service(async () => {}, corrupt).snapshot.revision === BASE_REVISION + 1, 'Previous accepted snapshot was not recovered');
corrupt.cache = { current: { data: catalog(BASE_REVISION + 1), etag: 'older' } };
const newerApp = new CatalogService({ bundled: snapshot(catalog(BASE_REVISION + 2)), schema: CATALOG_SCHEMA,
    validationOptions: CATALOG_OPTIONS, storage: corrupt, fetch: async () => {} });
assert(newerApp.snapshot.revision === BASE_REVISION + 2, 'An old cache replaced a newer bundled revision');
let missingCalls = 0;
const missingCache = service(async ({ etag }) => {
    missingCalls++;
    if (missingCalls === 1) { assert(etag === '', 'Missing cache sent an ETag'); return { status: 304 }; }
    return ok(catalog(BASE_REVISION + 2));
}, corrupt);
corrupt.cache = null;
assert((await missingCache.refresh({ force: true })).updated && missingCalls === 2, 'Missing-payload 304 did not retry unconditionally');

let finishDownload;
const cancellableUpdate = service(() => new Promise(resolve => { finishDownload = resolve; }));
const pending = cancellableUpdate.refresh();
await Promise.resolve();
cancellableUpdate.stop();
finishDownload(ok(catalog()));
await pending;
assert(cancellableUpdate.snapshot.revision === BASE_REVISION, 'Cancelled download published a snapshot');

class MemorySettings {
    constructor(strings = {}) { this.strings = strings; }
    get_string(key) { return this.strings[key] ?? ''; }
    set_string(key, value) { this.strings[key] = value; }
    get_strv() { return []; }
    set_strv() {}
}
const settings = new MemorySettings({
    'provider-default-models': '{"openai":"gpt-5.6-terra"}',
    'provider-discovered-models': '{"openai":[{"id":"gpt-5.6-sol","thinking":{"api":"openai-responses","levels":["low"]},"obsoleteField":true}]}',
});
const store = new ProviderConfigStore(undefined, { settings, apiKeyStore: new MemoryApiKeyStore(), envLookup: () => '' });
store.setProviderCustomEndpoint('openai', 'https://example.invalid/v1');
const oldRequest = store.forRequest(new Gio.Cancellable());
const nextData = catalog(BASE_REVISION + 1, data => {
    const openai = provider(data);
    openai.defaultModelId = 'new-model';
    openai.models.push({ id: 'new-model', name: 'New model', thinking: false, contextWindowTokens: 90000 });
    const model = openai.models.find(item => item.id === 'gpt-5.6-sol');
    model.thinking.levels = ['low', 'high'];
    model.maxOutputTokens = 64000;
    model.parameters = { temperature: { support: 'supported', runtime: true, type: 'number', minimum: 0, maximum: 1, default: 0.4 } };
    provider(data, 'kimi').defaultModelId = 'kimi-k2.6';
});
store.applyCatalog(snapshot(nextData));
assert(store.getProvider('openai').defaultModelId === 'gpt-5.6-terra', 'Explicit default was overwritten');
assert(store.getProvider('kimi').defaultModelId === 'kimi-k2.6', 'Unselected default did not follow the catalog');
assert(store.getProvider('openai').baseUrl === 'https://example.invalid/v1', 'Custom endpoint was lost');
assert(store.resolve('openai', 'new-model').model.id === 'new-model', 'Discovery hid a new model');
equal(store.getThinkingLevels('openai', 'gpt-5.6-sol'), ['low', 'high'], 'Stale thinking overrode catalog');
assert(!store.resolve('openai', 'gpt-5.6-sol').model.obsoleteField, 'Stale resolved field survived');
assert(oldRequest.resolve('openai', 'gpt-5.6-sol').model.maxOutputTokens === 128000, 'Active turn snapshot changed');
assert(store.resolve('openai', 'gpt-5.6-sol').model.maxOutputTokens === 64000, 'New turn did not receive updated limit');
const removed = clone(nextData);
removed.revision = BASE_REVISION + 2;
const retiredModel = provider(removed).models.find(item => item.id === 'gpt-5.6-sol');
retiredModel.status = 'retired';
delete provider(removed).aliases['gpt-5.6'];
store.applyCatalog(snapshot(removed));
rejects(() => store.assertModelAvailable('openai', 'gpt-5.6-sol'), 'Retired selection silently fell back');
retiredModel.replacementId = 'gpt-5.6-terra';
store.applyCatalog(snapshot(removed));
store.assertModelAvailable('openai', 'gpt-5.6-sol');
assert(store.resolve('openai', 'gpt-5.6-sol').model.id === 'gpt-5.6-terra', 'Declared replacement was not applied');

// Model-controlled defaults and explicit choices reach the correct API fields.
const parameterModel = { parameters: {
    temperature: { support: 'supported', type: 'number', runtime: true, minimum: 0, maximum: 1, default: 0.4 },
} };
const options = { model: parameterModel, maxOutputTokens: 100, thinkingLevel: 'off' };
equal(buildOpenAiResponsesBody([], 'model', options).temperature, 0.4, 'Responses parameter missing');
equal(buildOpenAiCompatibleChatBody([], 'model', options).temperature, 0.4, 'Chat completions parameter missing');
equal(buildAnthropicMessagesBody([], 'model', options).temperature, 0.4, 'Anthropic parameter missing');
equal(buildGeminiGenerateContentBody([], options).generationConfig.temperature, 0.4, 'Gemini parameter missing');
equal(buildOpenAiResponsesBody([], 'model', { ...options, parameters: { temperature: 0.8 } }).temperature, 0.8, 'Explicit parameter did not override default');
rejects(() => buildOpenAiResponsesBody([], 'model', { ...options, parameters: { temperature: 2 } }), 'Out-of-range parameter was sent');
rejects(() => buildOpenAiResponsesBody([], 'model', { ...options, parameters: { seed: 7 } }), 'Unknown parameter was sent');
parameterModel.parameters.temperature.onlyWithoutThinking = true;
assert(!('temperature' in buildOpenAiResponsesBody([], 'model', { ...options, thinkingLevel: 'high' })), 'Incompatible default was sent');
rejects(() => buildOpenAiResponsesBody([], 'model', { ...options, thinkingLevel: 'high', parameters: { temperature: 0.5 } }), 'Reasoning conflict was ignored');

let imageBody;
await generateImageForProvider({ id: 'zai', name: 'Z.ai', baseUrl: 'https://example.invalid', imageApiFormat: 'zai-images' },
    { id: 'image', parameters: { size: { support: 'supported', type: 'string', runtime: true, default: '1024x1024' } } }, 'test', {
        requestJson: async (_url, _headers, body) => { imageBody = body; return { data: [{ b64_json: 'aGVsbG8=' }] }; },
        saveImage: async () => ({ path: '/tmp/catalog-test-image.png', mimeType: 'image/png' }),
    });
assert(imageBody.size === '1024x1024', 'Image catalog parameter was dropped');
await generateImageForProvider(defaults.getProvider('grok'), defaults.getDefaultImageModel('grok'), 'test', {
    requestJson: async (_url, _headers, body) => { imageBody = body; return { data: [{ b64_json: 'aGVsbG8=' }] }; },
    saveImage: async () => ({ path: '/tmp/catalog-test-image.png', mimeType: 'image/png' }),
    apiKey: 'test-key',
});
equal(imageBody.model, 'grok-imagine-image-2.0', 'Grok image migration did not change the request model');
equal(imageBody.quality, 'low', 'Grok image migration did not preserve the retired model’s quality setting');

// Real cache I/O, without writing to the user's installed app or configuration.
const directory = GLib.dir_make_tmp('cusco-catalog-smoke-XXXXXX');
const files = new FileCatalogStorage(directory);
try {
    files.saveCache({ current: { data: catalog(BASE_REVISION + 1), etag: '"one"' } });
    files.saveState({ enabled: false });
    assert(files.loadCache().current.etag === '"one"' && !files.loadState().enabled, 'Atomic cache/state round trip failed');
    GLib.file_set_contents(files.cachePath, '{');
    assert(service(async () => {}, files).snapshot.revision === BASE_REVISION, 'Corrupt disk cache prevented bundled fallback');
} finally {
    for (const path of [files.cachePath, files.settingsPath])
        Gio.File.new_for_path(path).delete(null);
    Gio.File.new_for_path(directory).delete(null);
}
print('Cusco model catalog smoke passed');
