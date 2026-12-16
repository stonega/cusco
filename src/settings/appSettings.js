import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import {
    DEFAULT_THINKING_LEVEL,
    getThinkingLevelLabel,
    normalizeThinkingLevel,
    THINKING_LEVELS,
} from '../providers/thinking.js';
import {
    DEFAULT_CODE_THEME_ID,
    getCodeThemeOptions,
    normalizeCodeTheme,
} from '../chat/codeThemes.js';
import {
    DEFAULT_STREAM_ANIMATION_STYLE,
    normalizeStreamAnimationStyle,
} from '../chat/streamingText.js';

const SETTINGS_SCHEMA_ID = 'io.github.stonega.Cusco';
const PERSISTENT_SETTINGS_KEYS = [
    'send-with-enter',
    'auto-mode-enabled',
    'response-timeout-seconds',
    'provider-fallback-enabled',
    'hooks-enabled',
    'thinking-level',
    'code-theme',
    'stream-animation-style',
    'empty-chat-image-path',
    'high-contrast-enabled',
    'reduced-motion-enabled',
    'computer-use-enabled',
    'computer-use-capture-enabled',
    'computer-use-input-enabled',
    'computer-use-workspace-switching-enabled',
    'computer-use-action-timeout-seconds',
];

const DEFAULT_SEND_WITH_ENTER = true;
const DEFAULT_AUTO_MODE_ENABLED = true;
const DEFAULT_RESPONSE_TIMEOUT_SECONDS = 300;
const DEFAULT_PROVIDER_FALLBACK_ENABLED = false;
const DEFAULT_HOOKS_ENABLED = true;
const DEFAULT_HIGH_CONTRAST_ENABLED = false;
const DEFAULT_REDUCED_MOTION_ENABLED = false;
const DEFAULT_COMPUTER_USE_ENABLED = false;
const DEFAULT_COMPUTER_USE_CAPTURE_ENABLED = true;
const DEFAULT_COMPUTER_USE_INPUT_ENABLED = false;
const DEFAULT_COMPUTER_USE_WORKSPACE_SWITCHING_ENABLED = true;
const DEFAULT_COMPUTER_USE_ACTION_TIMEOUT_SECONDS = 30;
const MIN_RESPONSE_TIMEOUT_SECONDS = 5;
const MAX_RESPONSE_TIMEOUT_SECONDS = 300;
const MIN_COMPUTER_USE_ACTION_TIMEOUT_SECONDS = 5;
const MAX_COMPUTER_USE_ACTION_TIMEOUT_SECONDS = 120;
const FALLBACK_SETTINGS_VERSION = 1;
const FALLBACK_BOOLEAN_DEFAULTS = {
    'send-with-enter': DEFAULT_SEND_WITH_ENTER,
    'auto-mode-enabled': DEFAULT_AUTO_MODE_ENABLED,
    'provider-fallback-enabled': DEFAULT_PROVIDER_FALLBACK_ENABLED,
    'hooks-enabled': DEFAULT_HOOKS_ENABLED,
    'high-contrast-enabled': DEFAULT_HIGH_CONTRAST_ENABLED,
    'reduced-motion-enabled': DEFAULT_REDUCED_MOTION_ENABLED,
    'computer-use-enabled': DEFAULT_COMPUTER_USE_ENABLED,
    'computer-use-capture-enabled': DEFAULT_COMPUTER_USE_CAPTURE_ENABLED,
    'computer-use-input-enabled': DEFAULT_COMPUTER_USE_INPUT_ENABLED,
    'computer-use-workspace-switching-enabled': DEFAULT_COMPUTER_USE_WORKSPACE_SWITCHING_ENABLED,
};
const FALLBACK_UINT_DEFAULTS = {
    'response-timeout-seconds': DEFAULT_RESPONSE_TIMEOUT_SECONDS,
    'computer-use-action-timeout-seconds': DEFAULT_COMPUTER_USE_ACTION_TIMEOUT_SECONDS,
};
const FALLBACK_STRING_DEFAULTS = {
    'thinking-level': DEFAULT_THINKING_LEVEL,
    'code-theme': DEFAULT_CODE_THEME_ID,
    'stream-animation-style': DEFAULT_STREAM_ANIMATION_STYLE,
    'empty-chat-image-path': '',
};
const STREAM_ANIMATION_OPTIONS = [
    { id: 'blurIn', label: 'Blur in' },
    { id: 'fadeIn', label: 'Fade in' },
    { id: 'slideUp', label: 'Slide up' },
    { id: 'none', label: 'Off' },
];

function defaultFallbackSettingsPath() {
    return GLib.build_filenamev([
        GLib.get_user_config_dir(),
        SETTINGS_SCHEMA_ID,
        'app-settings.json',
    ]);
}

function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
}

function isRecord(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
}

function normalizeFallbackBooleans(value) {
    const booleans = {};

    if (!isRecord(value))
        return booleans;

    for (const key of Object.keys(FALLBACK_BOOLEAN_DEFAULTS)) {
        if (typeof value[key] === 'boolean')
            booleans[key] = value[key];
    }

    return booleans;
}

function normalizeFallbackUints(value) {
    const uints = {};

    if (!isRecord(value))
        return uints;

    for (const key of Object.keys(FALLBACK_UINT_DEFAULTS)) {
        if (Number.isFinite(value[key]))
            uints[key] = Math.max(0, Math.round(value[key]));
    }

    return uints;
}

function normalizeFallbackStrings(value) {
    const strings = {};

    if (!isRecord(value))
        return strings;

    for (const key of Object.keys(FALLBACK_STRING_DEFAULTS)) {
        if (typeof value[key] === 'string')
            strings[key] = value[key];
    }

    return strings;
}

function writeFileAtomically(path, contents) {
    const directory = GLib.path_get_dirname(path);
    const basename = GLib.path_get_basename(path);
    const tempPath = GLib.build_filenamev([
        directory,
        `.${basename}.${GLib.uuid_string_random()}.tmp`,
    ]);

    GLib.mkdir_with_parents(directory, 0o700);
    GLib.file_set_contents(tempPath, contents);

    try {
        Gio.File.new_for_path(tempPath).move(
            Gio.File.new_for_path(path),
            Gio.FileCopyFlags.OVERWRITE,
            null,
            null,
        );
    } finally {
        if (GLib.file_test(tempPath, GLib.FileTest.EXISTS))
            GLib.unlink(tempPath);
    }
}

function flushSettings() {
    try {
        Gio.Settings.sync();
    } catch (_error) {
        // Non-GSettings test doubles and file-backed fallbacks persist synchronously.
    }
}

class JsonAppSettingsStore {
    constructor(path = defaultFallbackSettingsPath()) {
        this.path = path;
        const data = this._load();

        this._booleans = data.booleans;
        this._uints = data.uints;
        this._strings = data.strings;
    }

    has_key(key) {
        return hasOwn(this._booleans, key)
            || hasOwn(this._uints, key)
            || hasOwn(this._strings, key);
    }

    get_boolean(key) {
        return this._booleans[key] ?? FALLBACK_BOOLEAN_DEFAULTS[key] ?? false;
    }

    set_boolean(key, value) {
        if (!hasOwn(FALLBACK_BOOLEAN_DEFAULTS, key))
            return false;

        this._booleans[key] = Boolean(value);
        this._persist();
        return true;
    }

    get_uint(key) {
        return this._uints[key] ?? FALLBACK_UINT_DEFAULTS[key] ?? 0;
    }

    set_uint(key, value) {
        if (!hasOwn(FALLBACK_UINT_DEFAULTS, key))
            return false;

        this._uints[key] = Math.max(0, Math.round(value));
        this._persist();
        return true;
    }

    get_string(key) {
        return this._strings[key] ?? FALLBACK_STRING_DEFAULTS[key] ?? '';
    }

    set_string(key, value) {
        if (!hasOwn(FALLBACK_STRING_DEFAULTS, key))
            return false;

        this._strings[key] = String(value ?? '');
        this._persist();
        return true;
    }

    _load() {
        if (!GLib.file_test(this.path, GLib.FileTest.EXISTS)) {
            return {
                booleans: {},
                uints: {},
                strings: {},
            };
        }

        try {
            const [, contents] = GLib.file_get_contents(this.path);
            const parsed = JSON.parse(new TextDecoder().decode(contents));

            return {
                booleans: normalizeFallbackBooleans(parsed?.booleans),
                uints: normalizeFallbackUints(parsed?.uints),
                strings: normalizeFallbackStrings(parsed?.strings),
            };
        } catch (error) {
            logError(error, 'Failed to load app settings fallback');
            return {
                booleans: {},
                uints: {},
                strings: {},
            };
        }
    }

    _persist() {
        const payload = JSON.stringify({
            version: FALLBACK_SETTINGS_VERSION,
            booleans: this._booleans,
            uints: this._uints,
            strings: this._strings,
        }, null, 2);

        writeFileAtomically(this.path, `${payload}\n`);
    }
}

function createDefaultSettingsContext(fallbackPath = null) {
    const settingsSource = Gio.SettingsSchemaSource.get_default();
    const schema = settingsSource?.lookup(SETTINGS_SCHEMA_ID, true);

    if (!schema)
        return {
            settings: null,
            keys: new Set(),
            fallbackSettings: new JsonAppSettingsStore(fallbackPath ?? defaultFallbackSettingsPath()),
        };

    const keys = new Set(PERSISTENT_SETTINGS_KEYS.filter((key) => schema.has_key(key)));
    const resolvedFallbackPath = fallbackPath ?? defaultFallbackSettingsPath();

    return {
        settings: new Gio.Settings({ schema_id: SETTINGS_SCHEMA_ID }),
        keys,
        fallbackSettings: keys.size === PERSISTENT_SETTINGS_KEYS.length
            && !fallbackPath
            && !GLib.file_test(resolvedFallbackPath, GLib.FileTest.EXISTS)
            ? null
            : new JsonAppSettingsStore(resolvedFallbackPath),
    };
}

function clampTimeoutSeconds(value) {
    const seconds = Number.isFinite(value) ? Math.round(value) : DEFAULT_RESPONSE_TIMEOUT_SECONDS;
    return Math.min(MAX_RESPONSE_TIMEOUT_SECONDS, Math.max(MIN_RESPONSE_TIMEOUT_SECONDS, seconds));
}

function clampComputerUseActionTimeoutSeconds(value) {
    const seconds = Number.isFinite(value)
        ? Math.round(value)
        : DEFAULT_COMPUTER_USE_ACTION_TIMEOUT_SECONDS;
    return Math.min(
        MAX_COMPUTER_USE_ACTION_TIMEOUT_SECONDS,
        Math.max(MIN_COMPUTER_USE_ACTION_TIMEOUT_SECONDS, seconds),
    );
}

export class AppSettingsStore {
    constructor(options = {}) {
        const settingsContext = options.settings === undefined
            ? createDefaultSettingsContext(options.settingsPath)
            : {
                settings: options.settings,
                keys: options.settingsKeys ? new Set(options.settingsKeys) : null,
                fallbackSettings: options.settingsPath ? new JsonAppSettingsStore(options.settingsPath) : null,
            };

        this._settings = settingsContext.settings;
        this._settingsKeys = settingsContext.keys;
        this._fallbackSettings = settingsContext.fallbackSettings;
        this._sendWithEnter = DEFAULT_SEND_WITH_ENTER;
        this._autoModeEnabled = DEFAULT_AUTO_MODE_ENABLED;
        this._responseTimeoutSeconds = DEFAULT_RESPONSE_TIMEOUT_SECONDS;
        this._providerFallbackEnabled = DEFAULT_PROVIDER_FALLBACK_ENABLED;
        this._hooksEnabled = DEFAULT_HOOKS_ENABLED;
        this._thinkingLevel = DEFAULT_THINKING_LEVEL;
        this._codeTheme = DEFAULT_CODE_THEME_ID;
        this._streamAnimationStyle = DEFAULT_STREAM_ANIMATION_STYLE;
        this._emptyChatImagePath = '';
        this._highContrastEnabled = DEFAULT_HIGH_CONTRAST_ENABLED;
        this._reducedMotionEnabled = DEFAULT_REDUCED_MOTION_ENABLED;
        this._computerUseEnabled = DEFAULT_COMPUTER_USE_ENABLED;
        this._computerUseCaptureEnabled = DEFAULT_COMPUTER_USE_CAPTURE_ENABLED;
        this._computerUseInputEnabled = DEFAULT_COMPUTER_USE_INPUT_ENABLED;
        this._computerUseWorkspaceSwitchingEnabled = DEFAULT_COMPUTER_USE_WORKSPACE_SWITCHING_ENABLED;
        this._computerUseActionTimeoutSeconds = DEFAULT_COMPUTER_USE_ACTION_TIMEOUT_SECONDS;
        this._loadPersistentState();
    }

    get sendWithEnter() {
        return this._sendWithEnter;
    }

    get autoModeEnabled() {
        return this._autoModeEnabled;
    }

    setSendWithEnter(value) {
        this._sendWithEnter = Boolean(value);
        this._setBoolean('send-with-enter', this._sendWithEnter);
        return this._sendWithEnter;
    }

    setAutoModeEnabled(value) {
        this._autoModeEnabled = Boolean(value);
        this._setBoolean('auto-mode-enabled', this._autoModeEnabled);
        return this._autoModeEnabled;
    }

    get responseTimeoutSeconds() {
        return this._responseTimeoutSeconds;
    }

    setResponseTimeoutSeconds(value) {
        this._responseTimeoutSeconds = clampTimeoutSeconds(value);
        this._setUint('response-timeout-seconds', this._responseTimeoutSeconds);
        return this._responseTimeoutSeconds;
    }

    get providerFallbackEnabled() {
        return this._providerFallbackEnabled;
    }

    setProviderFallbackEnabled(value) {
        this._providerFallbackEnabled = Boolean(value);
        this._setBoolean('provider-fallback-enabled', this._providerFallbackEnabled);
        return this._providerFallbackEnabled;
    }

    get hooksEnabled() {
        return this._hooksEnabled;
    }

    setHooksEnabled(value) {
        this._hooksEnabled = Boolean(value);
        this._setBoolean('hooks-enabled', this._hooksEnabled);
        return this._hooksEnabled;
    }

    get thinkingLevel() {
        return this._thinkingLevel;
    }

    setThinkingLevel(value) {
        this._thinkingLevel = normalizeThinkingLevel(value);
        this._setString('thinking-level', this._thinkingLevel);
        return this._thinkingLevel;
    }

    get codeTheme() {
        return this._codeTheme;
    }

    setCodeTheme(value) {
        this._codeTheme = normalizeCodeTheme(value);
        this._setString('code-theme', this._codeTheme);
        return this._codeTheme;
    }

    get streamAnimationStyle() {
        return this._streamAnimationStyle;
    }

    setStreamAnimationStyle(value) {
        this._streamAnimationStyle = normalizeStreamAnimationStyle(value);
        this._setString('stream-animation-style', this._streamAnimationStyle);
        return this._streamAnimationStyle;
    }

    get emptyChatImagePath() {
        return this._emptyChatImagePath;
    }

    setEmptyChatImagePath(value) {
        this._emptyChatImagePath = String(value ?? '');
        this._setString('empty-chat-image-path', this._emptyChatImagePath);
        return this._emptyChatImagePath;
    }

    get highContrastEnabled() {
        return this._highContrastEnabled;
    }

    setHighContrastEnabled(value) {
        this._highContrastEnabled = Boolean(value);
        this._setBoolean('high-contrast-enabled', this._highContrastEnabled);
        return this._highContrastEnabled;
    }

    get reducedMotionEnabled() {
        return this._reducedMotionEnabled;
    }

    setReducedMotionEnabled(value) {
        this._reducedMotionEnabled = Boolean(value);
        this._setBoolean('reduced-motion-enabled', this._reducedMotionEnabled);
        return this._reducedMotionEnabled;
    }

    get computerUseEnabled() {
        return this._computerUseEnabled;
    }

    setComputerUseEnabled(value) {
        this._computerUseEnabled = Boolean(value);
        this._setBoolean('computer-use-enabled', this._computerUseEnabled);
        return this._computerUseEnabled;
    }

    get computerUseCaptureEnabled() {
        return this._computerUseCaptureEnabled;
    }

    setComputerUseCaptureEnabled(value) {
        this._computerUseCaptureEnabled = Boolean(value);
        this._setBoolean('computer-use-capture-enabled', this._computerUseCaptureEnabled);
        return this._computerUseCaptureEnabled;
    }

    get computerUseInputEnabled() {
        return this._computerUseInputEnabled;
    }

    setComputerUseInputEnabled(value) {
        this._computerUseInputEnabled = Boolean(value);
        this._setBoolean('computer-use-input-enabled', this._computerUseInputEnabled);
        return this._computerUseInputEnabled;
    }

    get computerUseWorkspaceSwitchingEnabled() {
        return this._computerUseWorkspaceSwitchingEnabled;
    }

    setComputerUseWorkspaceSwitchingEnabled(value) {
        this._computerUseWorkspaceSwitchingEnabled = Boolean(value);
        this._setBoolean(
            'computer-use-workspace-switching-enabled',
            this._computerUseWorkspaceSwitchingEnabled,
        );
        return this._computerUseWorkspaceSwitchingEnabled;
    }

    get computerUseActionTimeoutSeconds() {
        return this._computerUseActionTimeoutSeconds;
    }

    setComputerUseActionTimeoutSeconds(value) {
        this._computerUseActionTimeoutSeconds = clampComputerUseActionTimeoutSeconds(value);
        this._setUint('computer-use-action-timeout-seconds', this._computerUseActionTimeoutSeconds);
        return this._computerUseActionTimeoutSeconds;
    }

    _hasSettingsKey(key) {
        return Boolean(this._settings) && (!this._settingsKeys || this._settingsKeys.has(key));
    }

    _getBoolean(key, fallback) {
        if (this._hasSettingsKey(key))
            return this._settings.get_boolean(key);

        return this._fallbackSettings?.has_key(key)
            ? this._fallbackSettings.get_boolean(key)
            : fallback;
    }

    _setBoolean(key, value) {
        let changed = false;

        if (this._hasSettingsKey(key)) {
            this._settings.set_boolean(key, value);
            changed = true;
        } else if (this._fallbackSettings) {
            changed = this._fallbackSettings.set_boolean(key, value);
        }

        if (changed)
            flushSettings();
    }

    _getUint(key, fallback) {
        if (this._hasSettingsKey(key))
            return this._settings.get_uint(key);

        return this._fallbackSettings?.has_key(key)
            ? this._fallbackSettings.get_uint(key)
            : fallback;
    }

    _setUint(key, value) {
        let changed = false;

        if (this._hasSettingsKey(key)) {
            this._settings.set_uint(key, value);
            changed = true;
        } else if (this._fallbackSettings) {
            changed = this._fallbackSettings.set_uint(key, value);
        }

        if (changed)
            flushSettings();
    }

    _getString(key, fallback) {
        if (this._hasSettingsKey(key) && typeof this._settings.get_string === 'function')
            return this._settings.get_string(key);

        return this._fallbackSettings?.has_key(key)
            ? this._fallbackSettings.get_string(key)
            : fallback;
    }

    _setString(key, value) {
        let changed = false;

        if (this._hasSettingsKey(key) && typeof this._settings.set_string === 'function') {
            this._settings.set_string(key, value);
            changed = true;
        } else if (this._fallbackSettings) {
            changed = this._fallbackSettings.set_string(key, value);
        }

        if (changed)
            flushSettings();
    }

    _loadPersistentState() {
        if (!this._settings && !this._fallbackSettings)
            return;

        this._sendWithEnter = this._getBoolean('send-with-enter', this._sendWithEnter);
        this._autoModeEnabled = this._getBoolean('auto-mode-enabled', this._autoModeEnabled);
        this._responseTimeoutSeconds = clampTimeoutSeconds(
            this._getUint('response-timeout-seconds', this._responseTimeoutSeconds),
        );
        this._providerFallbackEnabled = this._getBoolean('provider-fallback-enabled', this._providerFallbackEnabled);
        this._hooksEnabled = this._getBoolean('hooks-enabled', this._hooksEnabled);
        this._thinkingLevel = normalizeThinkingLevel(this._getString('thinking-level', this._thinkingLevel));
        this._codeTheme = normalizeCodeTheme(this._getString('code-theme', this._codeTheme));
        this._streamAnimationStyle = normalizeStreamAnimationStyle(
            this._getString('stream-animation-style', this._streamAnimationStyle),
        );
        this._emptyChatImagePath = this._getString('empty-chat-image-path', this._emptyChatImagePath);
        this._highContrastEnabled = this._getBoolean('high-contrast-enabled', this._highContrastEnabled);
        this._reducedMotionEnabled = this._getBoolean('reduced-motion-enabled', this._reducedMotionEnabled);
        this._computerUseEnabled = this._getBoolean('computer-use-enabled', this._computerUseEnabled);
        this._computerUseCaptureEnabled = this._getBoolean(
            'computer-use-capture-enabled',
            this._computerUseCaptureEnabled,
        );
        this._computerUseInputEnabled = this._getBoolean(
            'computer-use-input-enabled',
            this._computerUseInputEnabled,
        );
        this._computerUseWorkspaceSwitchingEnabled = this._getBoolean(
            'computer-use-workspace-switching-enabled',
            this._computerUseWorkspaceSwitchingEnabled,
        );
        this._computerUseActionTimeoutSeconds = clampComputerUseActionTimeoutSeconds(
            this._getUint('computer-use-action-timeout-seconds', this._computerUseActionTimeoutSeconds),
        );
    }
}

function createThinkingLevelList() {
    const list = new Gtk.StringList();

    for (const level of THINKING_LEVELS)
        list.append(getThinkingLevelLabel(level));

    return list;
}

function createCodeThemeList(options) {
    const list = new Gtk.StringList();

    for (const option of options)
        list.append(option.label);

    return list;
}

function createStreamAnimationList() {
    const list = new Gtk.StringList();

    for (const option of STREAM_ANIMATION_OPTIONS)
        list.append(option.label);

    return list;
}

function emptyChatImageSubtitle(path) {
    if (!path)
        return 'Cusco default artwork';

    const filename = GLib.path_get_basename(path);
    return GLib.file_test(path, GLib.FileTest.IS_REGULAR)
        ? filename
        : `${filename} (missing)`;
}

function createImageFileDialog() {
    const imageFilter = new Gtk.FileFilter();
    imageFilter.set_name('Images');
    imageFilter.add_mime_type('image/*');

    for (const extension of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff'])
        imageFilter.add_pattern(`*.${extension}`);

    const filters = new Gio.ListStore({ item_type: Gtk.FileFilter });
    filters.append(imageFilter);
    const dialog = new Gtk.FileDialog({
        title: 'Choose Empty Chat Image',
    });
    dialog.set_filters(filters);
    dialog.set_default_filter(imageFilter);
    return dialog;
}

export function createApplicationSettingsPage(appSettings, onChanged, options = {}) {
    const page = new Adw.PreferencesPage({
        title: 'Chat',
        icon_name: 'preferences-system-symbolic',
    });

    const chatsGroup = new Adw.PreferencesGroup({
        title: 'Chats',
    });
    const emptyChatImageRow = new Adw.ActionRow({
        title: 'Empty Chat Image',
    });
    const resetEmptyChatImageButton = new Gtk.Button({
        icon_name: 'edit-clear-symbolic',
        tooltip_text: 'Use default artwork',
        valign: Gtk.Align.CENTER,
    });
    const chooseEmptyChatImageButton = new Gtk.Button({
        label: 'Choose Image…',
        valign: Gtk.Align.CENTER,
    });
    const syncEmptyChatImageRow = () => {
        const path = appSettings.emptyChatImagePath;
        emptyChatImageRow.set_subtitle(emptyChatImageSubtitle(path));
        emptyChatImageRow.set_tooltip_text(path || null);
        resetEmptyChatImageButton.set_visible(Boolean(path));
    };
    resetEmptyChatImageButton.add_css_class('flat');
    resetEmptyChatImageButton.connect('clicked', () => {
        appSettings.setEmptyChatImagePath('');
        syncEmptyChatImageRow();
        onChanged?.({ emptyChatImageChanged: true });
    });
    chooseEmptyChatImageButton.connect('clicked', () => {
        const dialog = createImageFileDialog();
        dialog.open(page.get_root(), null, (_dialog, result) => {
            try {
                const file = dialog.open_finish(result);
                const path = file?.get_path();

                if (!path)
                    throw new Error('Only local image files are supported.');

                Gdk.Texture.new_from_file(file);
                appSettings.setEmptyChatImagePath(path);
                syncEmptyChatImageRow();
                onChanged?.({ emptyChatImageChanged: true });
            } catch (error) {
                if (error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;

                logError(error, 'Failed to choose empty chat image');
                onChanged?.({
                    errorMessage: 'The selected empty chat image could not be used.',
                });
            }
        });
    });
    emptyChatImageRow.add_suffix(resetEmptyChatImageButton);
    emptyChatImageRow.add_suffix(chooseEmptyChatImageButton);
    syncEmptyChatImageRow();
    chatsGroup.add(emptyChatImageRow);

    const archivedChatCount = Math.max(0, Number(options.archivedChatCount) || 0);
    const archivedChatsRow = new Adw.ActionRow({
        title: 'Archived Chats',
        activatable: true,
    });
    const syncArchivedChatCount = (count) => {
        const normalizedCount = Math.max(0, Number(count) || 0);
        archivedChatsRow.set_subtitle(normalizedCount === 1
            ? '1 archived chat'
            : `${normalizedCount} archived chats`);
    };
    syncArchivedChatCount(archivedChatCount);
    archivedChatsRow.add_suffix(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
    archivedChatsRow.connect('activated', () => {
        options.onOpenArchivedChats?.(page.get_root() ?? page, syncArchivedChatCount);
    });
    chatsGroup.add(archivedChatsRow);

    const composerGroup = new Adw.PreferencesGroup({
        title: 'Composer',
    });

    const sendWithEnterRow = new Adw.SwitchRow({
        title: 'Send with Enter',
        subtitle: 'When off, use Ctrl+Enter to send.',
        active: appSettings.sendWithEnter,
    });
    sendWithEnterRow.connect('notify::active', () => {
        appSettings.setSendWithEnter(sendWithEnterRow.get_active());
        onChanged?.();
    });
    composerGroup.add(sendWithEnterRow);

    const toolPermissionsGroup = new Adw.PreferencesGroup({
        title: 'Tool Permissions',
    });
    const autoModeRow = new Adw.SwitchRow({
        title: 'Auto Mode',
        subtitle: 'Run tool actions without asking for confirmation.',
        active: appSettings.autoModeEnabled,
    });
    autoModeRow.connect('notify::active', () => {
        appSettings.setAutoModeEnabled(autoModeRow.get_active());
        onChanged?.();
    });
    toolPermissionsGroup.add(autoModeRow);

    const providerGroup = new Adw.PreferencesGroup({
        title: 'Providers',
    });
    const timeoutAdjustment = new Gtk.Adjustment({
        lower: MIN_RESPONSE_TIMEOUT_SECONDS,
        upper: MAX_RESPONSE_TIMEOUT_SECONDS,
        step_increment: 5,
        page_increment: 30,
        value: appSettings.responseTimeoutSeconds,
    });
    const timeoutRow = new Adw.SpinRow({
        title: 'Response timeout',
        subtitle: 'Seconds before a provider request is cancelled.',
        adjustment: timeoutAdjustment,
        digits: 0,
    });
    timeoutRow.connect('notify::value', () => {
        appSettings.setResponseTimeoutSeconds(timeoutRow.get_value());
        onChanged?.();
    });
    providerGroup.add(timeoutRow);

    const fallbackRow = new Adw.SwitchRow({
        title: 'Provider fallback',
        subtitle: 'Try another enabled provider when the selected provider fails.',
        active: appSettings.providerFallbackEnabled,
    });
    fallbackRow.connect('notify::active', () => {
        appSettings.setProviderFallbackEnabled(fallbackRow.get_active());
        onChanged?.();
    });
    providerGroup.add(fallbackRow);

    const thinkingLevelRow = new Adw.ComboRow({
        title: 'Default thinking level',
        subtitle: 'Used for new chats when the selected model supports reasoning.',
        model: createThinkingLevelList(),
        selected: THINKING_LEVELS.indexOf(appSettings.thinkingLevel),
    });
    thinkingLevelRow.connect('notify::selected', () => {
        const level = THINKING_LEVELS[thinkingLevelRow.get_selected()];

        if (!level)
            return;

        appSettings.setThinkingLevel(level);
        onChanged?.();
    });
    providerGroup.add(thinkingLevelRow);

    const appearanceGroup = new Adw.PreferencesGroup({
        title: 'Appearance',
    });
    const selectedStreamAnimationIndex = Math.max(
        0,
        STREAM_ANIMATION_OPTIONS.findIndex((option) => option.id === appSettings.streamAnimationStyle),
    );
    const streamAnimationRow = new Adw.ComboRow({
        title: 'Streaming text animation',
        subtitle: 'Smooth how new assistant words appear while a response is streaming.',
        model: createStreamAnimationList(),
        selected: selectedStreamAnimationIndex,
    });
    streamAnimationRow.connect('notify::selected', () => {
        const option = STREAM_ANIMATION_OPTIONS[streamAnimationRow.get_selected()];

        if (!option)
            return;

        appSettings.setStreamAnimationStyle(option.id);
        onChanged?.({ streamAnimationChanged: true });
    });
    appearanceGroup.add(streamAnimationRow);

    const codeThemeOptions = getCodeThemeOptions();
    const selectedCodeTheme = normalizeCodeTheme(appSettings.codeTheme);
    const selectedCodeThemeIndex = Math.max(
        0,
        codeThemeOptions.findIndex((option) => option.id === selectedCodeTheme),
    );
    const codeThemeRow = new Adw.ComboRow({
        title: 'Color scheme',
        subtitle: 'Syntax highlighting theme for markdown code blocks.',
        model: createCodeThemeList(codeThemeOptions),
        selected: selectedCodeThemeIndex,
    });
    codeThemeRow.connect('notify::selected', () => {
        const option = codeThemeOptions[codeThemeRow.get_selected()];

        if (!option)
            return;

        appSettings.setCodeTheme(option.id);
        onChanged?.({ codeThemeChanged: true });
    });
    appearanceGroup.add(codeThemeRow);

    const accessibilityGroup = new Adw.PreferencesGroup({
        title: 'Accessibility',
    });

    const highContrastRow = new Adw.SwitchRow({
        title: 'High contrast',
        subtitle: 'Increase borders and contrast in Cusco surfaces.',
        active: appSettings.highContrastEnabled,
    });
    highContrastRow.connect('notify::active', () => {
        appSettings.setHighContrastEnabled(highContrastRow.get_active());
        onChanged?.();
    });
    accessibilityGroup.add(highContrastRow);

    const reducedMotionRow = new Adw.SwitchRow({
        title: 'Reduced motion',
        subtitle: 'Prefer static interface updates.',
        active: appSettings.reducedMotionEnabled,
    });
    reducedMotionRow.connect('notify::active', () => {
        appSettings.setReducedMotionEnabled(reducedMotionRow.get_active());
        onChanged?.();
    });
    accessibilityGroup.add(reducedMotionRow);

    page.add(composerGroup);
    page.add(toolPermissionsGroup);
    page.add(providerGroup);
    page.add(appearanceGroup);
    page.add(accessibilityGroup);
    page.add(chatsGroup);
    return page;
}
