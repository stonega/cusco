import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango?version=1.0';

import { ProviderConfigStore } from '../src/providers/config.js';
import { MemoryApiKeyStore } from '../src/secrets/apiKeyStore.js';
import { createProviderSettingsPage } from '../src/settings/providerSettings.js';
import { ModelPicker } from '../src/window.js';

function walkWidgets(widget, callback) {
    callback(widget);

    for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
        walkWidgets(child, callback);
}

function findComboRowByTitle(root, title) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Adw.ComboRow && widget.get_title() === title)
            found = widget;
    });

    return found;
}

function findPasswordEntryRowByTitle(root, title) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Adw.PasswordEntryRow && widget.get_title() === title)
            found = widget;
    });

    return found;
}

function findPreferencesGroupByTitle(root, title) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Adw.PreferencesGroup && widget.get_title() === title)
            found = widget;
    });

    return found;
}

function findActionRowByTitle(root, title) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Adw.ActionRow && widget.get_title() === title)
            found = widget;
    });

    return found;
}

function findExpanderRowByTitle(root, title) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Adw.ExpanderRow && widget.get_title() === title)
            found = widget;
    });

    return found;
}

function findToggleButtonByLabel(root, label) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Gtk.ToggleButton && widget.get_label() === label)
            found = widget;
    });

    return found;
}

function findButtonByLabel(root, label) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Gtk.Button && widget.get_label() === label)
            found = widget;
    });

    return found;
}

function findButtonByIconName(root, iconName) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found && widget instanceof Gtk.Button && widget.get_icon_name() === iconName)
            found = widget;
    });

    return found;
}

function findProviderInitialIcon(root) {
    let found = null;

    walkWidgets(root, (widget) => {
        if (!found
            && widget instanceof Gtk.DrawingArea
            && widget.has_css_class('provider-initial-icon')) {
            found = widget;
        }
    });

    return found;
}

if (Gtk.init_check()) {
    Adw.init();

    const composerModelPicker = new ModelPicker();
    const shortModelName = 'OpenAI: GPT-5.6 Luna Pro';
    const longModelName = 'KwaiPilot: KAT-Coder-Pro V1 Fast Thinking Preview';
    composerModelPicker.append('short', shortModelName);
    composerModelPicker.append('long', longModelName);
    composerModelPicker.set_active_id('short');
    const shortModelWidth = composerModelPicker.measure(Gtk.Orientation.HORIZONTAL, -1)[1];
    composerModelPicker.set_active_id('long');
    const longModelWidth = composerModelPicker.measure(Gtk.Orientation.HORIZONTAL, -1)[1];

    if (longModelWidth <= shortModelWidth)
        throw new Error('Composer model selector did not resize to follow the active model name');

    composerModelPicker.set_active_id('short');

    if (composerModelPicker.measure(Gtk.Orientation.HORIZONTAL, -1)[1] !== shortModelWidth)
        throw new Error('Composer model selector remained sized to the longest model option');

    let sawFullLongModelLabel = false;
    walkWidgets(composerModelPicker.get_popover(), (widget) => {
        if (widget instanceof Gtk.Label && widget.get_text() === longModelName) {
            sawFullLongModelLabel = widget.get_ellipsize() === Pango.EllipsizeMode.NONE;
        }
    });

    if (!sawFullLongModelLabel)
        throw new Error('Composer model dropdown did not retain the complete model name');

    const providerConfigs = new ProviderConfigStore(undefined, {
        settings: null,
        apiKeyStore: new MemoryApiKeyStore(),
        envLookup: () => '',
    });
    const firstCustomProvider = await providerConfigs.addCustomProvider({
        name: 'Local Models',
        baseUrl: 'http://127.0.0.1:1234/v1',
        models: ['local-small'],
        apiKey: 'local-key',
    });
    await providerConfigs.addCustomProvider({
        name: 'Hosted Models',
        baseUrl: 'https://models.example/v1',
        models: ['hosted-large'],
        apiKey: 'hosted-key',
    });
    const page = createProviderSettingsPage(providerConfigs, () => {});

    if (!page)
        throw new Error('Provider settings page was not created');

    if (!findPasswordEntryRowByTitle(page, 'API key (GEMINI_API_KEY)'))
        throw new Error('Gemini API key row did not show its environment variable');

    if (!findPasswordEntryRowByTitle(page, 'API key (XAI_API_KEY)'))
        throw new Error('Grok API key row did not show its environment variable');

    const builtInGroup = findPreferencesGroupByTitle(page, 'Built-in Providers');
    const customGroup = findPreferencesGroupByTitle(page, 'Custom APIs');

    if (!builtInGroup || !customGroup)
        throw new Error('Built-in and custom providers were not shown as separate lists');

    const openAiAuthRow = findExpanderRowByTitle(builtInGroup, 'OpenAI');
    if (!openAiAuthRow?._authMethodRow
        || openAiAuthRow._authMethodNames.get_n_items() !== 2
        || openAiAuthRow._authMethodNames.get_string(0) !== 'API key'
        || openAiAuthRow._authMethodNames.get_string(1) !== 'ChatGPT subscription') {
        throw new Error('OpenAI authentication methods were not rendered in Settings');
    }

    const anthropicAuthRow = findExpanderRowByTitle(builtInGroup, 'Anthropic');
    if (!anthropicAuthRow?._authRiskRow
        || anthropicAuthRow._authRiskRow.get_title() !== 'Claude Code OAuth risk'
        || !anthropicAuthRow._authRiskRow.get_subtitle().includes('extra usage')
        || anthropicAuthRow._authRiskRow.get_visible()) {
        throw new Error('Claude Code OAuth risk disclosure was not rendered in Settings');
    }

    anthropicAuthRow._authMethodRow.set_selected(1);
    if (!anthropicAuthRow._authRiskRow.get_visible())
        throw new Error('Claude Code OAuth risk disclosure was not shown when selected');

    if (!findActionRowByTitle(customGroup, 'Add Custom API'))
        throw new Error('Custom provider list did not include an add action');

    const localModelsRow = findExpanderRowByTitle(customGroup, 'Local Models');
    const hostedModelsRow = findExpanderRowByTitle(customGroup, 'Hosted Models');
    if (!localModelsRow || !hostedModelsRow) {
        throw new Error('Multiple custom providers were not shown in the custom provider list');
    }

    if (!findProviderInitialIcon(localModelsRow)
        || !findProviderInitialIcon(hostedModelsRow)
        || findProviderInitialIcon(findExpanderRowByTitle(builtInGroup, 'OpenAI'))) {
        throw new Error('Settings provider rows did not limit initial icons to custom providers');
    }

    if (findActionRowByTitle(builtInGroup, 'Model discovery'))
        throw new Error('Built-in providers should not show model discovery');

    if (!findActionRowByTitle(customGroup, 'Model discovery'))
        throw new Error('Custom APIs should retain model discovery');

    if (!findComboRowByTitle(page, 'Default model')?.get_list_factory())
        throw new Error('Settings model selector did not install the full-name list factory');

    const searchProviderRow = findComboRowByTitle(page, 'Fallback service');
    const duckDuckGoStatusRow = findActionRowByTitle(page, 'DuckDuckGo search');
    const exaSearchApiKeyRow = findPasswordEntryRowByTitle(page, 'Exa Search API key');
    const deepSeekSearchApiKeyRow = findPasswordEntryRowByTitle(page, 'DeepSeek Search API key');
    const deepSeekCredentialsRow = findActionRowByTitle(page, 'DeepSeek credentials');

    if (!searchProviderRow || !duckDuckGoStatusRow || !exaSearchApiKeyRow
        || !deepSeekSearchApiKeyRow || !deepSeekCredentialsRow)
        throw new Error('Web search fallback settings were not created');

    if (searchProviderRow.get_model().get_string(searchProviderRow.get_selected()) !== 'DuckDuckGo'
        || !duckDuckGoStatusRow.get_sensitive()
        || exaSearchApiKeyRow.get_sensitive()
        || deepSeekSearchApiKeyRow.get_sensitive()) {
        throw new Error('Built-in DuckDuckGo was not shown as the default search fallback');
    }

    searchProviderRow.set_selected(1);

    if (providerConfigs.getWebSearchProviderId() !== 'exa-search'
        || duckDuckGoStatusRow.get_sensitive()
        || !exaSearchApiKeyRow.get_sensitive()) {
        throw new Error('Web search fallback selector did not activate Exa Search settings');
    }

    await providerConfigs.setApiKey('deepseek', 'shared-deepseek-key');
    searchProviderRow.set_selected(2);

    if (providerConfigs.getWebSearchProviderId() !== 'deepseek-search'
        || searchProviderRow.get_model().get_string(2) !== 'DeepSeek Search'
        || duckDuckGoStatusRow.get_sensitive()
        || exaSearchApiKeyRow.get_sensitive()
        || !deepSeekSearchApiKeyRow.get_sensitive()
        || !deepSeekCredentialsRow.get_sensitive()
        || !deepSeekCredentialsRow.get_subtitle().includes('Shared with DeepSeek chat. Stored in Secret Service.')) {
        throw new Error('DeepSeek Search settings did not reflect the shared chat key and selected fallback');
    }

    await providerConfigs.clearApiKey('deepseek');
    searchProviderRow.set_selected(1);
    searchProviderRow.set_selected(2);
    if (!deepSeekCredentialsRow.get_subtitle().includes('DEEPSEEK_API_KEY')
        || deepSeekCredentialsRow.get_subtitle().includes('Stored in Secret Service.')) {
        throw new Error('DeepSeek Search settings retained stale credentials after clearing the chat key');
    }

    searchProviderRow.set_selected(0);

    const kimiRow = findExpanderRowByTitle(builtInGroup, 'Kimi');
    const kimiEndpointRow = findActionRowByTitle(kimiRow, 'Endpoint');
    const kimiGlobalButton = findToggleButtonByLabel(kimiEndpointRow, 'Global');
    const kimiCnButton = findToggleButtonByLabel(kimiEndpointRow, 'CN');
    const kimiResetButton = findButtonByLabel(kimiEndpointRow, 'Reset');
    const kimiEditButton = findButtonByIconName(kimiEndpointRow, 'document-edit-symbolic');

    if (!kimiEndpointRow || !kimiGlobalButton || !kimiCnButton)
        throw new Error('Kimi endpoint row did not include both official endpoints');

    if (!kimiGlobalButton.get_active() || kimiCnButton.get_active())
        throw new Error('Kimi global endpoint button should initially be active');

    if (!kimiEditButton)
        throw new Error('Built-in endpoint row did not include the custom endpoint edit action');

    if (!kimiResetButton || kimiResetButton.get_visible())
        throw new Error('Endpoint reset action should remain hidden for official endpoints');

    kimiCnButton.emit('clicked');

    if (providerConfigs.getProvider('kimi').baseUrl !== 'https://api.moonshot.cn/v1'
        || kimiEndpointRow.get_subtitle() !== 'https://api.moonshot.cn/v1'
        || !kimiCnButton.get_active()) {
        throw new Error('Kimi CN endpoint button did not activate the China endpoint');
    }

    kimiGlobalButton.emit('clicked');

    if (providerConfigs.getProvider('kimi').baseUrl !== 'https://api.moonshot.ai/v1'
        || kimiEndpointRow.get_subtitle() !== 'https://api.moonshot.ai/v1'
        || !kimiGlobalButton.get_active()) {
        throw new Error('Kimi CN endpoint button did not restore the global endpoint');
    }

    const customEndpointConfigs = new ProviderConfigStore(undefined, {
        settings: null,
        apiKeyStore: new MemoryApiKeyStore(),
        envLookup: () => '',
    });
    customEndpointConfigs.setProviderCustomEndpoint('openai', 'https://gateway.example/v1');
    const customEndpointPage = createProviderSettingsPage(customEndpointConfigs, () => {});
    const customEndpointBuiltInGroup = findPreferencesGroupByTitle(customEndpointPage, 'Built-in Providers');
    const openAiRow = findExpanderRowByTitle(customEndpointBuiltInGroup, 'OpenAI');
    const openAiEndpointRow = findActionRowByTitle(openAiRow, 'Endpoint');
    const openAiResetButton = findButtonByLabel(openAiEndpointRow, 'Reset');

    if (openAiEndpointRow.get_subtitle() !== 'Custom endpoint: https://gateway.example/v1'
        || !openAiResetButton?.get_visible()) {
        throw new Error('Custom built-in endpoint did not show its state and reset action');
    }

    openAiResetButton.emit('clicked');

    if (customEndpointConfigs.getProvider('openai').baseUrl !== 'https://api.openai.com/v1'
        || customEndpointConfigs.getProvider('openai').usesCustomEndpoint
        || openAiResetButton.get_visible()) {
        throw new Error('Endpoint reset action did not restore the built-in default');
    }

    const imageProviderRow = findComboRowByTitle(page, 'Provider');
    const imageModelRow = findComboRowByTitle(page, 'Model');

    if (!imageProviderRow || !imageModelRow)
        throw new Error('Image generation provider rows were not created');

    const imageProviders = providerConfigs.listImageProviders();
    const customImageProviderIndex = imageProviders
        .findIndex((provider) => provider.id === firstCustomProvider.id);
    const geminiImageProviderIndex = imageProviders
        .findIndex((provider) => provider.id === 'gemini');

    if (customImageProviderIndex < 0)
        throw new Error('Custom image provider was not available in settings');

    if (geminiImageProviderIndex < 0)
        throw new Error('Gemini image provider was not available in settings');

    imageProviderRow.set_selected(customImageProviderIndex);

    if (imageModelRow.get_selected() !== Gtk.INVALID_LIST_POSITION)
        throw new Error('Empty image model row should have no selected item');

    const geminiImageModels = providerConfigs.getProvider('gemini').imageModels;
    const geminiImageModelIndex = geminiImageModels.findIndex((model) => model.id === 'gemini-nano-banana-3');

    if (geminiImageModelIndex < 0)
        throw new Error('Nano Banana 3 was not available in settings');

    imageProviderRow.set_selected(geminiImageProviderIndex);
    imageModelRow.set_selected(geminiImageModelIndex);

    const imageSelection = providerConfigs.getImageGenerationSelection();

    if (imageModelRow.get_selected_item()?.get_string() !== 'Nano Banana 3'
        || imageSelection.provider.id !== 'gemini' || imageSelection.model.id !== 'gemini-nano-banana-3')
        throw new Error('Image generation model selection was not updated');

    print('Cusco provider settings smoke passed');
} else {
    print('Cusco provider settings smoke skipped: no display');
}
