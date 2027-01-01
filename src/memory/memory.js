import GLib from 'gi://GLib?version=2.0';

const MEMORY_PROPOSAL_PATTERNS = [
    {
        reason: 'The message explicitly asks Cusco to remember this.',
        pattern: /^(?:please\s+)?remember(?: that)?[,:]?\s+(?!to\b)(.+?)[.!]*$/i,
        format: (match) => match[1],
    },
    {
        reason: 'The message appears to share the user name.',
        pattern: /^my name is\s+([^.!?]+)[.!]*$/i,
        format: (match) => `The user's name is ${match[1].trim()}.`,
    },
    {
        reason: 'The message appears to share a preference.',
        pattern: /^i prefer\s+([^.!?]+)[.!]*$/i,
        format: (match) => `The user prefers ${match[1].trim()}.`,
    },
    {
        reason: 'The message appears to share something the user likes.',
        pattern: /^i like\s+([^.!?]+)[.!]*$/i,
        format: (match) => `The user likes ${match[1].trim()}.`,
    },
    {
        reason: 'The message appears to share work context.',
        pattern: /^i work (?:at|for|with)\s+([^.!?]+)[.!]*$/i,
        format: (match) => `The user works with ${match[1].trim()}.`,
    },
    {
        reason: 'You asked Cusco to remember this.',
        pattern: /^(?:请|請)?(?:帮我|幫我)?(?:记住|記住)[，,:：\s]*(.+?)[。！!]*$/,
        format: (match) => match[1],
    },
    {
        reason: 'This looks like a lasting preference or personal detail.',
        pattern: /^((?:我叫(?!了|你|他|她)|我的名字是|我(?:一直|平时|平時|通常)?(?:都)?(?:更?喜欢|更?喜歡|习惯|習慣|偏好)|我(?:一直|平时|平時|通常)(?:都)?(?:在用|使用|用)|以后请|以後請)[^。！？!?]+)[。！!]*$/,
        format: (match) => match[1],
    },
];

export const MAX_PROPOSAL_LENGTH = 320;

const TEMPORARY = /\b(?:today|tonight|tomorrow|(?:this|next) (?:time|week|month|task)|for now|currently|temporarily|remember to)\b|今天|今晚|明天|最近|这次|這次|这周|這週|下周|下週|刚才|剛才|暂时|暫時|临时|臨時|正在|目前/i;
const CREDENTIAL = /\b(?:password|passphrase|api[ _-]?key|access[ _-]?token|private key|secret|bearer)\b|密码|密碼|密钥|金鑰|私钥|私鑰|验证码|驗證碼|sk-[a-z0-9_-]{16,}/i;
const OPT_OUT = /\b(?:do not|don['’]t|never)\s+(?:remember|save|store)\b|(?:不要|别|別|不用|不必)(?:再)?(?:记|記|保存|存储|儲存)/i;

export function isLongTermCandidate(content) {
    return Boolean(content) && content.length <= MAX_PROPOSAL_LENGTH
        && /[\p{L}\p{N}]/u.test(content) && !/[\r\n?？]/.test(content) && !CREDENTIAL.test(content)
        && !TEMPORARY.test(content) && !OPT_OUT.test(content);
}

function isUserExcerpt(content, excerpt) {
    // Keep the surrounding sentence for checks. An excerpt alone can lose
    // qualifiers like "for now" or come from a quoted example.
    return content.split(/[\n。！？!?]|[.]\s+/).some(sentence =>
        sentence.includes(excerpt.replace(/[。.!！]+$/, ''))
        && !TEMPORARY.test(sentence)
        && !/^\s*>|["“”「」]/.test(sentence));
}

function now() {
    return new Date().toISOString();
}

function normalizeMemory(memory) {
    const timestamp = now();

    return {
        id: memory.id ?? GLib.uuid_string_random(),
        content: String(memory.content ?? '').trim(),
        enabled: memory.enabled !== false,
        pinned: Boolean(memory.pinned),
        sourceConversationId: String(memory.sourceConversationId ?? ''),
        sourceMessageId: String(memory.sourceMessageId ?? ''),
        createdAt: memory.createdAt ?? timestamp,
        updatedAt: memory.updatedAt ?? timestamp,
        lastUsedAt: memory.lastUsedAt ?? '',
    };
}

function normalizeUsageLogEntry(entry) {
    return {
        id: entry.id ?? GLib.uuid_string_random(),
        memoryId: String(entry.memoryId ?? ''),
        conversationId: String(entry.conversationId ?? ''),
        messageId: String(entry.messageId ?? ''),
        usedAt: entry.usedAt ?? now(),
    };
}

function searchableText(value) {
    return String(value ?? '').toLowerCase();
}

function memoryMatches(memory, query) {
    const normalizedQuery = searchableText(query).trim();

    if (!normalizedQuery)
        return true;

    return searchableText(memory.content).includes(normalizedQuery);
}

function scoreMemory(memory, query) {
    let score = memory.pinned ? 100 : 0;
    const normalizedQuery = searchableText(query).trim();

    if (normalizedQuery && searchableText(memory.content).includes(normalizedQuery))
        score += 10;

    if (memory.lastUsedAt)
        score += 1;

    return score;
}

export class MemoryManager {
    constructor({ store = null } = {}) {
        this._store = store;
        const stored = this._loadStoredMemories();
        this._memories = stored.memories.map(normalizeMemory).filter((memory) => memory.content);
        this._usageLog = stored.usageLog.map(normalizeUsageLogEntry).filter((entry) => entry.memoryId);
    }

    get memories() {
        return [...this._memories];
    }

    get usageLog() {
        return [...this._usageLog];
    }

    createProposalFromMessage(message, conversation, excerpt = null) {
        if (conversation?.memoryEnabled === false || message?.role !== 'user')
            return null;

        // Attachments and provider-added context are not the user's own words.
        const content = String(message.metadata?.composerText ?? message.content ?? '').trim();
        if (!content || content.startsWith('/') || OPT_OUT.test(content) || CREDENTIAL.test(content))
            return null;

        const propose = (text, reason) => {
            const proposedContent = text.trim().replace(/[ \t]+/g, ' ');
            if (!isLongTermCandidate(proposedContent) || this._hasSimilarMemory(proposedContent))
                return null;
            return {
                content: proposedContent,
                reason,
                sourceConversationId: conversation?.id ?? '',
                sourceMessageId: message?.id ?? '',
            };
        };

        if (excerpt !== null) {
            if (typeof excerpt !== 'string' || !content.includes(excerpt) || !isUserExcerpt(content, excerpt))
                return null;
            return propose(excerpt, 'The assistant suggested remembering this excerpt from your message.');
        }

        if (!isLongTermCandidate(content))
            return null;
        for (const { pattern, format, reason } of MEMORY_PROPOSAL_PATTERNS) {
            const match = content.match(pattern);
            if (match)
                return propose(format(match), reason);
        }

        return null;
    }

    saveProposal(proposal) {
        // The user may have edited the suggestion or disabled an identical
        // memory while reviewing it. Never re-enable it implicitly.
        if (!isLongTermCandidate(proposal.content) || this._hasSimilarMemory(proposal.content))
            return false;
        this.addMemory(proposal);
        return true;
    }

    addMemory(memory) {
        const normalized = normalizeMemory(memory);

        if (!normalized.content)
            throw new Error('Memory content cannot be empty');

        const existing = this._memories.find((item) => (
            searchableText(item.content) === searchableText(normalized.content)
        ));

        if (existing) {
            existing.enabled = true;
            existing.updatedAt = now();
            this._persist();
            return existing;
        }

        this._memories.unshift(normalized);
        if (!this._persist()) {
            this._memories.shift();
            throw new Error('Could not save the memory to local storage.');
        }
        return normalized;
    }

    updateMemory(memoryId, updates) {
        const memory = this.getMemory(memoryId);

        if (!memory)
            throw new Error(`Memory does not exist: ${memoryId}`);

        if (Object.hasOwn(updates, 'content')) {
            const content = String(updates.content ?? '').trim();

            if (!content)
                throw new Error('Memory content cannot be empty');

            memory.content = content;
        }

        if (Object.hasOwn(updates, 'enabled'))
            memory.enabled = Boolean(updates.enabled);

        if (Object.hasOwn(updates, 'pinned'))
            memory.pinned = Boolean(updates.pinned);

        memory.updatedAt = now();
        this._persist();
        return memory;
    }

    deleteMemory(memoryId) {
        const index = this._memories.findIndex((memory) => memory.id === memoryId);

        if (index < 0)
            throw new Error(`Memory does not exist: ${memoryId}`);

        const [memory] = this._memories.splice(index, 1);
        this._usageLog = this._usageLog.filter((entry) => entry.memoryId !== memoryId);
        this._persist();
        return memory;
    }

    getMemory(memoryId) {
        return this._memories.find((memory) => memory.id === memoryId) ?? null;
    }

    searchMemories(query, { includeDisabled = true } = {}) {
        return this._memories
            .filter((memory) => includeDisabled || memory.enabled)
            .filter((memory) => memoryMatches(memory, query))
            .sort((left, right) => (
                scoreMemory(right, query) - scoreMemory(left, query)
                || right.updatedAt.localeCompare(left.updatedAt)
            ));
    }

    getMemoriesForConversation(conversation, { latestText = '', limit = 6 } = {}) {
        if (conversation?.memoryEnabled === false)
            return [];

        const enabledMemories = this._memories.filter((memory) => memory.enabled);
        const pinnedMemories = enabledMemories.filter((memory) => memory.pinned);
        const matchingMemories = enabledMemories.filter((memory) => (
            !memory.pinned && memoryMatches(memory, latestText)
        ));
        const selected = [...pinnedMemories, ...matchingMemories];

        if (selected.length === 0)
            return enabledMemories.slice(0, limit);

        return selected.slice(0, limit);
    }

    recordMemoryUse(memoryIds, { conversationId = '', messageId = '' } = {}) {
        const usedAt = now();
        const entries = [];

        for (const memoryId of memoryIds) {
            const memory = this.getMemory(memoryId);

            if (!memory)
                continue;

            memory.lastUsedAt = usedAt;
            const entry = normalizeUsageLogEntry({
                memoryId,
                conversationId,
                messageId,
                usedAt,
            });
            this._usageLog.unshift(entry);
            entries.push(entry);
        }

        this._persist();
        return entries;
    }

    getAuditLog(memoryId = null) {
        if (!memoryId)
            return this.usageLog;

        return this._usageLog.filter((entry) => entry.memoryId === memoryId);
    }

    exportData() {
        return JSON.stringify({
            version: 1,
            memories: this._memories,
            usageLog: this._usageLog,
        }, null, 2);
    }

    importData(contents, { merge = true } = {}) {
        const parsed = JSON.parse(String(contents ?? '{}'));
        const incomingMemories = Array.isArray(parsed.memories)
            ? parsed.memories.map(normalizeMemory).filter((memory) => memory.content)
            : [];
        const incomingUsageLog = Array.isArray(parsed.usageLog)
            ? parsed.usageLog.map(normalizeUsageLogEntry).filter((entry) => entry.memoryId)
            : [];

        if (!merge) {
            this._memories = incomingMemories;
            this._usageLog = incomingUsageLog;
            this._persist();
            return {
                importedMemories: incomingMemories.length,
                importedUsageLogEntries: incomingUsageLog.length,
            };
        }

        let importedMemories = 0;
        const existingIds = new Set(this._memories.map((memory) => memory.id));
        const existingContent = new Set(this._memories.map((memory) => searchableText(memory.content)));

        for (const memory of incomingMemories) {
            if (existingIds.has(memory.id) || existingContent.has(searchableText(memory.content)))
                continue;

            this._memories.push(memory);
            importedMemories++;
        }

        const existingLogIds = new Set(this._usageLog.map((entry) => entry.id));
        let importedUsageLogEntries = 0;

        for (const entry of incomingUsageLog) {
            if (existingLogIds.has(entry.id))
                continue;

            this._usageLog.push(entry);
            importedUsageLogEntries++;
        }

        this._persist();
        return { importedMemories, importedUsageLogEntries };
    }

    _hasSimilarMemory(content) {
        const key = text => searchableText(text).normalize('NFC').trim().replace(/\s+/g, ' ').replace(/[.!。！]+$/, '');
        const normalizedContent = key(content);
        return this._memories.some(memory => key(memory.content) === normalizedContent);
    }

    _loadStoredMemories() {
        if (!this._store)
            return { memories: [], usageLog: [] };

        try {
            return this._store.load();
        } catch (error) {
            logError(error, 'Failed to load local memory database');
            return { memories: [], usageLog: [] };
        }
    }

    _persist() {
        if (!this._store)
            return true;

        try {
            this._store.save({
                memories: this._memories,
                usageLog: this._usageLog,
            });
            return true;
        } catch (error) {
            logError(error, 'Failed to save local memory database');
            return false;
        }
    }
}
