import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';

import { normalizeArtifacts } from '../chat/artifacts.js';
import { DEFAULT_THINKING_LEVEL, normalizeThinkingLevel } from '../providers/thinking.js';
import { normalizeTokenUsage } from '../providers/usage.js';

const APP_ID = 'io.github.stonega.Cusco';
const DATABASE_VERSION = 2;
const CONVERSATION_RECORD_VERSION = 1;
const SELECTION_STATE_VERSION = 1;
// A fixed-size probabilistic filter keeps startup metadata bounded. Matches are
// always verified against the record, so filter false positives affect I/O only.
const SEARCH_BLOOM_BYTES = 256;
const SEARCH_BLOOM_HASH_SEEDS = [0, 0x9e3779b9, 0x85ebca6b];
const SEARCH_BLOOM_INIT_0 = (2166136261 ^ SEARCH_BLOOM_HASH_SEEDS[0]) | 0;
const SEARCH_BLOOM_INIT_1 = (2166136261 ^ SEARCH_BLOOM_HASH_SEEDS[1]) | 0;
const SEARCH_BLOOM_INIT_2 = (2166136261 ^ SEARCH_BLOOM_HASH_SEEDS[2]) | 0;
const SEARCH_SNIPPET_LENGTH = 160;
const MAX_DECODED_BLOOM_CACHE = 2048;
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const DECODED_BLOOM_CACHE = new Map();

function defaultConversationDatabasePath() {
    return GLib.build_filenamev([
        GLib.get_user_data_dir(),
        APP_ID,
        'conversations.json',
    ]);
}

function normalizeString(value, fallback = '') {
    return typeof value === 'string' ? value : fallback;
}

function normalizeStringList(value) {
    return Array.isArray(value)
        ? value.map((item) => String(item).trim()).filter(Boolean)
        : [];
}

function normalizeMetadata(metadata) {
    return metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? { ...metadata }
        : {};
}

function normalizeMessage(message) {
    const toolCall = message?.toolCall && typeof message.toolCall === 'object'
        ? { ...message.toolCall }
        : null;

    if (toolCall)
        toolCall.artifacts = normalizeArtifacts(toolCall.artifacts);

    return {
        id: normalizeString(message?.id, GLib.uuid_string_random()),
        role: normalizeString(message?.role, 'assistant'),
        content: normalizeString(message?.content),
        attachments: Array.isArray(message?.attachments)
            ? message.attachments.map((attachment) => ({ ...attachment }))
            : [],
        artifacts: normalizeArtifacts(message?.artifacts),
        reasoning: normalizeReasoning(message?.reasoning),
        usage: normalizeTokenUsage(message?.usage),
        toolCall,
        metadata: normalizeMetadata(message?.metadata),
        createdAt: normalizeString(message?.createdAt, new Date().toISOString()),
    };
}

function normalizeReasoning(reasoning) {
    if (typeof reasoning === 'string') {
        const content = reasoning.trim();
        return content ? { content } : null;
    }

    if (!reasoning || typeof reasoning !== 'object' || Array.isArray(reasoning))
        return null;

    const content = normalizeString(reasoning.content ?? reasoning.text).trim();

    if (!content)
        return null;

    return {
        content,
        providerId: normalizeString(reasoning.providerId),
        modelId: normalizeString(reasoning.modelId),
        thinkingLevel: reasoning.thinkingLevel
            ? normalizeThinkingLevel(reasoning.thinkingLevel)
            : '',
        agentMode: Boolean(reasoning.agentMode),
        createdAt: normalizeString(reasoning.createdAt, new Date().toISOString()),
    };
}

function normalizeConversationFields(conversation) {
    const timestamp = new Date().toISOString();

    return {
        id: normalizeString(conversation?.id, GLib.uuid_string_random()),
        title: normalizeString(conversation?.title, 'New chat'),
        providerId: normalizeString(conversation?.providerId),
        modelId: normalizeString(conversation?.modelId),
        thinkingLevel: normalizeThinkingLevel(conversation?.thinkingLevel, DEFAULT_THINKING_LEVEL),
        archived: Boolean(conversation?.archived),
        memoryEnabled: conversation?.memoryEnabled !== false,
        agentModeEnabled: Boolean(conversation?.agentModeEnabled),
        workingDirectory: normalizeString(conversation?.workingDirectory),
        folderId: normalizeString(conversation?.folderId),
        tags: normalizeStringList(conversation?.tags),
        profileId: normalizeString(conversation?.profileId),
        skillIds: normalizeStringList(conversation?.skillIds),
        createdAt: normalizeString(conversation?.createdAt, timestamp),
        updatedAt: normalizeString(conversation?.updatedAt, timestamp),
    };
}

function normalizeConversation(conversation) {
    return {
        ...normalizeConversationFields(conversation),
        messages: Array.isArray(conversation?.messages)
            ? conversation.messages.map(normalizeMessage)
            : [],
    };
}

function normalizedSearchText(value) {
    return String(value ?? '').toLowerCase();
}

function collapseSearchSnippet(value) {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();

    return text.length > SEARCH_SNIPPET_LENGTH
        ? `${text.slice(0, SEARCH_SNIPPET_LENGTH - 3)}...`
        : text;
}

function bloomHash(value, start, end, seed) {
    let hash = (2166136261 ^ seed) | 0;

    for (let index = start; index < end; index += 1) {
        hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
    }

    return hash >>> 0;
}

function addSearchTextToBloom(bytes, value) {
    const text = normalizedSearchText(value);
    const len = text.length;
    // Rolling FNV-1a over 1-, 2-, and 3-codepoint n-grams produces bit-for-bit
    // identical filters to hashing each slice from scratch, without inner loops.
    let hasPrev = false;
    let hasPenult = false;
    let p1a = 0, p1b = 0, p1c = 0;
    let p2a = 0, p2b = 0, p2c = 0;

    for (let index = 0; index < len;) {
        const c0 = text.charCodeAt(index);
        let h1a = Math.imul(SEARCH_BLOOM_INIT_0 ^ c0, 16777619);
        let h1b = Math.imul(SEARCH_BLOOM_INIT_1 ^ c0, 16777619);
        let h1c = Math.imul(SEARCH_BLOOM_INIT_2 ^ c0, 16777619);
        let h2a = 0, h2b = 0, h2c = 0;
        let h3a = 0, h3b = 0, h3c = 0;

        if (hasPrev) {
            h2a = Math.imul(p1a ^ c0, 16777619);
            h2b = Math.imul(p1b ^ c0, 16777619);
            h2c = Math.imul(p1c ^ c0, 16777619);
        }
        if (hasPenult) {
            h3a = Math.imul(p2a ^ c0, 16777619);
            h3b = Math.imul(p2b ^ c0, 16777619);
            h3c = Math.imul(p2c ^ c0, 16777619);
        }

        // Surrogate pair: feed the low surrogate into the same code point's hash.
        if (c0 >= 0xd800 && c0 <= 0xdbff && index + 1 < len) {
            const c1 = text.charCodeAt(index + 1);
            if (c1 >= 0xdc00 && c1 <= 0xdfff) {
                h1a = Math.imul(h1a ^ c1, 16777619);
                h1b = Math.imul(h1b ^ c1, 16777619);
                h1c = Math.imul(h1c ^ c1, 16777619);
                if (hasPrev) {
                    h2a = Math.imul(h2a ^ c1, 16777619);
                    h2b = Math.imul(h2b ^ c1, 16777619);
                    h2c = Math.imul(h2c ^ c1, 16777619);
                }
                if (hasPenult) {
                    h3a = Math.imul(h3a ^ c1, 16777619);
                    h3b = Math.imul(h3b ^ c1, 16777619);
                    h3c = Math.imul(h3c ^ c1, 16777619);
                }
                index += 2;
            } else {
                index += 1;
            }
        } else {
            index += 1;
        }

        bytes[(h1a >>> 3) & 255] |= 1 << (h1a & 7);
        bytes[(h1b >>> 3) & 255] |= 1 << (h1b & 7);
        bytes[(h1c >>> 3) & 255] |= 1 << (h1c & 7);

        if (hasPrev) {
            bytes[(h2a >>> 3) & 255] |= 1 << (h2a & 7);
            bytes[(h2b >>> 3) & 255] |= 1 << (h2b & 7);
            bytes[(h2c >>> 3) & 255] |= 1 << (h2c & 7);
            if (hasPenult) {
                bytes[(h3a >>> 3) & 255] |= 1 << (h3a & 7);
                bytes[(h3b >>> 3) & 255] |= 1 << (h3b & 7);
                bytes[(h3c >>> 3) & 255] |= 1 << (h3c & 7);
            }
            p2a = h2a; p2b = h2b; p2c = h2c;
            hasPenult = true;
        }

        p1a = h1a; p1b = h1b; p1c = h1c;
        hasPrev = true;
    }
}

function conversationSearchBloom(conversation, messages) {
    const bytes = new Uint8Array(SEARCH_BLOOM_BYTES);
    addSearchTextToBloom(bytes, conversation.title);

    for (let i = 0; i < messages.length; i++)
        addSearchTextToBloom(bytes, messages[i].content);

    return GLib.base64_encode(bytes);
}

function decodeBloomBytes(encodedBloom) {
    if (!encodedBloom)
        return null;

    let bytes = DECODED_BLOOM_CACHE.get(encodedBloom);
    if (bytes !== undefined)
        return bytes;

    try {
        const decoded = GLib.base64_decode(encodedBloom);
        bytes = decoded.length === SEARCH_BLOOM_BYTES ? decoded : null;
    } catch (_error) {
        bytes = null;
    }

    if (DECODED_BLOOM_CACHE.size >= MAX_DECODED_BLOOM_CACHE)
        DECODED_BLOOM_CACHE.delete(DECODED_BLOOM_CACHE.keys().next().value);
    DECODED_BLOOM_CACHE.set(encodedBloom, bytes);
    return bytes;
}

function compileBloomQuery(query) {
    if (!query)
        return null;

    const masksByByte = new Uint8Array(SEARCH_BLOOM_BYTES);
    let start = 0;
    let count = 0;
    let end = 0;

    for (const character of query) {
        end += character.length;
        count++;
        if (count < 3 && end < query.length)
            continue;

        for (let s = 0; s < SEARCH_BLOOM_HASH_SEEDS.length; s++) {
            const hash = bloomHash(query, start, end, SEARCH_BLOOM_HASH_SEEDS[s]);
            masksByByte[(hash >>> 3) & 255] |= 1 << (hash & 7);
        }
        start += query.codePointAt(start) > 0xffff ? 2 : 1;
    }

    let entryCount = 0;
    for (let i = 0; i < SEARCH_BLOOM_BYTES; i++) {
        if (masksByByte[i] !== 0)
            entryCount++;
    }

    const indices = new Uint8Array(entryCount);
    const masks = new Uint8Array(entryCount);
    let cursor = 0;
    for (let i = 0; i < SEARCH_BLOOM_BYTES; i++) {
        if (masksByByte[i] !== 0) {
            indices[cursor] = i;
            masks[cursor] = masksByByte[i];
            cursor++;
        }
    }

    return { indices, masks, count: entryCount };
}

function compiledBloomMatches(encodedBloom, compiledQuery) {
    if (!encodedBloom || !compiledQuery)
        return true;

    const bytes = decodeBloomBytes(encodedBloom);
    if (!bytes)
        return true;

    const { indices, masks, count } = compiledQuery;
    for (let i = 0; i < count; i++) {
        if ((bytes[indices[i]] & masks[i]) !== masks[i])
            return false;
    }
    return true;
}

function normalizeConversationSummary(conversation, options = {}) {
    const messages = Array.isArray(options.messages) ? options.messages : null;
    const lastMessage = messages?.at(-1) ?? null;

    return {
        ...normalizeConversationFields(conversation),
        messageCount: messages
            ? messages.length
            : Math.max(0, Number(conversation?.messageCount) || 0),
        lastMessagePreview: messages
            ? collapseSearchSnippet(lastMessage?.content)
            : collapseSearchSnippet(conversation?.lastMessagePreview),
        searchBloom: messages
            ? conversationSearchBloom(conversation, messages)
            : normalizeString(conversation?.searchBloom),
    };
}

function normalizeLegacyDatabase(value) {
    const conversations = Array.isArray(value?.conversations)
        ? value.conversations.map(normalizeConversation)
        : [];
    const activeConversationId = normalizeString(value?.activeConversationId, null);

    return {
        conversations,
        activeConversationId: conversations.some((conversation) => conversation.id === activeConversationId)
            ? activeConversationId
            : conversations[0]?.id ?? null,
    };
}

function normalizeSummaryDatabase(value) {
    const conversations = Array.isArray(value?.conversations)
        ? value.conversations.map((conversation) => normalizeConversationSummary(conversation))
        : [];
    const activeConversationId = normalizeString(value?.activeConversationId, null);

    return {
        conversations,
        activeConversationId: conversations.some((conversation) => conversation.id === activeConversationId)
            ? activeConversationId
            : conversations[0]?.id ?? null,
    };
}

function prepareAtomicWrite(path) {
    const directory = GLib.path_get_dirname(path);

    if (GLib.mkdir_with_parents(directory, 0o700) !== 0)
        throw new Error(`Could not create conversation data directory: ${directory}`);
    if (GLib.chmod(directory, 0o700) !== 0)
        throw new Error(`Could not secure conversation data directory: ${directory}`);
}

function writeFileAtomically(path, contents) {
    prepareAtomicWrite(path);
    const directory = GLib.path_get_dirname(path);
    const basename = GLib.path_get_basename(path);
    const tempPath = GLib.build_filenamev([
        directory,
        `.${basename}.${GLib.uuid_string_random()}.tmp`,
    ]);

    GLib.file_set_contents(tempPath, contents);

    try {
        if (GLib.chmod(tempPath, 0o600) !== 0)
            throw new Error(`Could not secure temporary conversation data: ${tempPath}`);

        Gio.File.new_for_path(tempPath).move(
            Gio.File.new_for_path(path),
            Gio.FileCopyFlags.OVERWRITE,
            null,
            null,
        );

        if (GLib.chmod(path, 0o600) !== 0)
            throw new Error(`Could not secure conversation data: ${path}`);
    } finally {
        if (GLib.file_test(tempPath, GLib.FileTest.EXISTS))
            GLib.unlink(tempPath);
    }
}

async function writeFileAtomicallyAsync(path, contents, cancellable = null) {
    prepareAtomicWrite(path);
    const tempPath = GLib.build_filenamev([
        GLib.path_get_dirname(path),
        `.${GLib.path_get_basename(path)}.${GLib.uuid_string_random()}.tmp`,
    ]);
    const file = Gio.File.new_for_path(tempPath);
    const bytes = UTF8_ENCODER.encode(contents);

    try {
        await new Promise((resolve, reject) => {
            file.replace_contents_async(
                bytes,
                null,
                false,
                Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION,
                cancellable,
                (source, result) => {
                    try {
                        source.replace_contents_finish(result);
                        resolve();
                    } catch (error) {
                        reject(error);
                    }
                },
            );
        });

        if (GLib.chmod(tempPath, 0o600) !== 0)
            throw new Error(`Could not secure temporary conversation data: ${tempPath}`);

        // New destinations can be visible before replace_contents_async finishes.
        // Publish only a complete file, just as the synchronous writer does.
        file.move(
            Gio.File.new_for_path(path),
            Gio.FileCopyFlags.OVERWRITE,
            cancellable,
            null,
        );
    } finally {
        if (GLib.file_test(tempPath, GLib.FileTest.EXISTS))
            GLib.unlink(tempPath);
    }
}

function readJsonFile(path) {
    const [, contents] = GLib.file_get_contents(path);
    return JSON.parse(UTF8_DECODER.decode(contents));
}

function messageSearchMatch(conversation, query) {
    return conversation.messages.find((message) => (
        normalizedSearchText(message.content).includes(query)
    )) ?? null;
}

export class ConversationFileStore {
    constructor(options = {}) {
        this.path = options.path ?? defaultConversationDatabasePath();
        this.selectionPath = options.selectionPath ?? `${this.path}.state`;
        this.recordsPath = options.recordsPath ?? `${this.path}.d`;
        this.pendingIndexPath = options.pendingIndexPath ?? `${this.path}.pending-index.d`;
        this._pendingSummaries = new Map();
        this._digestCache = new Map();
        this.supportsLazyLoading = true;
    }

    load() {
        if (!GLib.file_test(this.path, GLib.FileTest.EXISTS))
            return { conversations: [], activeConversationId: null };

        const parsed = readJsonFile(this.path);
        let database;

        if (parsed?.version === DATABASE_VERSION) {
            database = normalizeSummaryDatabase(parsed);
        } else {
            const legacyDatabase = normalizeLegacyDatabase(parsed);
            this.save(legacyDatabase, { normalized: true });
            database = {
                conversations: legacyDatabase.conversations.map((conversation) => (
                    normalizeConversationSummary(conversation, { messages: conversation.messages })
                )),
                activeConversationId: legacyDatabase.activeConversationId,
            };
        }

        const reconciliation = this._reconcilePendingIndex(database);
        database = reconciliation.database;

        if (reconciliation.hadPendingUpdates) {
            this._writeIndex(database);
            this._writePendingConversationIds(reconciliation.unresolvedIds);
        }

        const selectedConversationId = this._loadActiveConversationId();

        if (database.conversations.some((conversation) => conversation.id === selectedConversationId))
            database.activeConversationId = selectedConversationId;

        return database;
    }

    loadConversation(conversationId) {
        const id = String(conversationId ?? '').trim();

        if (!id)
            throw new Error('Conversation ID is required.');

        const path = this._conversationRecordPath(id);

        if (!GLib.file_test(path, GLib.FileTest.EXISTS))
            throw new Error(`Conversation transcript is missing: ${id}`);

        const parsed = readJsonFile(path);
        const conversation = normalizeConversation(parsed?.conversation ?? parsed);

        if (conversation.id !== id)
            throw new Error(`Conversation transcript ID does not match its index entry: ${id}`);

        return conversation;
    }

    save(database, options = {}) {
        const normalized = options.normalized ? database : normalizeLegacyDatabase(database);
        const summaries = [];

        for (const conversation of normalized.conversations ?? []) {
            summaries.push(this.saveConversation(conversation, {
                messagesLoaded: Array.isArray(conversation?.messages),
            }));
        }

        this.saveIndex({
            conversations: summaries,
            activeConversationId: normalized.activeConversationId,
        });
        this.saveActiveConversationId(normalized.activeConversationId);
    }

    saveConversation(conversation, { messagesLoaded = true } = {}) {
        const id = String(conversation?.id ?? '').trim();

        if (!id)
            throw new Error('Conversation ID is required.');

        let messages;

        if (messagesLoaded) {
            messages = Array.isArray(conversation.messages) ? conversation.messages : [];
        } else {
            messages = this.loadConversation(id).messages;
        }

        const normalized = {
            ...normalizeConversationFields(conversation),
            messages: messages.map(normalizeMessage),
        };
        const payload = JSON.stringify({
            version: CONVERSATION_RECORD_VERSION,
            conversation: normalized,
        });
        const summary = normalizeConversationSummary(normalized, { messages: normalized.messages });

        this._markIndexUpdatePending(id);
        writeFileAtomically(this._conversationRecordPath(id), `${payload}\n`);
        this._pendingSummaries.set(id, summary);
        return summary;
    }

    async saveConversationAsync(conversation, {
        messagesLoaded = true,
        cancellable = null,
    } = {}) {
        const id = String(conversation?.id ?? '').trim();

        if (!id)
            throw new Error('Conversation ID is required.');

        const messages = messagesLoaded
            ? (Array.isArray(conversation.messages) ? conversation.messages : [])
            : this.loadConversation(id).messages;
        const normalized = {
            ...normalizeConversationFields(conversation),
            messages: messages.map(normalizeMessage),
        };
        const payload = JSON.stringify({
            version: CONVERSATION_RECORD_VERSION,
            conversation: normalized,
        });
        const summary = normalizeConversationSummary(normalized, { messages: normalized.messages });

        await this._markIndexUpdatePendingAsync(id, cancellable);
        await writeFileAtomicallyAsync(
            this._conversationRecordPath(id),
            `${payload}\n`,
            cancellable,
        );
        this._pendingSummaries.set(id, summary);
        return summary;
    }

    saveIndex(database) {
        const normalized = normalizeSummaryDatabase(database);
        const reconciliation = this._reconcilePendingIndex(normalized);
        this._writeIndex(reconciliation.database);
        this._writePendingConversationIds(reconciliation.unresolvedIds);

        for (const conversationId of this._pendingSummaries.keys()) {
            if (!reconciliation.unresolvedIds.includes(conversationId))
                this._pendingSummaries.delete(conversationId);
        }
    }

    async saveIndexAsync(database, { cancellable = null } = {}) {
        const normalized = normalizeSummaryDatabase(database);
        const reconciliation = this._reconcilePendingIndex(normalized);
        const payload = JSON.stringify({
            version: DATABASE_VERSION,
            activeConversationId: reconciliation.database.activeConversationId,
            conversations: reconciliation.database.conversations,
        });

        await writeFileAtomicallyAsync(this.path, `${payload}\n`, cancellable);
        this._writePendingConversationIds(reconciliation.unresolvedIds);

        for (const conversationId of this._pendingSummaries.keys()) {
            if (!reconciliation.unresolvedIds.includes(conversationId))
                this._pendingSummaries.delete(conversationId);
        }
    }

    _writeIndex(database) {
        const payload = JSON.stringify({
            version: DATABASE_VERSION,
            activeConversationId: database.activeConversationId,
            conversations: database.conversations,
        });

        writeFileAtomically(this.path, `${payload}\n`);
    }

    deleteConversation(conversationId) {
        const path = this._conversationRecordPath(conversationId);

        if (GLib.file_test(path, GLib.FileTest.EXISTS) && GLib.unlink(path) !== 0)
            throw new Error(`Could not delete conversation transcript: ${conversationId}`);
    }

    discardPendingConversation(conversationId) {
        const id = String(conversationId ?? '').trim();

        if (!id)
            return;

        this._pendingSummaries.delete(id);
        this._writePendingConversationIds(
            this._loadPendingConversationIds().filter((pendingId) => pendingId !== id),
        );
    }

    hasPendingIndexUpdates() {
        return this._loadPendingConversationIds().length > 0;
    }

    search(query, options = {}) {
        const normalizedQuery = normalizedSearchText(query).trim();

        if (!normalizedQuery)
            return [];

        const source = Array.isArray(options.conversations)
            ? options.conversations
            : this.load().conversations;
        const includeArchived = Boolean(options.includeArchived);
        const limit = Math.max(0, Number(options.limit ?? Number.MAX_SAFE_INTEGER) || 0);
        if (limit === 0)
            return [];

        let candidates = source;
        if (options.sortByUpdatedAt) {
            candidates = source
                .filter((conversation) => includeArchived || !conversation?.archived)
                .sort((left, right) => (
                    String(right?.updatedAt ?? '').localeCompare(String(left?.updatedAt ?? ''))
                ));
        }

        const compiledQuery = compileBloomQuery(normalizedQuery);
        const matches = [];

        for (let i = 0; i < candidates.length; i++) {
            if (matches.length >= limit)
                break;

            const summary = candidates[i];
            if (!summary || (!includeArchived && summary.archived))
                continue;

            const title = typeof summary.title === 'string' ? summary.title : 'New chat';
            if (title.toLowerCase().includes(normalizedQuery)) {
                const preview = typeof summary.lastMessagePreview === 'string'
                    ? collapseSearchSnippet(summary.lastMessagePreview)
                    : '';
                matches.push({
                    id: summary.id,
                    snippet: preview || 'Cusco conversation',
                });
                continue;
            }

            const messageCount = Math.max(0, Number(summary.messageCount) || 0);
            if (messageCount === 0
                || !compiledBloomMatches(summary.searchBloom, compiledQuery)) {
                continue;
            }

            try {
                const message = messageSearchMatch(this.loadConversation(summary.id), normalizedQuery);

                if (message) {
                    matches.push({
                        id: summary.id,
                        snippet: collapseSearchSnippet(message.content),
                    });
                }
            } catch (error) {
                logError(error, `Failed to search conversation ${summary.id}`);
            }
        }

        return matches;
    }

    saveActiveConversationId(activeConversationId) {
        const payload = JSON.stringify({
            version: SELECTION_STATE_VERSION,
            activeConversationId: normalizeString(activeConversationId, null),
        });

        writeFileAtomically(this.selectionPath, `${payload}\n`);
    }

    async saveActiveConversationIdAsync(activeConversationId, { cancellable = null } = {}) {
        const payload = JSON.stringify({
            version: SELECTION_STATE_VERSION,
            activeConversationId: normalizeString(activeConversationId, null),
        });

        await writeFileAtomicallyAsync(this.selectionPath, `${payload}\n`, cancellable);
    }

    _loadActiveConversationId() {
        if (!GLib.file_test(this.selectionPath, GLib.FileTest.EXISTS))
            return null;

        try {
            return normalizeString(readJsonFile(this.selectionPath)?.activeConversationId, null);
        } catch (error) {
            logError(error, 'Failed to load active conversation state');
            return null;
        }
    }

    _conversationDigest(conversationId) {
        const key = String(conversationId ?? '');
        let digest = this._digestCache.get(key);
        if (digest === undefined) {
            digest = GLib.compute_checksum_for_string(
                GLib.ChecksumType.SHA256,
                key,
                -1,
            );
            this._digestCache.set(key, digest);
        }
        return digest;
    }

    _conversationRecordPath(conversationId) {
        return GLib.build_filenamev([this.recordsPath, `${this._conversationDigest(conversationId)}.json`]);
    }

    _markIndexUpdatePending(conversationId) {
        // The marker is durable before the record replacement. Startup can then
        // repair the index whether the process stopped before or after that write.
        const id = String(conversationId);
        writeFileAtomically(this._pendingMarkerPath(id), `${JSON.stringify({
            version: 1,
            conversationId: id,
        })}\n`);
    }

    _markIndexUpdatePendingAsync(conversationId, cancellable = null) {
        const id = String(conversationId);

        return writeFileAtomicallyAsync(this._pendingMarkerPath(id), `${JSON.stringify({
            version: 1,
            conversationId: id,
        })}\n`, cancellable);
    }

    _loadPendingConversationIds() {
        return this._pendingMarkerEntries().map((entry) => entry.id);
    }

    _writePendingConversationIds(conversationIds) {
        const desiredIds = new Set(conversationIds.map((id) => String(id).trim()).filter(Boolean));
        const entries = this._pendingMarkerEntries();
        const existingIds = new Set(entries.map((entry) => entry.id));

        for (const entry of entries) {
            if (!desiredIds.has(entry.id) && GLib.unlink(entry.path) !== 0)
                throw new Error(`Could not clear pending index update for ${entry.id}.`);
        }

        for (const id of desiredIds) {
            if (!existingIds.has(id))
                this._markIndexUpdatePending(id);
        }
    }

    _reconcilePendingIndex(database) {
        const pendingIds = this._loadPendingConversationIds();

        if (pendingIds.length === 0) {
            return {
                database,
                hadPendingUpdates: false,
                unresolvedIds: [],
            };
        }

        const conversations = [...database.conversations];
        const indexesById = new Map(conversations.map((conversation, index) => [
            conversation.id,
            index,
        ]));
        const unresolvedIds = [];

        for (const conversationId of pendingIds) {
            const recordPath = this._conversationRecordPath(conversationId);

            if (!GLib.file_test(recordPath, GLib.FileTest.EXISTS))
                continue;

            try {
                const pendingSummary = this._pendingSummaries.get(conversationId);
                const conversation = pendingSummary
                    ? null
                    : this.loadConversation(conversationId);
                const summary = pendingSummary ?? normalizeConversationSummary(conversation, {
                    messages: conversation.messages,
                });
                const index = indexesById.get(conversationId);

                if (index === undefined) {
                    indexesById.set(conversationId, conversations.length);
                    conversations.push(summary);
                } else {
                    conversations[index] = summary;
                }
            } catch (error) {
                unresolvedIds.push(conversationId);
                logError(error, `Failed to reconcile conversation index ${conversationId}`);
            }
        }

        return {
            database: {
                conversations,
                activeConversationId: database.activeConversationId,
            },
            hadPendingUpdates: true,
            unresolvedIds,
        };
    }

    _pendingMarkerEntries() {
        if (!GLib.file_test(this.pendingIndexPath, GLib.FileTest.IS_DIR))
            return [];

        const entries = [];
        const directory = Gio.File.new_for_path(this.pendingIndexPath);
        const enumerator = directory.enumerate_children(
            `${Gio.FILE_ATTRIBUTE_STANDARD_NAME},${Gio.FILE_ATTRIBUTE_STANDARD_TYPE}`,
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            null,
        );

        try {
            let info;

            while ((info = enumerator.next_file(null)) !== null) {
                const name = info.get_name();

                // Atomic writes and interrupted writes can leave temporary files.
                if (info.get_file_type() !== Gio.FileType.REGULAR
                    || !/^[a-f0-9]{64}\.json$/.test(name)) {
                    continue;
                }

                const path = GLib.build_filenamev([this.pendingIndexPath, name]);

                try {
                    const id = normalizeString(readJsonFile(path)?.conversationId).trim();

                    if (!id || this._pendingMarkerPath(id) !== path)
                        throw new SyntaxError('Pending index marker has an invalid conversation ID.');

                    entries.push({ id, path });
                } catch (error) {
                    if (!(error instanceof SyntaxError)) {
                        logError(error, `Failed to read pending index marker ${path}`);
                        continue;
                    }

                    const id = this._recoverPendingMarker(path);

                    if (id) {
                        entries.push({ id, path });
                        logError(error, `Recovered pending index marker ${path}`);
                    }
                }
            }
        } finally {
            enumerator.close(null);
        }

        return entries;
    }

    _recoverPendingMarker(path) {
        // The digest also names the transcript, so a damaged marker need not lose
        // an interrupted update, including a chat that is absent from the index.
        const recordPath = GLib.build_filenamev([
            this.recordsPath,
            GLib.path_get_basename(path),
        ]);

        if (GLib.file_test(recordPath, GLib.FileTest.EXISTS)) {
            let record;

            try {
                record = readJsonFile(recordPath);
            } catch (error) {
                if (!(error instanceof SyntaxError))
                    throw error;
            }

            const id = normalizeString((record?.conversation ?? record)?.id).trim();

            if (id && this._pendingMarkerPath(id) === path) {
                this._markIndexUpdatePending(id);
                return id;
            }
        }

        // Keep the evidence outside the scan directory instead of retrying the
        // same parse on every save. Transcript files are never changed here.
        const quarantinePath = GLib.build_filenamev([
            `${this.pendingIndexPath}.corrupt`,
            `${GLib.path_get_basename(path)}.${GLib.uuid_string_random()}`,
        ]);
        prepareAtomicWrite(quarantinePath);
        Gio.File.new_for_path(path).move(
            Gio.File.new_for_path(quarantinePath),
            Gio.FileCopyFlags.NONE,
            null,
            null,
        );
        logError(new Error('Pending index marker could not be recovered.'),
            `Quarantined pending index marker ${path} to ${quarantinePath}`);
        return null;
    }

    _pendingMarkerPath(conversationId) {
        return GLib.build_filenamev([this.pendingIndexPath, `${this._conversationDigest(conversationId)}.json`]);
    }
}
