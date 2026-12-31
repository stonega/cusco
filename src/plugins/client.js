import { importPackageModule } from '../packageLoader.js';

const implementation = await importPackageModule('plugins/client.js');

export const {
    configureAutomaticPluginServers,
    CuscoPluginClient,
    CuscoPluginStore,
    DEFAULT_CUSCO_REPOSITORY_ROOT,
    DEFAULT_CUSCO_USER_ROOT,
    isPluginRemoved,
    isPluginVisible,
    loadPluginManifest,
    normalizePluginEntry,
    parsePluginMarketplaceJson,
    pluginConnectorNeedsAuthentication,
    pluginPathIdentity,
    PLUGIN_MANIFEST_PATH,
    validatePluginSelector,
} = implementation;
