function trimmedLength(text) {
    const str = typeof text === 'string' ? text : String(text ?? '');
    let start = 0;
    let end = str.length;

    while (start < end && str.charCodeAt(start) <= 32)
        start++;
    if (start < end && str.charCodeAt(start) > 127 && /\s/.test(str[start]))
        return str.trim().length;

    while (end > start && str.charCodeAt(end - 1) <= 32)
        end--;
    if (end > start && str.charCodeAt(end - 1) > 127 && /\s/.test(str[end - 1]))
        return str.trim().length;

    return end - start;
}

export function estimateTokenCount(text) {
    const len = trimmedLength(text);

    if (len === 0)
        return 0;

    return Math.max(1, Math.ceil(len / 4));
}

export function estimateConversationUsage(messages) {
    const safeMessages = Array.isArray(messages) ? messages : [];
    let characters = 0;
    let tokens = 0;

    for (let i = 0; i < safeMessages.length; i++) {
        const content = safeMessages[i]?.content;
        const text = typeof content === 'string' ? content : String(content ?? '');
        characters += text.length;
        const tLen = trimmedLength(text);
        if (tLen > 0)
            tokens += Math.max(1, Math.ceil(tLen / 4));
    }

    return {
        characters,
        messages: safeMessages.length,
        tokens,
    };
}

function tokenCount(value) {
    const count = Number(value);

    return Number.isFinite(count) && count >= 0 ? Math.round(count) : 0;
}

function tokenInputBreakdown(usage) {
    const inputTokens = tokenCount(usage?.inputTokens);
    const hasSeparateCacheCounts = Number.isFinite(usage?.cacheCreationInputTokens)
        || Number.isFinite(usage?.cacheReadInputTokens);

    if (hasSeparateCacheCounts) {
        const cacheCreationTokens = tokenCount(usage.cacheCreationInputTokens);
        const cacheReadTokens = tokenCount(usage.cacheReadInputTokens);

        return {
            inputTokens: inputTokens + cacheCreationTokens + cacheReadTokens,
            cachedInputTokens: cacheReadTokens,
        };
    }

    return {
        inputTokens,
        cachedInputTokens: Math.min(inputTokens, tokenCount(usage?.cachedInputTokens)),
    };
}

function hasToolResult(toolCall) {
    return String(toolCall?.status ?? 'completed').toLowerCase() !== 'running';
}

function summarizeTokenUsage(usage) {
    const input = tokenInputBreakdown(usage);
    const inputTokens = input.inputTokens;
    const cachedInputTokens = Math.min(inputTokens, input.cachedInputTokens);
    const outputTokens = tokenCount(usage?.outputTokens);

    return {
        inputTokens,
        cachedInputTokens,
        uncachedInputTokens: inputTokens - cachedInputTokens,
        outputTokens,
        totalTokens: Math.max(
            inputTokens + outputTokens,
            tokenCount(usage?.totalTokens),
        ),
    };
}

export function summarizeConversationStatistics(messages) {
    const safeMessages = Array.isArray(messages) ? messages : [];
    const statistics = {
        totalMessages: safeMessages.length,
        userMessages: 0,
        assistantMessages: 0,
        toolCalls: 0,
        toolResults: 0,
        inputTokens: 0,
        cachedInputTokens: 0,
        uncachedInputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
    };

    for (let i = 0; i < safeMessages.length; i++) {
        const message = safeMessages[i];
        const role = message?.role;
        if (role === 'user')
            statistics.userMessages += 1;
        else if (role === 'assistant')
            statistics.assistantMessages += 1;

        if (message?.toolCall) {
            statistics.toolCalls += 1;

            if (hasToolResult(message.toolCall))
                statistics.toolResults += 1;
        }

        const usage = message?.usage;
        if (!usage)
            continue;

        const parsed = summarizeTokenUsage(usage);
        statistics.inputTokens += parsed.inputTokens;
        statistics.cachedInputTokens += parsed.cachedInputTokens;
        statistics.outputTokens += parsed.outputTokens;
        statistics.totalTokens += parsed.totalTokens;
    }

    statistics.cachedInputTokens = Math.min(
        statistics.inputTokens,
        statistics.cachedInputTokens,
    );
    statistics.uncachedInputTokens = statistics.inputTokens - statistics.cachedInputTokens;
    return statistics;
}

function localDayTimestamp(value) {
    const date = value instanceof Date ? value : new Date(value);

    if (!Number.isFinite(date.getTime()))
        return null;

    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function localDayKey(timestamp) {
    const date = new Date(timestamp);
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
    ].join('-');
}

export function summarizeUsageDashboard(conversations, options = {}) {
    const dashboard = createUsageDashboardAccumulator(options);
    for (const conversation of Array.isArray(conversations) ? conversations : [])
        dashboard.add(conversation, conversation?.messages);

    return dashboard.finish();
}

export function createUsageDashboardAccumulator(options = {}) {
    const days = Math.max(1, Math.round(Number(options.days) || 30));
    const today = localDayTimestamp(options.now ?? new Date()) ?? localDayTimestamp(new Date());
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - (days - 1));
    // Precompute exact local midnight boundaries (handling DST transitions)
    // so per-message day lookup avoids allocating Date objects or strings.
    const dayStarts = new Float64Array(days + 1);
    const daily = new Array(days);
    for (let index = 0; index <= days; index++) {
        const date = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + index);
        const ts = date.getTime();
        dayStarts[index] = ts;
        if (index < days) {
            daily[index] = {
                date: localDayKey(ts),
                totalTokens: 0,
            };
        }
    }

    const rangeStart = dayStarts[0];
    const rangeEnd = dayStarts[days];
    const breakdownByIdentity = new Map();
    const conversationIds = new Set();
    const summary = {
        days,
        startDate: daily[0].date,
        endDate: daily[days - 1].date,
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        totalMessages: 0,
        assistantMessages: 0,
        reportedMessages: 0,
        estimatedMessages: 0,
        conversationCount: 0,
        providerCount: 0,
        modelCount: 0,
        daily,
        breakdown: [],
    };

    function add(conversation, messages) {
        if (!Array.isArray(messages) || messages.length === 0)
            return;

        const convId = String(conversation?.id ?? '');
        const convProviderId = String(conversation?.providerId ?? '').trim() || 'unknown';
        const convModelId = String(conversation?.modelId ?? '').trim() || 'unknown';
        const convUpdatedRaw = conversation?.updatedAt;
        let convUpdatedMs = NaN;
        let convUpdatedParsed = false;
        let lastRawTs = null;
        let lastDayIndex = -1;

        for (let i = 0; i < messages.length; i++) {
            const message = messages[i];
            const usage = message?.usage;
            const rawTs = usage?.createdAt ?? message?.createdAt ?? convUpdatedRaw;

            let dayIndex;
            if (rawTs === lastRawTs && lastRawTs !== null) {
                dayIndex = lastDayIndex;
            } else {
                let ms;
                if (rawTs instanceof Date) {
                    ms = rawTs.getTime();
                } else if (typeof rawTs === 'number') {
                    ms = rawTs;
                } else if (rawTs === convUpdatedRaw && convUpdatedParsed) {
                    ms = convUpdatedMs;
                } else {
                    ms = Date.parse(rawTs);
                    if (rawTs === convUpdatedRaw) {
                        convUpdatedMs = ms;
                        convUpdatedParsed = true;
                    }
                }

                if (!Number.isFinite(ms) || ms < rangeStart || ms >= rangeEnd) {
                    lastRawTs = rawTs;
                    lastDayIndex = -1;
                    continue;
                }

                dayIndex = Math.floor((ms - rangeStart) / 86_400_000);
                if (dayIndex >= days)
                    dayIndex = days - 1;
                while (dayIndex > 0 && ms < dayStarts[dayIndex])
                    dayIndex--;
                while (dayIndex + 1 < days && ms >= dayStarts[dayIndex + 1])
                    dayIndex++;

                lastRawTs = rawTs;
                lastDayIndex = dayIndex;
            }

            if (dayIndex < 0)
                continue;

            summary.totalMessages += 1;
            conversationIds.add(convId);

            const isAssistant = message?.role === 'assistant';
            if (isAssistant)
                summary.assistantMessages += 1;

            if (!usage)
                continue;

            const rawInput = tokenCount(usage.inputTokens);
            const hasSeparateCache = Number.isFinite(usage.cacheCreationInputTokens)
                || Number.isFinite(usage.cacheReadInputTokens);
            let inputTokens;
            let cachedInputTokens;
            if (hasSeparateCache) {
                const cacheCreation = tokenCount(usage.cacheCreationInputTokens);
                const cacheRead = tokenCount(usage.cacheReadInputTokens);
                inputTokens = rawInput + cacheCreation + cacheRead;
                cachedInputTokens = Math.min(inputTokens, cacheRead);
            } else {
                inputTokens = rawInput;
                cachedInputTokens = Math.min(inputTokens, tokenCount(usage.cachedInputTokens));
            }
            const outputTokens = tokenCount(usage.outputTokens);
            const totalTokens = Math.max(inputTokens + outputTokens, tokenCount(usage.totalTokens));

            const providerId = usage.providerId
                ? (String(usage.providerId).trim() || 'unknown')
                : convProviderId;
            const modelId = usage.modelId
                ? (String(usage.modelId).trim() || 'unknown')
                : convModelId;
            const identityKey = `${providerId}\u0000${modelId}`;
            let breakdownEntry = breakdownByIdentity.get(identityKey);

            if (!breakdownEntry) {
                breakdownEntry = {
                    providerId,
                    modelId,
                    inputTokens: 0,
                    outputTokens: 0,
                    totalTokens: 0,
                };
                breakdownByIdentity.set(identityKey, breakdownEntry);
            }

            if (isAssistant)
                summary.reportedMessages += 1;
            if (usage.estimated)
                summary.estimatedMessages += 1;

            summary.inputTokens += inputTokens;
            summary.cachedInputTokens += cachedInputTokens;
            summary.outputTokens += outputTokens;
            summary.totalTokens += totalTokens;
            daily[dayIndex].totalTokens += totalTokens;
            breakdownEntry.inputTokens += inputTokens;
            breakdownEntry.outputTokens += outputTokens;
            breakdownEntry.totalTokens += totalTokens;
        }
    }

    function finish() {
        summary.uncachedInputTokens = summary.inputTokens - summary.cachedInputTokens;
        summary.conversationCount = conversationIds.size;
        summary.breakdown = [...breakdownByIdentity.values()].sort((left, right) => (
            right.totalTokens - left.totalTokens
            || left.providerId.localeCompare(right.providerId)
            || left.modelId.localeCompare(right.modelId)
        ));
        summary.providerCount = new Set(
            summary.breakdown.map((entry) => entry.providerId),
        ).size;
        summary.modelCount = summary.breakdown.length;
        return summary;
    }

    return { add, finish };
}
