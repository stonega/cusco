import GLib from 'gi://GLib?version=2.0';

import { ProviderConfigStore } from '../src/providers/config.js';
import { MemoryProviderTokenStore, ProviderAuthManager } from '../src/providers/auth.js';
import { MemoryApiKeyStore, SecretServiceApiKeyStore } from '../src/secrets/apiKeyStore.js';

class MemorySettings {
    constructor({ strings = {}, strv = {} } = {}) {
        this._strings = { ...strings };
        this._strv = {};

        for (const [key, value] of Object.entries(strv))
            this._strv[key] = [...value];
    }

    get_string(key) {
        return this._strings[key] ?? '';
    }

    set_string(key, value) {
        this._strings[key] = value;
        return true;
    }

    get_strv(key) {
        return [...(this._strv[key] ?? [])];
    }

    set_strv(key, value) {
        this._strv[key] = [...value];
        return true;
    }
}

class DelayedLookupApiKeyStore {
    lookup() {
        return '';
    }

    store() {
        return true;
    }

    clear() {
        return false;
    }
}

const voidFinishSecretService = {
    COLLECTION_DEFAULT: 'default',
    lookupCalls: 0,
    password_lookup_sync() {
        this.lookupCalls++;
        return '';
    },
    password_store(_schema, _attributes, _collection, _label, _password, _cancellable, callback) {
        callback(this, {});
    },
    password_store_finish() {
        return undefined;
    },
    password_clear(_schema, _attributes, _cancellable, callback) {
        callback(this, {});
    },
    password_clear_finish() {
        return undefined;
    },
};
const voidFinishApiKeyStore = new SecretServiceApiKeyStore(voidFinishSecretService);

if (await voidFinishApiKeyStore.store('ubuntu-provider', 'Ubuntu Provider', 'sk-ubuntu') !== true)
    throw new Error('A void Secret Service finish result was not treated as a successful save');

if (voidFinishApiKeyStore.lookup('ubuntu-provider') !== 'sk-ubuntu'
    || voidFinishSecretService.lookupCalls !== 0) {
    throw new Error('A successful Secret Service save did not populate the session key cache');
}

const configs = [
    {
        id: 'test-remote',
        name: 'Test Remote',
        description: 'Remote provider with no credentials for tests.',
        implemented: true,
        enabled: true,
        apiFormat: 'openai-chat-completions',
        apiKeyRequired: false,
        apiKeyConfigured: false,
        baseUrl: 'https://example.invalid/v1',
        defaultModelId: 'remote-small',
        models: [
            { id: 'remote-small', name: 'Remote Small' },
            { id: 'remote-large', name: 'Remote Large' },
        ],
    },
];

const settings = new MemorySettings({
    strings: {
        'active-provider': 'test-remote',
        'active-model': 'remote-large',
        'provider-default-models': '{"test-remote":"remote-large"}',
    },
    strv: {
        'enabled-providers': ['test-remote'],
    },
});
const store = new ProviderConfigStore(configs, { settings });
const activeSelection = store.getActiveSelection();

if (activeSelection.provider.id !== 'test-remote')
    throw new Error(`Active provider was not loaded from settings: ${activeSelection.provider.id}`);

if (activeSelection.model.id !== 'remote-large')
    throw new Error(`Active model was not loaded from settings: ${activeSelection.model.id}`);

store.setProviderEnabled('test-remote', false);

if (settings.get_strv('enabled-providers').includes('test-remote'))
    throw new Error('Disabled provider was not persisted');

if (store.getActiveSelection().provider !== null)
    throw new Error('Provider store should allow no active provider');

store.setDefaultModel('test-remote', 'remote-small');

if (!settings.get_string('provider-default-models').includes('"test-remote":"remote-small"'))
    throw new Error('Provider default model was not persisted');

store.setActiveSelection('test-remote', 'remote-small');

if (settings.get_string('active-provider') !== 'test-remote' || settings.get_string('active-model') !== 'remote-small')
    throw new Error('Active selection was not persisted');

const defaultStore = new ProviderConfigStore(undefined, {
    settings: null,
    apiKeyStore: new MemoryApiKeyStore({ zai: 'zai-key' }),
    envLookup: () => '',
});

const subscriptionSettings = new MemorySettings({
    strings: {
        'provider-auth-methods': '{"openai":"chatgpt-subscription"}',
    },
    strv: {
        'enabled-providers': ['openai'],
    },
});
const subscriptionAuthManager = new ProviderAuthManager({
    tokenStore: new MemoryProviderTokenStore({
        'openai:chatgpt-subscription': {
            accessToken: 'subscription-token',
            refreshToken: 'subscription-refresh',
            tokenType: 'Bearer',
            accountId: 'account-fixture',
            expiresAt: Date.now() + 3600_000,
        },
    }),
    envLookup: () => '',
});
const subscriptionStore = new ProviderConfigStore(undefined, {
    settings: subscriptionSettings,
    apiKeyStore: new MemoryApiKeyStore(),
    authManager: subscriptionAuthManager,
    envLookup: () => '',
});

if (subscriptionStore.getProvider('openai').authMethodId !== 'chatgpt-subscription'
    || !subscriptionStore.getAuthenticationStatus('openai').configured
    || !subscriptionStore.canEnableProvider('openai')) {
    throw new Error('Persisted ChatGPT subscription authentication was not restored');
}

const subscriptionRuntime = subscriptionStore.createProvider('openai');
if (subscriptionRuntime._config.apiKey !== ''
    || typeof subscriptionRuntime._config.authorizeRequest !== 'function') {
    throw new Error('Subscription authentication was not isolated behind the remote request authorizer');
}

subscriptionStore.setAuthenticationMethod('openai', 'api-key');
if (subscriptionStore.isProviderEnabled('openai')
    || JSON.parse(subscriptionSettings.get_string('provider-auth-methods')).openai !== 'api-key') {
    throw new Error('Changing to an unconfigured API key did not persist and disable the provider');
}

subscriptionStore.setAuthenticationMethod('openai', 'chatgpt-subscription');
if (!subscriptionStore.canEnableProvider('openai'))
    throw new Error('Returning to the connected subscription did not restore provider readiness');
const builtInModelsMissingContext = defaultStore.listProviders()
    .filter((provider) => !provider.customizable)
    .flatMap((provider) => provider.models
        .filter((model) => !Number.isFinite(model.contextWindowTokens) || model.contextWindowTokens <= 0)
        .map((model) => `${provider.id}/${model.id}`));

if (builtInModelsMissingContext.length > 0)
    throw new Error(`Built-in chat models are missing context windows: ${builtInModelsMissingContext.join(', ')}`);

const builtInModelsMissingOutputLimit = defaultStore.listProviders()
    .filter((provider) => !provider.customizable)
    .flatMap((provider) => provider.models
        .filter((model) => !Number.isFinite(model.maxOutputTokens) || model.maxOutputTokens <= 0)
        .map((model) => `${provider.id}/${model.id}`));

if (builtInModelsMissingOutputLimit.length > 0)
    throw new Error(`Built-in chat models are missing output limits: ${builtInModelsMissingOutputLimit.join(', ')}`);

if (defaultStore.resolve('openai', 'gpt-5.6-sol').model.maxOutputTokens !== 128000)
    throw new Error('OpenAI GPT-5.6 Sol output limit should match the model catalog');

if (defaultStore.resolve('kimi', 'kimi-k3').model.maxOutputTokens !== 131072)
    throw new Error('Kimi K3 output limit should match the model catalog');

if (defaultStore.resolve('deepseek', 'deepseek-v4-pro').model.maxOutputTokens !== 384000)
    throw new Error('DeepSeek V4 Pro output limit should match the model catalog');

if (defaultStore.resolve('deepseek', 'deepseek-flash').model.maxOutputTokens !== 384000)
    throw new Error('DeepSeek Flash output limit should match the model catalog');

if (defaultStore.getDefaultModel('openai').id !== 'gpt-5.6-sol')
    throw new Error('OpenAI default GPT-5.6 Sol model was not configured');

const openAiModelIds = defaultStore.getProvider('openai').models.map((model) => model.id);
const expectedOpenAiGpt56ModelIds = ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna'];

if (!expectedOpenAiGpt56ModelIds.every((modelId) => openAiModelIds.includes(modelId)))
    throw new Error(`OpenAI GPT-5.6 model family was not configured: ${openAiModelIds.join(', ')}`);

if (defaultStore.resolve('openai', 'gpt-5.6').model.id !== 'gpt-5.6-sol')
    throw new Error('OpenAI GPT-5.6 alias should resolve to GPT-5.6 Sol');

if (defaultStore.resolve('openai', 'gpt-5.6-terra').model.contextWindowTokens !== 1050000)
    throw new Error('OpenAI GPT-5.6 context window should be 1.05M tokens');

if (defaultStore.getThinkingLevels('openai', 'gpt-5.6-sol').join(',') !== 'off,auto,low,medium,high,xhigh,max')
    throw new Error('OpenAI GPT-5.6 should expose all supported reasoning efforts');

if (defaultStore.getThinkingLevels('openai', 'gpt-5.5').join(',') !== 'off,auto,low,medium,high')
    throw new Error('OpenAI GPT-5.5 should keep the baseline OpenAI reasoning efforts');

if (defaultStore.resolve('openai', 'gpt-5.4-mini').model.contextWindowTokens !== 400000)
    throw new Error('OpenAI GPT-5.4 mini context window should be 400K tokens');

if (defaultStore.resolve('anthropic', 'claude-haiku-4-5-20251001').model.id !== 'claude-haiku-4-5'
    || defaultStore.resolve('anthropic', 'claude-haiku-4-5').model.contextWindowTokens !== 200000) {
    throw new Error('Claude Haiku 4.5 context window should be 200K tokens');
}

const anthropicProvider = defaultStore.getProvider('anthropic');
const expectedAnthropicModelIds = [
    'claude-fable-5-2',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-haiku-5-5',
    'claude-fable-5',
    'claude-opus-5',
    'claude-sonnet-5',
    'claude-haiku-4-5',
];

if (anthropicProvider.models.map((model) => model.id).join(',') !== expectedAnthropicModelIds.join(','))
    throw new Error(`Anthropic model list was not limited to current models: ${anthropicProvider.models.map((model) => model.id).join(', ')}`);

if (defaultStore.getDefaultModel('anthropic').id !== 'claude-sonnet-5')
    throw new Error('Claude Sonnet 5 should be the default Anthropic model');

if (defaultStore.getThinkingLevels('anthropic', 'claude-fable-5').join(',') !== 'low,medium,high,xhigh,max')
    throw new Error('Claude Fable 5 should expose always-on adaptive thinking efforts');

for (const modelId of ['claude-opus-5', 'claude-sonnet-5']) {
    if (defaultStore.getThinkingLevels('anthropic', modelId).join(',') !== 'off,low,medium,high,xhigh,max')
        throw new Error(`${modelId} should expose adaptive thinking and every supported effort`);

    if (defaultStore.getDefaultThinkingLevel('anthropic', modelId) !== 'high')
        throw new Error(`${modelId} should default to the documented high effort`);
}

if (defaultStore.getThinkingLevels('anthropic', 'claude-haiku-4-5').join(',') !== 'off,auto,low,medium,high')
    throw new Error('Claude Haiku 4.5 should keep manual extended-thinking budgets');

const staleAnthropicSettings = new MemorySettings({
    strings: {
        'provider-default-models': '{"anthropic":"claude-sonnet-4-6"}',
        'provider-discovered-models': '{"anthropic":[{"id":"claude-opus-4-8"},{"id":"claude-sonnet-4-6"},{"id":"claude-haiku-4-5-20251001"}]}',
    },
});
const staleAnthropicStore = new ProviderConfigStore(undefined, {
    settings: staleAnthropicSettings,
    apiKeyStore: new MemoryApiKeyStore({ anthropic: 'anthropic-key' }),
    envLookup: () => '',
});

if (staleAnthropicStore.getProvider('anthropic').models.map((model) => model.id).join(',') !== expectedAnthropicModelIds.join(','))
    throw new Error('Stale Anthropic settings did not migrate to the current curated catalog');

if (staleAnthropicStore.getDefaultModel('anthropic').id !== 'claude-sonnet-5')
    throw new Error('Stale Anthropic default should fall back to Claude Sonnet 5');

const gemini38Model = defaultStore.resolve('gemini', 'gemini-3.8-flash').model;

if (gemini38Model.contextWindowTokens !== 1048576 || gemini38Model.maxOutputTokens !== 65536)
    throw new Error('Gemini 3.8 Flash token limits should match the documented API limits');

const geminiHeliumModel = defaultStore.resolve('gemini', 'gemini-helium').model;

if (geminiHeliumModel.contextWindowTokens !== 1048576 || geminiHeliumModel.maxOutputTokens !== 65536)
    throw new Error('Gemini Helium token limits should match the documented API limits');

if (defaultStore.resolve('grok', 'grok4.6').model.id !== 'grok-4.6')
    throw new Error('Grok 4.6 alias should resolve to the canonical model id');

if (defaultStore.resolve('grok', 'grok-4.7-latest').model.id !== 'grok-4.7')
    throw new Error('Grok 4.7 latest alias should resolve to the canonical model id');

if (defaultStore.getDefaultModel('grok').id !== 'grok-4.7')
    throw new Error('Grok default model should be Grok 4.7');

if (defaultStore.resolve('grok', 'grok-4.6').model.contextWindowTokens !== 500000)
    throw new Error('Grok 4.6 context window should be 500K tokens');

if (defaultStore.resolve('grok', 'grok-4.5').model.contextWindowTokens !== 500000)
    throw new Error('Grok 4.5 context window should be 500K tokens');

if (defaultStore.resolve('grok', 'grok-4.3').model.contextWindowTokens !== 1000000)
    throw new Error('Grok 4.3 context window should be 1M tokens');

if (defaultStore.resolve('grok', 'grok-4.20-multi-agent').model.contextWindowTokens !== 1000000)
    throw new Error('Grok 4.20 Multi-Agent context window should be 1M tokens');

const expectedNativeSearchTools = {
    openai: 'web_search',
    anthropic: 'web_search',
    gemini: 'google_search,url_context',
    deepseek: 'web_search',
    grok: 'web_search,x_search',
    zai: 'web_search',
};

for (const [providerId, expectedTools] of Object.entries(expectedNativeSearchTools)) {
    const actualTools = defaultStore.getNativeSearchTools(providerId).join(',');

    if (actualTools !== expectedTools)
        throw new Error(`${providerId} native search tools were wrong: ${actualTools}`);
}

for (const providerId of ['kimi']) {
    if (defaultStore.getNativeSearchTools(providerId).length > 0)
        throw new Error(`${providerId} should use the configured web search fallback`);
}

if (defaultStore.listProviders().some((provider) => provider.customizable))
    throw new Error('An empty custom provider placeholder should not appear before the user adds one');

if (defaultStore.getProvider('grok').apiFormat !== 'openai-responses')
    throw new Error('Grok should use the Responses API for native Web and X search');

const deepSeekProvider = defaultStore.getProvider('deepseek');

if (deepSeekProvider.apiFormat !== 'openai-responses'
    || deepSeekProvider.baseUrl !== 'https://api.deepseek.com'
    || deepSeekProvider.supportsImageAttachments !== false
    || deepSeekProvider.supportsReasoningContentItems !== true) {
    throw new Error('DeepSeek should use the Responses API with model-specific image input and reasoning history');
}

const deepSeekModelIds = deepSeekProvider.models.map((model) => model.id);
const expectedDeepSeekModelIds = [
    'deepseek-v4-pro',
    'deepseek-flash',
];

if (deepSeekModelIds.join(',') !== expectedDeepSeekModelIds.join(','))
    throw new Error(`DeepSeek model list was not limited to supported models: ${deepSeekModelIds.join(', ')}`);

const deepSeekVisionModel = defaultStore.resolve('deepseek', 'deepseek-flash').model;

if (deepSeekVisionModel.contextWindowTokens !== 1000000
    || deepSeekVisionModel.supportsImageAttachments !== true
    || deepSeekVisionModel.supportedImageMimeTypes.join(',') !== 'image/jpeg,image/png,image/gif,image/webp') {
    throw new Error('DeepSeek Flash metadata was incomplete');
}

if (defaultStore.getNativeSearchTools('deepseek', 'deepseek-flash').length !== 0)
    throw new Error('DeepSeek Flash should use the configured search fallback');

if (defaultStore.getWebSearchProviderId() !== 'duckduckgo'
    || defaultStore.createWebSearchFallbackConfig().apiKeyRequired) {
    throw new Error('Built-in DuckDuckGo was not configured as the no-key web search fallback');
}

const outputLimitCustomSettings = new MemorySettings();
const outputLimitCustomStore = new ProviderConfigStore(undefined, {
    settings: outputLimitCustomSettings,
    apiKeyStore: new MemoryApiKeyStore(),
    envLookup: () => '',
});
const addedCustomProvider = await outputLimitCustomStore.addCustomProvider({
    name: 'Output Limits API',
    baseUrl: 'https://example.invalid/v1',
    models: [
        { id: 'custom-default' },
        { id: 'custom-explicit', maxOutputTokens: 24576, contextWindowTokens: 100000 },
    ],
});

if (outputLimitCustomStore.resolve(addedCustomProvider.id, 'custom-default').model.maxOutputTokens !== 16384)
    throw new Error('Custom models should default to 16,384 output tokens');

const explicitCustomModel = outputLimitCustomStore.resolve(addedCustomProvider.id, 'custom-explicit').model;

if (explicitCustomModel.maxOutputTokens !== 24576 || explicitCustomModel.contextWindowTokens !== 100000)
    throw new Error('Custom model output/context overrides were not preserved');

const outputLimitPersistedCustomProviders = JSON.parse(
    outputLimitCustomSettings.get_string('custom-openai-compatible-providers'),
);
const persistedExplicitModel = outputLimitPersistedCustomProviders[0].models
    .find((model) => model.id === 'custom-explicit');

if (persistedExplicitModel.maxOutputTokens !== 24576 || persistedExplicitModel.contextWindowTokens !== 100000)
    throw new Error('Custom model output/context overrides were not persisted');

const webSearchSettings = new MemorySettings({
    strings: {
        'web-search-provider': 'exa-search',
    },
});
const persistedWebSearchStore = new ProviderConfigStore(undefined, {
    settings: webSearchSettings,
    apiKeyStore: new MemoryApiKeyStore({ 'exa-search': 'persisted-exa-key' }),
    envLookup: () => '',
});

if (persistedWebSearchStore.getWebSearchProviderId() !== 'exa-search')
    throw new Error('Persisted Exa Search fallback selection was not restored');

persistedWebSearchStore.setWebSearchProviderId('duckduckgo');

if (webSearchSettings.get_string('web-search-provider') !== 'duckduckgo')
    throw new Error('DuckDuckGo fallback selection was not persisted');

defaultStore.setWebSearchProviderId('exa-search');
await defaultStore.setWebSearchApiKey('exa-test-key');

if (defaultStore.getWebSearchApiKeyStatus().source !== 'secret'
    || defaultStore.createWebSearchFallbackConfig().apiKey !== 'exa-test-key') {
    throw new Error('Exa Search fallback credentials were not stored in Secret Service');
}

await defaultStore.clearWebSearchApiKey();
defaultStore.setWebSearchProviderId('duckduckgo');

const deepSeekSearchSettings = new MemorySettings({
    strings: { 'web-search-provider': 'deepseek-search' },
});
const deepSeekSearchKeys = new MemoryApiKeyStore({
    deepseek: 'shared-deepseek-key',
    'exa-search': 'independent-exa-key',
});
const deepSeekSearchStore = new ProviderConfigStore(undefined, {
    settings: deepSeekSearchSettings,
    apiKeyStore: deepSeekSearchKeys,
    envLookup: (name) => name === 'DEEPSEEK_API_KEY' ? 'environment-deepseek-key' : '',
});

if (deepSeekSearchStore.getWebSearchProviderId() !== 'deepseek-search'
    || deepSeekSearchStore.createWebSearchFallbackConfig().id !== 'deepseek-search'
    || deepSeekSearchStore.createWebSearchFallbackConfig().apiKey !== 'shared-deepseek-key'
    || !deepSeekSearchStore.listWebSearchProviders().find((provider) => provider.id === 'deepseek-search')?.apiKeyConfigured
    || deepSeekSearchStore.getWebSearchApiKeyStatus('deepseek-search').source !== 'secret') {
    throw new Error('DeepSeek Search did not restore its selection and reuse the stored DeepSeek key');
}

deepSeekSearchStore.setProviderEnabled('deepseek', false);
deepSeekSearchStore.setProviderCustomEndpoint('deepseek', 'https://gateway.example/v1');
if (deepSeekSearchStore.createWebSearchFallbackConfig().apiKey !== 'shared-deepseek-key'
    || deepSeekSearchStore.createWebSearchFallbackConfig().baseUrl) {
    throw new Error('DeepSeek Search must work independently of chat enablement and endpoint overrides');
}

await deepSeekSearchStore.setWebSearchApiKey('updated-search-key');
if (deepSeekSearchKeys.lookup('deepseek') !== 'updated-search-key'
    || deepSeekSearchKeys.lookup('deepseek-search')
    || deepSeekSearchStore.getApiKeyStatus('deepseek').source !== 'secret') {
    throw new Error('Saving a DeepSeek Search key did not update the shared DeepSeek credential');
}

await deepSeekSearchStore.setApiKey('deepseek', 'updated-chat-key');
if (deepSeekSearchStore.createWebSearchFallbackConfig().apiKey !== 'updated-chat-key')
    throw new Error('DeepSeek Search did not pick up a key saved through chat settings');

await deepSeekSearchStore.clearWebSearchApiKey();
if (deepSeekSearchKeys.lookup('deepseek')
    || deepSeekSearchKeys.lookup('exa-search') !== 'independent-exa-key'
    || deepSeekSearchStore.getWebSearchApiKeyStatus('deepseek-search').source !== 'environment'
    || deepSeekSearchStore.getApiKeyStatus('deepseek').source !== 'environment'
    || deepSeekSearchStore.createWebSearchFallbackConfig().apiKey !== 'environment-deepseek-key') {
    throw new Error('Clearing the shared DeepSeek key did not preserve Exa and fall back to the environment');
}

deepSeekSearchStore.setWebSearchProviderId('exa-search');
if (deepSeekSearchSettings.get_string('web-search-provider') !== 'exa-search'
    || deepSeekSearchStore.createWebSearchFallbackConfig().apiKey !== 'independent-exa-key') {
    throw new Error('Switching from DeepSeek Search did not preserve the Exa key and selection');
}

deepSeekSearchStore.setWebSearchProviderId('deepseek-search');
if (deepSeekSearchSettings.get_string('web-search-provider') !== 'deepseek-search')
    throw new Error('DeepSeek Search selection was not persisted');

const missingDeepSeekSearchStore = new ProviderConfigStore(undefined, {
    settings: null,
    apiKeyStore: new MemoryApiKeyStore(),
    envLookup: () => '',
});
missingDeepSeekSearchStore.setWebSearchProviderId('deepseek-search');
let missingDeepSeekSearchKeyRejected = false;
try {
    missingDeepSeekSearchStore.createWebSearchFallbackConfig();
} catch (error) {
    missingDeepSeekSearchKeyRejected = error.message.includes('DEEPSEEK_API_KEY');
}
if (!missingDeepSeekSearchKeyRejected)
    throw new Error('DeepSeek Search accepted a request without credentials');

// Search remains available in stores that do not include the DeepSeek chat provider.
const searchOnlyStore = new ProviderConfigStore(configs, {
    settings: null,
    apiKeyStore: new MemoryApiKeyStore(),
    envLookup: () => '',
});
await searchOnlyStore.setWebSearchApiKey('search-only-key', 'deepseek-search');
searchOnlyStore.setWebSearchProviderId('deepseek-search');
if (searchOnlyStore.createWebSearchFallbackConfig().apiKey !== 'search-only-key')
    throw new Error('DeepSeek Search required the DeepSeek chat provider to be present');

const grokProvider = defaultStore.getProvider('grok');

if (grokProvider.defaultModelId !== 'grok-4.7'
    || grokProvider.models.map((model) => model.id).join(',') !== 'grok-4.7,grok-4.6,grok-4.5,grok-4.3,grok-4.20-multi-agent') {
    throw new Error('Grok 4.7 should lead the supported Grok model catalog');
}

if (defaultStore.getThinkingLevels('grok', 'grok-4.7').join(',') !== 'low,medium,high,xhigh')
    throw new Error('Grok 4.7 should expose low/medium/high/xhigh reasoning levels');

if (defaultStore.getDefaultThinkingLevel('grok', 'grok-4.7') !== 'high')
    throw new Error('Grok 4.7 should default to high reasoning');

if (defaultStore.getThinkingLevels('grok', 'grok-4.6').join(',') !== 'low,medium,high,xhigh')
    throw new Error('Grok 4.6 should expose low/medium/high/xhigh reasoning levels');

if (defaultStore.getDefaultThinkingLevel('grok', 'grok-4.6') !== 'high')
    throw new Error('Grok 4.6 should default to high reasoning');

if (defaultStore.getThinkingLevels('grok', 'grok-4.5').join(',') !== 'low,medium,high')
    throw new Error('Grok 4.5 should expose low/medium/high reasoning levels');

if (defaultStore.getDefaultThinkingLevel('grok', 'grok-4.5') !== 'high')
    throw new Error('Grok 4.5 should default to high reasoning');

if (defaultStore.getThinkingLevels('grok', 'grok-4.3').join(',') !== 'off,low,medium,high')
    throw new Error('Grok 4.3 should expose off/low/medium/high reasoning levels');

if (defaultStore.getThinkingLevels('grok', 'grok-4.20-multi-agent').join(',') !== 'low,medium,high,xhigh'
    || defaultStore.getDefaultThinkingLevel('grok', 'grok-4.20-multi-agent') !== 'low') {
    throw new Error('Grok 4.20 Multi-Agent should expose low/medium/high/xhigh reasoning and default to low');
}

const discoveredContextStore = new ProviderConfigStore(undefined, {
    settings: new MemorySettings({
        strings: {
            'provider-discovered-models': '{"openai":[{"id":"gpt-5.6"},{"id":"gpt-5.4-mini"}],"grok":[{"id":"grok-4.3"}]}',
        },
    }),
    apiKeyStore: new MemoryApiKeyStore(),
    envLookup: () => '',
});

if (discoveredContextStore.resolve('openai', 'gpt-5.6').model.id !== 'gpt-5.6-sol')
    throw new Error('Discovered OpenAI GPT-5.6 alias should be normalized to GPT-5.6 Sol');

if (discoveredContextStore.getThinkingLevels('openai', 'gpt-5.6-sol').join(',') !== 'off,auto,low,medium,high,xhigh,max')
    throw new Error('Discovered OpenAI GPT-5.6 models should be enriched with reasoning support');

if (discoveredContextStore.resolve('openai', 'gpt-5.4-mini').model.contextWindowTokens !== 400000)
    throw new Error('Discovered OpenAI models should be enriched with known context windows');

if (discoveredContextStore.resolve('grok', 'grok-4.3').model.contextWindowTokens !== 1000000)
    throw new Error('Discovered Grok models should be enriched with known context windows');

if (discoveredContextStore.getThinkingLevels('grok', 'grok-4.3').join(',') !== 'off,low,medium,high')
    throw new Error('Discovered Grok models should be enriched with reasoning support');

const zaiProvider = defaultStore.getProvider('zai');

if (zaiProvider.baseUrl !== 'https://api.z.ai/api/paas/v4' || zaiProvider.chatPath !== '/chat/completions')
    throw new Error('Z.ai API endpoint was not configured');

if (defaultStore.getDefaultModel('zai').id !== 'glm-5.3')
    throw new Error('Z.ai default GLM-5.3 model was not configured');

const zaiModelIds = zaiProvider.models.map((model) => model.id);
const zaiImageModelIds = zaiProvider.imageModels.map((model) => model.id);
const expectedZaiModelIds = 'glm-5.4,glm-5.3,glm-5.3-flash,glm-5.3-flashx,glm-5.3-flashx-legal,glm-5.2,glm-5-turbo';

if (zaiModelIds.join(',') !== expectedZaiModelIds)
    throw new Error(`Z.ai model list was not limited to supported GLM models: ${zaiModelIds.join(', ')}`);

if (zaiImageModelIds.join(',') !== 'glm-image')
    throw new Error(`Z.ai image model list should only include GLM-Image: ${zaiImageModelIds.join(', ')}`);

if (defaultStore.getDefaultImageModel('zai').id !== 'glm-image')
    throw new Error('Z.ai default image model should be GLM-Image');

if (defaultStore.getImageGenerationSelection().provider.id !== 'openai')
    throw new Error('Default image generation provider should fall back to OpenAI');

const zaiGlm54 = defaultStore.resolve('zai', 'glm5.4').model;

if (zaiGlm54.id !== 'glm-5.4' || zaiGlm54.contextWindowTokens !== 1000000
    || zaiGlm54.maxOutputTokens !== 131072 || zaiGlm54.supportsImageAttachments !== true
    || zaiGlm54.supportsToolStreaming !== true) {
    throw new Error('Z.ai GLM-5.4 alias, capabilities, or token limits were not configured');
}

if (defaultStore.getThinkingLevels('zai', zaiGlm54.id).join(',') !== 'low,high,max'
    || defaultStore.getDefaultThinkingLevel('zai', zaiGlm54.id) !== 'max'
    || defaultStore.getDefaultThinkingLevel('zai', zaiGlm54.id, 'off') !== 'max') {
    throw new Error('Z.ai GLM-5.4 should expose always-on thinking and default to Max effort');
}

if (defaultStore.resolve('zai', 'glm5.3').model.id !== 'glm-5.3')
    throw new Error('Z.ai GLM-5.3 alias should resolve to the canonical model id');

if (defaultStore.resolve('zai', 'glm5.3-flash').model.id !== 'glm-5.3-flash')
    throw new Error('Z.ai GLM-5.3-Flash alias should resolve to the canonical model id');

const zaiGlm53 = defaultStore.resolve('zai', 'glm-5.3').model;

if (zaiGlm53.contextWindowTokens !== 1000000 || zaiGlm53.maxOutputTokens !== 128000)
    throw new Error('Z.ai GLM-5.3 token limits were not configured');

if (defaultStore.getThinkingLevels('zai', 'glm-5.3').join(',') !== 'low,high,max'
    || defaultStore.getDefaultThinkingLevel('zai', 'glm-5.3') !== 'max'
    || defaultStore.getDefaultThinkingLevel('zai', 'glm-5.3', 'off') !== 'max') {
    throw new Error('Z.ai GLM-5.3 should expose always-on thinking and default to Max effort');
}

const zaiGlm53Flash = defaultStore.resolve('zai', 'glm-5.3-flash').model;

if (zaiGlm53Flash.contextWindowTokens !== 1000000
    || zaiGlm53Flash.maxOutputTokens !== 131072
    || zaiGlm53Flash.supportsImageAttachments !== true
    || zaiGlm53Flash.supportsToolStreaming !== true) {
    throw new Error('Z.ai GLM-5.3-Flash capabilities and token limits were not configured');
}

if (defaultStore.getThinkingLevels('zai', 'glm-5.3-flash').join(',') !== 'low,high,max'
    || defaultStore.getDefaultThinkingLevel('zai', 'glm-5.3-flash') !== 'max'
    || defaultStore.getDefaultThinkingLevel('zai', 'glm-5.3-flash', 'off') !== 'max') {
    throw new Error('Z.ai GLM-5.3-Flash should expose always-on thinking and default to Max effort');
}

if (defaultStore.getThinkingLevels('zai', 'glm-5.2').join(',') !== 'off,auto,high,max')
    throw new Error('Z.ai GLM-5.2 should expose thinking effort controls');

if (defaultStore.getThinkingLevels('zai', 'glm-5-turbo').join(',') !== 'off,auto')
    throw new Error('Z.ai GLM-5 Turbo should expose thinking on/off modes');

const staleZaiSettings = new MemorySettings({
    strings: {
        'active-provider': 'zai',
        'active-model': 'glm5.2',
        'provider-default-models': '{"zai":"glm5-turbo"}',
        'provider-discovered-models': '{"zai":[{"id":"glm-4.5-flash"},{"id":"glm5.2"},{"id":"glm-5.1"},{"id":"glm-5-turbo"}]}',
    },
    strv: {
        'enabled-providers': ['zai'],
    },
});
const staleZaiStore = new ProviderConfigStore(undefined, {
    settings: staleZaiSettings,
    apiKeyStore: new MemoryApiKeyStore({ zai: 'zai-key' }),
    envLookup: () => '',
});
const staleZaiModelIds = staleZaiStore.getProvider('zai').models.map((model) => model.id);

if (staleZaiStore.getProvider('zai').defaultModelId !== 'glm-5-turbo')
    throw new Error('Stale Z.ai default model id was not migrated');

if (staleZaiStore.getActiveSelection().model.id !== 'glm-5.2')
    throw new Error('Stale Z.ai active model id was not migrated');

if (staleZaiModelIds.join(',') !== expectedZaiModelIds)
    throw new Error(`Unsupported Z.ai models were loaded from persisted settings: ${staleZaiModelIds.join(', ')}`);

const staleZaiImageSettings = new MemorySettings({
    strings: {
        'provider-default-image-models': '{"zai":"cogview-4-250304"}',
        'provider-discovered-image-models': '{"zai":[{"id":"cogview-4-250304"},{"id":"glm-image"}]}',
        'provider-custom-image-models': '{"zai":[{"id":"cogview-4-250304"}]}',
    },
});
const staleZaiImageStore = new ProviderConfigStore(undefined, {
    settings: staleZaiImageSettings,
    apiKeyStore: new MemoryApiKeyStore({ zai: 'zai-key' }),
    envLookup: () => '',
});
const staleZaiImageModelIds = staleZaiImageStore.getProvider('zai').imageModels.map((model) => model.id);

if (staleZaiImageModelIds.join(',') !== 'glm-image')
    throw new Error(`Unsupported Z.ai image model was loaded: ${staleZaiImageModelIds.join(', ')}`);

const geminiProvider = defaultStore.getProvider('gemini');
const expectedGeminiModelIds = [
    'gemini-4-carbon',
    'gemini-4-neon',
    'gemini-helium',
    'gemini-4-hydrogen',
    'gemini-4-argon',
    'gemini-3.8-flash',
];

if (geminiProvider.defaultModelId !== 'gemini-4-neon')
    throw new Error('Gemini 4 Neon should be the built-in Gemini default');

if (geminiProvider.models.some((model) => ['gemini-3.1-pro', 'gemini-3.1-pro-preview', 'gemini-3.5-flash-lite', 'gemini-3.6-flash'].includes(model.id)))
    throw new Error('Gemini model list still contains retired Gemini 3.1/3.5/3.6 ids');

if (!geminiProvider.models.some((model) => model.id === 'gemini-helium'))
    throw new Error('Gemini Helium model was not configured');

if (geminiProvider.models.map((model) => model.id).join(',') !== expectedGeminiModelIds.join(','))
    throw new Error(`Gemini model list should only include the curated Gemini chat models: ${geminiProvider.models.map((model) => model.id).join(', ')}`);

const geminiImageModelIds = geminiProvider.imageModels.map((model) => model.id);
const expectedGeminiImageModelIds = [
    'gemini-nano-banana-3',
    'gemini-nano-banana-2.1',
    'gemini-3.1-flash-lite-image',
    'gemini-3-pro-image',
];

if (geminiImageModelIds.join(',') !== expectedGeminiImageModelIds.join(','))
    throw new Error(`Gemini image model list should only include supported Gemini image models: ${geminiImageModelIds.join(', ')}`);

if (defaultStore.getDefaultImageModel('gemini').id !== 'gemini-nano-banana-2.1')
    throw new Error('Gemini default image model should be Nano Banana 2.1');

defaultStore.setDefaultImageSelection('gemini', 'gemini-3-pro-image');

if (defaultStore.getImageGenerationSelection().provider.id !== 'gemini'
    || defaultStore.getImageGenerationSelection().model.id !== 'gemini-3-pro-image') {
    throw new Error('Standalone image generation selection was not updated');
}

if (defaultStore.getThinkingLevels('gemini', 'gemini-3.8-flash').join(',') !== 'low,medium,high'
    || defaultStore.getDefaultThinkingLevel('gemini', 'gemini-3.8-flash') !== 'medium'
    || defaultStore.getDefaultThinkingLevel('gemini', 'gemini-3.8-flash', 'minimal') !== 'medium') {
    throw new Error('Gemini 3.8 Flash should expose low/medium/high thinking and default to Medium');
}

if (defaultStore.getThinkingLevels('gemini', 'gemini-helium').join(',') !== 'minimal,low,medium,high,xhigh'
    || defaultStore.getDefaultThinkingLevel('gemini', 'gemini-helium') !== 'high') {
    throw new Error('Gemini Helium should expose minimal/low/medium/high/xhigh thinking and default to High');
}

if (defaultStore.getThinkingLevels('gemini', 'gemini-4-carbon').includes('minimal'))
    throw new Error('Gemini 4 Carbon should not expose minimal thinking');

const staleGeminiSettings = new MemorySettings({
    strings: {
        'active-provider': 'gemini',
        'active-model': 'gemini-3.1-pro',
        'provider-default-models': '{"gemini":"gemini-3.1-pro-preview"}',
        'provider-discovered-models': '{"gemini":[{"id":"gemini-3.1-pro","name":"Gemini 3.1 Pro"},{"id":"gemini-2.5-flash","name":"Gemini 2.5 Flash"}]}',
    },
    strv: {
        'enabled-providers': ['gemini'],
    },
});
const staleGeminiStore = new ProviderConfigStore(undefined, {
    settings: staleGeminiSettings,
    apiKeyStore: new MemoryApiKeyStore({ gemini: 'gemini-key' }),
    envLookup: () => '',
});

if (staleGeminiStore.getDefaultModel('gemini').id !== 'gemini-4-carbon')
    throw new Error('Stale Gemini 3.1 Pro default model id was not migrated to Gemini 4 Carbon');

if (staleGeminiStore.getActiveSelection().model.id !== 'gemini-4-carbon')
    throw new Error('Stale Gemini 3.1 Pro active model id was not migrated to Gemini 4 Carbon');

if (staleGeminiStore.getProvider('gemini').models.some((model) => model.id.startsWith('gemini-2.')))
    throw new Error('Unsupported Gemini 2.x model was loaded from persisted settings');

const retiredGemini36Settings = new MemorySettings({
    strings: {
        'active-provider': 'gemini',
        'active-model': 'gemini-3.6-flash',
        'provider-default-models': '{"gemini":"gemini-3.5-flash-lite"}',
    },
    strv: {
        'enabled-providers': ['gemini'],
    },
});
const retiredGemini36Store = new ProviderConfigStore(undefined, {
    settings: retiredGemini36Settings,
    apiKeyStore: new MemoryApiKeyStore({ gemini: 'gemini-key' }),
    envLookup: () => '',
});

if (retiredGemini36Store.getDefaultModel('gemini').id !== 'gemini-3.8-flash'
    || retiredGemini36Store.getActiveSelection().model.id !== 'gemini-3.8-flash') {
    throw new Error('Retired Gemini 3.5 Flash-Lite / 3.6 Flash selections should migrate to Gemini 3.8 Flash');
}

const retiredGeminiFlashSettings = new MemorySettings({
    strings: {
        'active-provider': 'gemini',
        'active-model': 'gemini-3.7-flash',
        'provider-default-models': '{"gemini":"gemini-3.5-flash"}',
    },
    strv: {
        'enabled-providers': ['gemini'],
    },
});
const retiredGeminiFlashStore = new ProviderConfigStore(undefined, {
    settings: retiredGeminiFlashSettings,
    apiKeyStore: new MemoryApiKeyStore({ gemini: 'gemini-key' }),
    envLookup: () => '',
});

if (retiredGeminiFlashStore.getDefaultModel('gemini').id !== 'gemini-3.8-flash')
    throw new Error('Retired Gemini 3.5 Flash default was not migrated to Gemini 3.8 Flash');

if (retiredGeminiFlashStore.getActiveSelection().model.id !== 'gemini-3.8-flash')
    throw new Error('Retired Gemini 3.7 Flash selection was not migrated to Gemini 3.8 Flash');

const staleGeminiImageSettings = new MemorySettings({
    strings: {
        'provider-default-image-models': '{"gemini":"gemini-2.5-flash-image"}',
        'provider-discovered-image-models': '{"gemini":[{"id":"gemini-2.5-flash-image"},{"id":"gemini-3-pro-image"}]}',
        'provider-custom-image-models': '{"gemini":[{"id":"gemini-2.5-flash-image"}]}',
    },
});
const staleGeminiImageStore = new ProviderConfigStore(undefined, {
    settings: staleGeminiImageSettings,
    apiKeyStore: new MemoryApiKeyStore({ gemini: 'gemini-key' }),
    envLookup: () => '',
});
const staleGeminiImageModelIds = staleGeminiImageStore.getProvider('gemini').imageModels.map((model) => model.id);

if (staleGeminiImageModelIds.includes('gemini-2.5-flash-image'))
    throw new Error('Unsupported Gemini 2.5 image model was loaded from persisted settings');

if (staleGeminiImageStore.getDefaultImageModel('gemini').id !== 'gemini-nano-banana-2.1')
    throw new Error('Stale image discovery must retain the current catalog default');

const kimiProvider = defaultStore.getProvider('kimi');
const kimiModelIds = kimiProvider.models.map((model) => model.id);
const expectedKimiModelIds = ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3', 'kimi-k2.7-code', 'kimi-k2.6'];

if (defaultStore.getDefaultModel('kimi').id !== 'kimi-k3.1-pro')
    throw new Error('Kimi default model should be Kimi K3.1 Pro');

if (kimiModelIds.join(',') !== expectedKimiModelIds.join(','))
    throw new Error(`Kimi model list was not limited to supported models: ${kimiModelIds.join(', ')}`);

if (!kimiProvider.models.every((model) => model.description.includes('Context')))
    throw new Error('Kimi model details should include context length descriptions');

if (defaultStore.resolve('kimi', 'kimi-k3').model.contextWindowTokens !== 1000000)
    throw new Error('Kimi K3 metadata should include its 1M context window');

if (kimiProvider.models.filter((model) => model.id.startsWith('kimi-k2.')).some((model) => model.contextWindowTokens !== 256000))
    throw new Error('Kimi K2 model metadata should retain 256K context windows');

if (defaultStore.getThinkingLevels('kimi', 'kimi-k3').join(',') !== 'max'
    || defaultStore.getDefaultThinkingLevel('kimi', 'kimi-k3') !== 'max') {
    throw new Error('Kimi K3 should expose only its always-on Max thinking effort');
}

if (defaultStore.getThinkingLevels('kimi', 'kimi-k2.7-code').join(',') !== 'auto')
    throw new Error('Kimi K2.7 Code should expose always-on thinking');

if (defaultStore.getThinkingLevels('kimi', 'kimi-k2.6').join(',') !== 'off,auto')
    throw new Error('Kimi K2.6 should expose thinking on/off modes');

const kimiEndpointSettings = new MemorySettings({
    strings: {
        'provider-endpoint-presets': '{"kimi":"cn"}',
    },
});
const kimiEndpointStore = new ProviderConfigStore(undefined, {
    settings: kimiEndpointSettings,
    apiKeyStore: new MemoryApiKeyStore({ kimi: 'kimi-key' }),
    envLookup: () => '',
});

if (kimiEndpointStore.getProvider('kimi').baseUrl !== 'https://api.moonshot.cn/v1')
    throw new Error('Kimi CN endpoint preset was not loaded');

kimiEndpointStore.setProviderCustomEndpoint('kimi', 'https://gateway.example/v1/');

if (kimiEndpointStore.getProvider('kimi').baseUrl !== 'https://gateway.example/v1'
    || !kimiEndpointStore.getProvider('kimi').usesCustomEndpoint
    || !kimiEndpointSettings.get_string('provider-custom-endpoints').includes('https://gateway.example/v1')) {
    throw new Error('Kimi custom endpoint was not normalized and persisted');
}

const reloadedKimiEndpointStore = new ProviderConfigStore(undefined, {
    settings: kimiEndpointSettings,
    apiKeyStore: new MemoryApiKeyStore({ kimi: 'kimi-key' }),
    envLookup: () => '',
});

if (reloadedKimiEndpointStore.getProvider('kimi').baseUrl !== 'https://gateway.example/v1'
    || !reloadedKimiEndpointStore.getProvider('kimi').usesCustomEndpoint) {
    throw new Error('Kimi custom endpoint was not restored');
}

reloadedKimiEndpointStore.setProviderEndpointPreset('kimi', 'cn');

if (reloadedKimiEndpointStore.getProvider('kimi').baseUrl !== 'https://api.moonshot.cn/v1'
    || reloadedKimiEndpointStore.getProvider('kimi').usesCustomEndpoint
    || kimiEndpointSettings.get_string('provider-custom-endpoints') !== '{}'
    || !kimiEndpointSettings.get_string('provider-endpoint-presets').includes('"kimi":"cn"')) {
    throw new Error('Kimi CN endpoint preset did not replace the custom endpoint');
}

reloadedKimiEndpointStore.setProviderCustomEndpoint('kimi', 'https://api.moonshot.ai/v1/');

if (reloadedKimiEndpointStore.getProvider('kimi').usesCustomEndpoint
    || reloadedKimiEndpointStore.getProvider('kimi').endpointPresetId !== 'global') {
    throw new Error('Kimi global official endpoint was incorrectly treated as custom');
}

reloadedKimiEndpointStore.setProviderCustomEndpoint('kimi', 'https://gateway.example/v1');
reloadedKimiEndpointStore.resetProviderEndpoint('kimi');

if (reloadedKimiEndpointStore.getProvider('kimi').baseUrl !== 'https://api.moonshot.ai/v1'
    || reloadedKimiEndpointStore.getProvider('kimi').usesCustomEndpoint
    || reloadedKimiEndpointStore.getProvider('kimi').endpointPresetId !== 'global') {
    throw new Error('Kimi endpoint reset did not restore the default global endpoint');
}

let rejectedInvalidEndpoint = false;

try {
    reloadedKimiEndpointStore.setProviderCustomEndpoint('kimi', 'ftp://gateway.example/v1');
} catch (error) {
    rejectedInvalidEndpoint = error.message.includes('HTTP or HTTPS');
}

if (!rejectedInvalidEndpoint
    || reloadedKimiEndpointStore.getProvider('kimi').baseUrl !== 'https://api.moonshot.ai/v1') {
    throw new Error('Invalid built-in provider endpoint was not rejected safely');
}

const staleKimiSettings = new MemorySettings({
    strings: {
        'active-provider': 'kimi',
        'active-model': 'kimi-k2.5',
        'provider-default-models': '{"kimi":"kimi-k2.5"}',
        'provider-discovered-models': '{"kimi":[{"id":"kimi-k2.7-code"},{"id":"moonshot-v1-128k"},{"id":"kimi-k2.5"},{"id":"kimi-k2.6"}]}',
    },
    strv: {
        'enabled-providers': ['kimi'],
    },
});
const staleKimiStore = new ProviderConfigStore(undefined, {
    settings: staleKimiSettings,
    apiKeyStore: new MemoryApiKeyStore({ kimi: 'kimi-key' }),
    envLookup: () => '',
});
const staleKimiModelIds = staleKimiStore.getProvider('kimi').models.map((model) => model.id);

if (staleKimiModelIds.some((modelId) => modelId === 'kimi-k2.5' || modelId.startsWith('moonshot-')))
    throw new Error('Unsupported Kimi model was loaded from persisted settings');

if (staleKimiStore.getDefaultModel('kimi').id !== 'kimi-k3.1-pro')
    throw new Error('Stale Kimi default model should fall back to Kimi K3.1 Pro');

if (staleKimiStore.getThinkingLevels('kimi', 'kimi-k2.6').join(',') !== 'off,auto')
    throw new Error('Persisted Kimi models should be enriched with thinking support');

if (staleKimiStore.resolve('kimi', 'kimi-k3').model.contextWindowTokens !== 1000000)
    throw new Error('Persisted Kimi models should be enriched with Kimi K3 metadata');

const kimiDiscoveryStore = new ProviderConfigStore(undefined, {
    settings: null,
    apiKeyStore: new MemoryApiKeyStore({ kimi: 'kimi-key' }),
    envLookup: () => '',
});

await kimiDiscoveryStore.discoverModels('kimi', {
    discoverer: async () => [
        { id: 'moonshot-v1-8k' },
        { id: 'kimi-k2.7-code-highspeed' },
        { id: 'kimi-k2.5' },
        { id: 'kimi-k2.7-code' },
        { id: 'kimi-k2.6' },
    ],
});

const discoveredKimiModelIds = kimiDiscoveryStore.getProvider('kimi').models.map((model) => model.id);

if (discoveredKimiModelIds.join(',') !== expectedKimiModelIds.join(','))
    throw new Error(`Kimi discovery did not filter unsupported models: ${discoveredKimiModelIds.join(', ')}`);

if (kimiDiscoveryStore.getProvider('kimi').models.some((model) => model.id === 'kimi-k2.7-code-highspeed'))
    throw new Error('Kimi discovery retained the unsupported high-speed model');

if (kimiDiscoveryStore.getThinkingLevels('kimi', 'kimi-k2.7-code').join(',') !== 'auto')
    throw new Error('Kimi discovery did not enrich thinking support');

if (kimiDiscoveryStore.resolve('kimi', 'kimi-k3').model.contextWindowTokens !== 1000000)
    throw new Error('Kimi discovery did not retain built-in Kimi K3 metadata');

if (defaultStore.getThinkingLevels('deepseek', 'deepseek-v4-pro').join(',') !== 'off,low,high,max'
    || defaultStore.getDefaultThinkingLevel('deepseek', 'deepseek-v4-pro') !== 'high'
    || defaultStore.getDefaultThinkingLevel('deepseek', 'deepseek-v4-pro', 'off') !== 'high') {
    throw new Error('DeepSeek V4 Pro should expose optional Responses reasoning efforts');
}

if (defaultStore.getThinkingLevels('deepseek', 'deepseek-flash').join(',') !== 'off,low,high,max'
    || defaultStore.getDefaultThinkingLevel('deepseek', 'deepseek-flash') !== 'high') {
    throw new Error('DeepSeek Flash should expose Responses reasoning efforts');
}

for (const legacyId of ['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']) {
    const legacyStore = new ProviderConfigStore(undefined, {
        settings: new MemorySettings({
            strings: {
                'active-provider': 'deepseek',
                'active-model': legacyId,
                'provider-default-models': JSON.stringify({ deepseek: legacyId }),
                'provider-discovered-models': JSON.stringify({ deepseek: [
                    { id: 'deepseek-v4-flash', supportsImageAttachments: false },
                    { id: 'deepseek-v4-flash-vision-exp', nativeSearch: { api: 'openai-responses', tools: ['web_search'] } },
                ] }),
            },
            strv: { 'enabled-providers': ['deepseek'] },
        }),
        apiKeyStore: new MemoryApiKeyStore({ deepseek: 'deepseek-key' }),
        envLookup: () => '',
    });
    legacyStore.assertModelAvailable('deepseek', legacyId);
    if (legacyStore.resolve('deepseek', legacyId).model.id !== 'deepseek-flash'
        || legacyStore.getActiveSelection().model.id !== 'deepseek-flash'
        || legacyStore.getDefaultModel('deepseek').id !== 'deepseek-flash'
        || legacyStore.getProvider('deepseek').models.map(model => model.id).join(',') !== expectedDeepSeekModelIds.join(',')
        || !legacyStore.resolve('deepseek', legacyId).model.supportsImageAttachments
        || legacyStore.getNativeSearchTools('deepseek', legacyId).length !== 0) {
        throw new Error(`Legacy DeepSeek selection ${legacyId} did not migrate to the canonical Flash model`);
    }
    legacyStore.dispose();
}

const staleDeepSeekSettings = new MemorySettings({
    strings: {
        'active-provider': 'deepseek',
        'active-model': 'deepseek-v3',
        'provider-default-models': '{"deepseek":"deepseek-v3"}',
        'provider-discovered-models': '{"deepseek":[{"id":"deepseek-v3"},{"id":"deepseek-v4-flash"},{"id":"deepseek-v4-pro"}]}',
    },
    strv: {
        'enabled-providers': ['deepseek'],
    },
});
const staleDeepSeekStore = new ProviderConfigStore(undefined, {
    settings: staleDeepSeekSettings,
    apiKeyStore: new MemoryApiKeyStore({ deepseek: 'deepseek-key' }),
    envLookup: () => '',
});

if (staleDeepSeekStore.getProvider('deepseek').models.some((model) => model.id === 'deepseek-v3'))
    throw new Error('Unsupported DeepSeek model was loaded from persisted settings');

if (staleDeepSeekStore.getThinkingLevels('deepseek', 'deepseek-v4-pro').join(',') !== 'off,low,high,max')
    throw new Error('Persisted DeepSeek models should be enriched with thinking support');

try {
    await defaultStore.discoverModels('zai');
    throw new Error('Z.ai model discovery should not be supported');
} catch (error) {
    if (!error.message.includes('does not support model discovery'))
        throw error;
}

await defaultStore.discoverImageModels('zai');

if (defaultStore.getProvider('zai').imageModels.map((model) => model.id).join(',') !== 'glm-image')
    throw new Error('Z.ai image discovery should only return GLM-Image');

const fallbackSettingsPath = GLib.build_filenamev([
    GLib.get_tmp_dir(),
    `cusco-provider-settings-${GLib.uuid_string_random()}.json`,
]);

try {
    const fallbackStore = new ProviderConfigStore(configs, { settingsPath: fallbackSettingsPath });

    fallbackStore.setProviderEnabled('test-remote', true);
    fallbackStore.setActiveSelection('test-remote', 'remote-large');

    const reloadedFallbackStore = new ProviderConfigStore(configs, { settingsPath: fallbackSettingsPath });
    const reloadedSelection = reloadedFallbackStore.getActiveSelection();

    if (reloadedSelection.provider.id !== 'test-remote' || reloadedSelection.model.id !== 'remote-large')
        throw new Error(`Fallback active selection was not reloaded: ${reloadedSelection.provider.id}/${reloadedSelection.model?.id}`);
} finally {
    if (GLib.file_test(fallbackSettingsPath, GLib.FileTest.EXISTS))
        GLib.unlink(fallbackSettingsPath);
}

const credentialConfigs = [
    configs[0],
    {
        id: 'secure-remote',
        name: 'Secure Remote',
        description: 'Remote provider with stored credentials.',
        implemented: true,
        enabled: false,
        apiFormat: 'openai-chat-completions',
        apiKeyRequired: true,
        apiKeyConfigured: false,
        apiKeyEnvVar: 'SECURE_REMOTE_API_KEY',
        baseUrl: 'https://example.invalid/v1',
        defaultModelId: 'secure-small',
        models: [
            { id: 'secure-small', name: 'Secure Small' },
        ],
    },
];
const environmentSettings = new MemorySettings();
const environmentCredentialStore = new ProviderConfigStore(credentialConfigs, {
    settings: environmentSettings,
    apiKeyStore: new MemoryApiKeyStore(),
    envLookup: name => name === 'SECURE_REMOTE_API_KEY' ? 'sk-environment' : '',
});

if (environmentCredentialStore.getApiKeyStatus('secure-remote').source !== 'environment')
    throw new Error('Environment API key status was not detected');

if (!environmentCredentialStore.isProviderAvailable('secure-remote'))
    throw new Error('Provider with an environment API key was not enabled automatically');

if (!environmentSettings.get_strv('enabled-providers').includes('secure-remote'))
    throw new Error('Environment-enabled provider was not persisted');

environmentCredentialStore.setProviderEnabled('secure-remote', false);
environmentCredentialStore.refreshApiKeyStatus();

if (environmentCredentialStore.isProviderEnabled('secure-remote'))
    throw new Error('API key status refresh overrode a manual provider disable');

const credentialStore = new ProviderConfigStore(credentialConfigs, {
    settings: null,
    apiKeyStore: new MemoryApiKeyStore(),
    envLookup: () => '',
});

if (credentialStore.canEnableProvider('secure-remote'))
    throw new Error('Provider without credentials should not be enableable');

await credentialStore.setApiKey('secure-remote', 'sk-secret');

if (credentialStore.getApiKeyStatus('secure-remote').source !== 'secret')
    throw new Error('Stored API key status did not come from Secret Service store');

if (!credentialStore.isProviderAvailable('secure-remote'))
    throw new Error('Saving an API key did not enable its provider');

const delayedLookupCredentialStore = new ProviderConfigStore(credentialConfigs, {
    settings: null,
    apiKeyStore: new DelayedLookupApiKeyStore(),
    envLookup: () => '',
});
await delayedLookupCredentialStore.setApiKey('secure-remote', 'sk-secret');

if (delayedLookupCredentialStore.getApiKeyStatus('secure-remote').source !== 'secret'
    || !delayedLookupCredentialStore.canEnableProvider('secure-remote')
    || !delayedLookupCredentialStore.isProviderAvailable('secure-remote')) {
    throw new Error('A successful API key save remained disabled while Secret Service lookup lagged');
}

if (!credentialStore.isProviderAvailable('secure-remote'))
    throw new Error('Provider with stored credentials was not available');

if (credentialStore.getFallbackSelection('secure-remote').provider.id !== 'test-remote')
    throw new Error('Fallback provider was not selected from enabled providers');

if (credentialStore.createProvider('secure-remote').name !== 'Secure Remote')
    throw new Error('Credential-backed provider was not created');

await credentialStore.clearApiKey('secure-remote');

if (credentialStore.isProviderAvailable('secure-remote')
    || credentialStore.isProviderEnabled('secure-remote')) {
    throw new Error('Provider stayed enabled after clearing its only credentials');
}

try {
    credentialStore.createProvider('secure-remote');
    throw new Error('Provider without credentials should not be created');
} catch (error) {
    if (!error.message.includes('SECURE_REMOTE_API_KEY') || !error.userMessage?.includes('Configure Secure Remote'))
        throw error;
}

const staleEnabledSettings = new MemorySettings({
    strv: {
        'enabled-providers': ['test-remote', 'secure-remote'],
    },
});
const staleEnabledStore = new ProviderConfigStore(credentialConfigs, {
    settings: staleEnabledSettings,
    apiKeyStore: new MemoryApiKeyStore(),
    envLookup: () => '',
});
const enabledProviderIds = staleEnabledStore
    .listProviders({ enabledOnly: true, usableOnly: false })
    .map((provider) => provider.id);
const availableProviderIds = staleEnabledStore
    .listProviders({ enabledOnly: true })
    .map((provider) => provider.id);

if (!enabledProviderIds.includes('secure-remote'))
    throw new Error('Enabled provider with missing credentials was hidden from enabled provider list');

if (availableProviderIds.includes('secure-remote'))
    throw new Error('Unavailable provider was included in available provider list');

const legacyCustomSettings = new MemorySettings({
    strings: {
        'custom-openai-compatible-base-url': 'https://legacy.example/v1',
    },
    strv: {
        'custom-openai-compatible-models': ['legacy-small', 'legacy-large'],
    },
});
const legacyCustomStore = new ProviderConfigStore(undefined, {
    settings: legacyCustomSettings,
    apiKeyStore: new MemoryApiKeyStore({
        'openai-compatible': 'sk-legacy',
    }),
    envLookup: () => '',
});
const legacyCustomProvider = legacyCustomStore.getProvider('openai-compatible');

if (legacyCustomProvider?.baseUrl !== 'https://legacy.example/v1'
    || legacyCustomProvider.models.length !== 2) {
    throw new Error('Legacy custom provider settings were not migrated into the custom provider list');
}

if (!legacyCustomStore.canEnableProvider('openai-compatible'))
    throw new Error('Migrated custom provider did not retain its legacy Secret Service credential');

if (!legacyCustomSettings.get_string('custom-openai-compatible-providers').includes('legacy.example'))
    throw new Error('Migrated custom provider list was not persisted');

if (legacyCustomSettings.get_string('custom-openai-compatible-base-url')
    || legacyCustomSettings.get_strv('custom-openai-compatible-models').length > 0) {
    throw new Error('Legacy custom provider settings were not cleared after migration');
}

const customSettings = new MemorySettings();
const customApiKeys = new MemoryApiKeyStore();
const customStore = new ProviderConfigStore(undefined, {
    settings: customSettings,
    apiKeyStore: customApiKeys,
    envLookup: () => '',
});
const discoveredProvider = await customStore.addCustomProvider({
    name: 'Discovered API',
    baseUrl: 'https://discovered.example/v1',
    apiKey: 'sk-discovered',
});
const manualProvider = await customStore.addCustomProvider({
    name: 'Manual API',
    baseUrl: 'https://manual.example/v1',
    models: 'custom-small, custom-large, custom-small',
    apiKey: 'sk-manual',
});

if (discoveredProvider.id === manualProvider.id)
    throw new Error('Custom providers did not receive distinct identifiers');

if (customStore.listProviders().filter((provider) => provider.customizable).length !== 2)
    throw new Error('Multiple custom providers were not added to the provider list');

if (customStore.canEnableProvider(discoveredProvider.id))
    throw new Error('Custom provider should require discovered or manual models before enabling');

await customStore.discoverModels(discoveredProvider.id, {
    discoverer: async (config) => {
        if (config.apiKey !== 'sk-discovered' || config.baseUrl !== 'https://discovered.example/v1')
            throw new Error('Custom provider discovery did not receive its own endpoint and API key');

        return [
            { id: 'discovered-small', name: 'Discovered Small' },
            {
                id: 'discovered-large',
                name: 'Discovered Large',
                contextWindowTokens: 131072,
                maxOutputTokens: 24576,
            },
        ];
    },
});
customStore.setCustomProviderConfig(discoveredProvider.id, {
    name: 'Discovered API',
    baseUrl: 'https://discovered.example/v1',
    models: 'discovered-small, discovered-large',
});

if (!customStore.canEnableProvider(discoveredProvider.id))
    throw new Error('Custom provider with discovered models should be enableable');

customStore.setProviderEnabled(discoveredProvider.id, true);
customStore.setDefaultModel(discoveredProvider.id, 'discovered-large');

if (customStore.getDefaultModel(discoveredProvider.id).id !== 'discovered-large')
    throw new Error('Discovered custom provider default model was not updated');

if (customStore.createProvider(discoveredProvider.id).name !== 'Discovered API')
    throw new Error('Custom provider client was not created');

customStore.setCustomProviderConfig(manualProvider.id, {
    name: 'Renamed Manual API',
    baseUrl: 'https://manual.example/v1',
    models: 'custom-small, custom-large, custom-small',
});
customStore.setCustomImageModels(manualProvider.id, 'custom-image, custom-image-fast, custom-image');
customStore.setDefaultModel(manualProvider.id, 'custom-large');
customStore.setDefaultImageModel(manualProvider.id, 'custom-image-fast');
customStore.setDefaultImageSelection(manualProvider.id, 'custom-image-fast');

if (customStore.getDefaultImageModel(manualProvider.id).id !== 'custom-image-fast')
    throw new Error('Custom provider default image model was not updated');

if (customSettings.get_string('default-image-provider') !== manualProvider.id
    || customSettings.get_string('default-image-model') !== 'custom-image-fast') {
    throw new Error('Standalone default image generation selection was not persisted');
}

const persistedCustomProviders = customSettings.get_string('custom-openai-compatible-providers');

if (!persistedCustomProviders.includes('Discovered API')
    || !persistedCustomProviders.includes('Renamed Manual API')) {
    throw new Error('Multiple custom provider definitions were not persisted');
}

if (!customSettings.get_string('provider-custom-image-models').includes('custom-image-fast'))
    throw new Error('Custom provider image models were not normalized and persisted');

if (!customSettings.get_string('provider-discovered-models').includes('discovered-large'))
    throw new Error('Discovered models were not persisted');

if (customStore.resolve(discoveredProvider.id, 'discovered-large').model.contextWindowTokens !== 131072)
    throw new Error('Discovered custom model context window was not preserved');

if (customStore.resolve(discoveredProvider.id, 'discovered-large').model.maxOutputTokens !== 24576)
    throw new Error('Discovered custom model output limit was not preserved');

const reloadedCustomStore = new ProviderConfigStore(undefined, {
    settings: customSettings,
    apiKeyStore: customApiKeys,
    envLookup: () => '',
});

if (reloadedCustomStore.listProviders().filter((provider) => provider.customizable).length !== 2)
    throw new Error('Multiple custom providers were not restored from settings');

if (reloadedCustomStore.resolve(discoveredProvider.id, 'discovered-large').model.contextWindowTokens !== 131072)
    throw new Error('Reloaded custom provider lost discovered model metadata');

if (reloadedCustomStore.resolve(discoveredProvider.id, 'discovered-large').model.maxOutputTokens !== 24576)
    throw new Error('Reloaded custom provider lost discovered output-limit metadata');

await reloadedCustomStore.removeCustomProvider(manualProvider.id);

if (reloadedCustomStore.getProvider(manualProvider.id))
    throw new Error('Removed custom provider remained in the provider list');

if (customApiKeys.lookup(manualProvider.id))
    throw new Error('Removed custom provider API key remained in Secret Service');

if (customSettings.get_string('custom-openai-compatible-providers').includes(manualProvider.id))
    throw new Error('Removed custom provider remained in persisted settings');

print('Cusco provider config smoke passed');
