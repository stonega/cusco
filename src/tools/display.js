import { normalizeArtifacts } from '../chat/artifacts.js';
import { collapseTerminalProgress, redactSensitiveText, toolResultStatus } from './tools.js';

const TOOL_DISPLAY_PRESETS = {
    read_latest_email: {
        label: 'Read latest Gmail message',
        actions: {
            running: 'Reading latest email',
            completed: 'Read latest email',
            failed: 'Latest email read failed',
            cancelled: 'Latest email read stopped',
        },
    },
    search_emails: {
        label: 'Search Gmail',
        actions: {
            running: 'Searching Gmail',
            completed: 'Searched Gmail',
            failed: 'Gmail search failed',
            cancelled: 'Gmail search stopped',
        },
    },
    search_email_ids: {
        label: 'Search Gmail message IDs',
        actions: {
            running: 'Searching Gmail',
            completed: 'Searched Gmail',
            failed: 'Gmail search failed',
            cancelled: 'Gmail search stopped',
        },
    },
    batch_read_email: {
        label: 'Read Gmail messages',
        actions: {
            running: 'Reading emails',
            completed: 'Read emails',
            failed: 'Email read failed',
            cancelled: 'Email read stopped',
        },
    },
    read_email_thread: {
        label: 'Read Gmail thread',
        actions: {
            running: 'Reading email thread',
            completed: 'Read email thread',
            failed: 'Email thread read failed',
            cancelled: 'Email thread read stopped',
        },
    },
    bash: {
        label: 'Bash',
        actions: {
            running: 'Running command',
            completed: 'Ran command',
            failed: 'Command failed',
            cancelled: 'Command stopped',
        },
    },
    file_list: {
        label: 'File List',
        actions: {
            running: 'Listing files',
            completed: 'Listed files',
            failed: 'File listing failed',
            cancelled: 'File listing stopped',
        },
    },
    file_read: {
        label: 'File Read',
        actions: {
            running: 'Reading file',
            completed: 'Read file',
            failed: 'File read failed',
            cancelled: 'File read stopped',
        },
    },
    search: {
        label: 'Web Search',
        actions: {
            running: 'Searching web',
            completed: 'Searched web',
            failed: 'Search failed',
            cancelled: 'Search stopped',
        },
    },
    x_search: {
        label: 'X Search',
        actions: {
            running: 'Searching X',
            completed: 'Searched X',
            failed: 'X search failed',
            cancelled: 'X search stopped',
        },
    },
    google_maps: {
        label: 'Google Maps',
        actions: {
            running: 'Looking up places',
            completed: 'Looked up places',
            failed: 'Maps lookup failed',
            cancelled: 'Maps lookup stopped',
        },
    },
    url_context: {
        label: 'URL Context',
        actions: {
            running: 'Reading URLs',
            completed: 'Read URLs',
            failed: 'URL reading failed',
            cancelled: 'URL reading stopped',
        },
    },
    calc: {
        label: 'Calculator',
        actions: {
            running: 'Calculating',
            completed: 'Calculated',
            failed: 'Calculation failed',
            cancelled: 'Calculation stopped',
        },
    },
    data: {
        label: 'Structured Data',
        actions: {
            running: 'Summarizing data',
            completed: 'Summarized data',
            failed: 'Data summary failed',
            cancelled: 'Data summary stopped',
        },
    },
    image_gen: {
        label: 'Image Generation',
        actions: {
            running: 'Generating image',
            completed: 'Generated image',
            failed: 'Image generation failed',
            cancelled: 'Image generation stopped',
        },
    },
    ask_user: {
        label: 'Ask User',
        actions: {
            running: 'Waiting for answer',
            completed: 'Asked user',
            failed: 'Question failed',
            cancelled: 'Question stopped',
        },
    },
};

const FALLBACK_DISPLAY = {
    label: 'Tool',
    actions: {
        running: 'Running tool',
        completed: 'Tool result',
        failed: 'Tool failed',
        cancelled: 'Tool stopped',
    },
};

export const TOOL_OUTPUT_PREVIEW_MAX_LINES = 3;
export const TOOL_OUTPUT_PREVIEW_MAX_CHARS = 12000;

function normalizeStatus(status) {
    if (status === 'running' || status === 'failed' || status === 'cancelled')
        return status;

    return 'completed';
}

function normalizeString(value, fallback = '') {
    const text = String(value ?? '').trim();
    return text || fallback;
}

function toolName(toolCall) {
    return normalizeString(toolCall?.name);
}

function toolPreset(name) {
    return TOOL_DISPLAY_PRESETS[name] ?? FALLBACK_DISPLAY;
}

function askUserQuestion(toolCall) {
    const firstQuestion = Array.isArray(toolCall?.questions) ? toolCall.questions[0] : null;

    if (firstQuestion?.question)
        return normalizeString(firstQuestion.question);

    try {
        const parsed = JSON.parse(String(toolCall?.input ?? ''));
        const question = Array.isArray(parsed?.questions) ? parsed.questions[0] : parsed;

        return normalizeString(question?.question, normalizeString(question?.prompt));
    } catch (_error) {
        return '';
    }
}

function statusLabel(status) {
    if (status === 'running')
        return 'running';

    if (status === 'failed')
        return 'failed';

    if (status === 'cancelled')
        return 'cancelled';

    return 'done';
}

function targetForTool(name, toolCall) {
    if (name === 'bash')
        return normalizeString(toolCall?.command, normalizeString(toolCall?.input));

    if (name === 'file_list' || name === 'file_read')
        return normalizeString(toolCall?.path, normalizeString(toolCall?.input));

    if (name === 'search' || name === 'x_search' || name === 'google_maps' || name === 'url_context')
        return normalizeString(toolCall?.query, normalizeString(toolCall?.input));

    if (name === 'image_gen')
        return normalizeString(toolCall?.prompt, normalizeString(toolCall?.input));

    if (name === 'ask_user')
        return askUserQuestion(toolCall) || 'Waiting for your response';

    return normalizeString(toolCall?.target, normalizeString(toolCall?.input));
}

function detailForTool(name, toolCall) {
    if (name === 'bash') {
        if (toolCall?.exitStatus !== undefined && toolCall?.exitStatus !== null) {
            const suffixes = [
                toolCall.timedOut
                    ? (toolCall.timeoutSeconds ? `timed out after ${toolCall.timeoutSeconds}s` : 'timed out')
                    : '',
                toolCall.cancelled ? 'cancelled' : '',
            ].filter(Boolean);

            return `exit ${toolCall.exitStatus}${suffixes.length ? ` (${suffixes.join(', ')})` : ''}`;
        }

        return '';
    }

    if (name === 'file_read' && toolCall?.size !== undefined && toolCall?.size !== null)
        return `${toolCall.size} bytes${toolCall.truncated ? ' (truncated)' : ''}`;

    if (['search', 'x_search', 'google_maps', 'url_context'].includes(name)
        && Array.isArray(toolCall?.results)) {
        const resultCount = `${toolCall.results.length} result${toolCall.results.length === 1 ? '' : 's'}`;
        const provider = normalizeString(toolCall?.providerName, normalizeString(toolCall?.providerId));

        return [resultCount, provider].filter(Boolean).join(' · ');
    }

    if (name === 'image_gen')
        return normalizeString(toolCall?.detail, [
            normalizeString(toolCall?.providerName, normalizeString(toolCall?.providerId)),
            normalizeString(toolCall?.modelId),
        ].filter(Boolean).join(' · '));

    return normalizeString(toolCall?.detail);
}

export function latestOutputLines(text, maxLines = TOOL_OUTPUT_PREVIEW_MAX_LINES) {
    const lineLimit = Math.max(1, Math.round(maxLines));
    const lines = collapseTerminalProgress(String(text ?? '')).split('\n');
    return lines.slice(-lineLimit).join('\n');
}

export function appendToolOutputPreview(current, chunk, maxChars = TOOL_OUTPUT_PREVIEW_MAX_CHARS) {
    const combined = redactSensitiveText(`${String(current ?? '')}${String(chunk ?? '')}`);

    if (combined.length <= maxChars)
        return combined;

    return combined.slice(combined.length - maxChars);
}

export function getToolOutputPreview(toolCall) {
    if (toolCall?.name !== 'bash')
        return '';

    const preview = normalizeString(toolCall.outputPreview);

    if (preview)
        return preview;

    return [
        normalizeString(toolCall.stdout),
        normalizeString(toolCall.stderr),
    ].filter(Boolean).join('\n');
}

export function normalizeToolCallDisplay(toolCall = {}) {
    const name = toolName(toolCall);
    const preset = toolPreset(name);
    const status = normalizeStatus(toolCall.status);
    const label = normalizeString(toolCall.label, preset.label);
    const target = targetForTool(name, toolCall);

    return {
        name,
        label,
        status,
        statusLabel: statusLabel(status),
        action: preset.actions[status] ?? FALLBACK_DISPLAY.actions[status],
        target,
        detail: detailForTool(name, toolCall),
        command: name === 'bash' ? target : '',
        outputPreview: getToolOutputPreview(toolCall),
        isBash: name === 'bash',
    };
}

export function toolCallBelongsToFollowingAssistant(toolCall = {}) {
    return Boolean(toolName(toolCall)) && !Boolean(toolCall?.agentMode);
}

export function queueAssistantReasoningMessage(pendingEntries, message) {
    if (!Array.isArray(pendingEntries))
        return null;

    const entry = {
        kind: 'reasoning',
        message,
        embeddedView: null,
    };
    pendingEntries.push(entry);

    return {
        update_reasoning_message(nextMessage) {
            entry.message = nextMessage;
            entry.embeddedView?.update_reasoning_message?.(nextMessage);
        },
    };
}

export function attachAssistantActivityToAssistant(pendingEntries, assistantView) {
    if (!Array.isArray(pendingEntries)
        || pendingEntries.length === 0) {
        return 0;
    }

    const entries = pendingEntries.splice(0);
    let attachedCount = 0;

    for (const entry of entries) {
        const appendActivity = entry.kind === 'reasoning'
            ? assistantView?.append_reasoning_segment
            : assistantView?.append_tool_result;

        if (typeof appendActivity !== 'function') {
            pendingEntries.push(entry);
            continue;
        }

        const embeddedView = appendActivity.call(assistantView, entry.message);

        if (!embeddedView) {
            pendingEntries.push(entry);
            continue;
        }

        entry.embeddedView = embeddedView;
        entry.view?.remove?.();
        attachedCount += 1;
    }

    return attachedCount;
}

export function createToolCallFromRequest(request, options = {}) {
    const status = normalizeStatus(options.status ?? 'running');

    return {
        name: normalizeString(request?.name),
        label: normalizeString(request?.label, toolPreset(request?.name).label),
        input: redactSensitiveText(request?.input),
        output: '',
        outputPreview: '',
        results: [],
        artifacts: [],
        status,
        agentMode: Boolean(options.agentMode),
        createdAt: options.createdAt ?? new Date().toISOString(),
    };
}

export function createToolCallFromResult(result, options = {}) {
    const status = normalizeStatus(options.status ?? toolResultStatus(result));
    const base = createToolCallFromRequest(result, {
        status,
        agentMode: options.agentMode,
        createdAt: options.createdAt ?? result?.createdAt,
    });

    return {
        ...base,
        output: redactSensitiveText(result?.output),
        outputPreview: redactSensitiveText(options.outputPreview ?? result?.outputPreview),
        results: Array.isArray(result?.results) ? result.results : [],
        artifacts: normalizeArtifacts(result?.artifacts),
        path: result?.path ?? '',
        query: result?.query ?? '',
        command: redactSensitiveText(result?.command),
        stdout: redactSensitiveText(result?.stdout),
        stderr: redactSensitiveText(result?.stderr),
        stdoutTruncated: Boolean(result?.stdoutTruncated),
        stderrTruncated: Boolean(result?.stderrTruncated),
        exitStatus: result?.exitStatus ?? null,
        timeoutSeconds: result?.timeoutSeconds ?? null,
        timedOut: Boolean(result?.timedOut),
        cancelled: Boolean(result?.cancelled),
        size: result?.size ?? null,
        truncated: Boolean(result?.truncated),
        prompt: result?.prompt ?? '',
        providerId: result?.providerId ?? '',
        providerName: result?.providerName ?? '',
        modelId: result?.modelId ?? '',
        modelName: result?.modelName ?? '',
        imagePath: result?.imagePath ?? '',
        mimeType: result?.mimeType ?? '',
        detail: result?.detail ?? '',
        questions: Array.isArray(result?.questions) ? result.questions : [],
        answers: result?.answers ?? null,
        completedAt: options.completedAt ?? new Date().toISOString(),
    };
}

export function createToolCallFromFailure(request, reason, options = {}) {
    return {
        ...createToolCallFromRequest(request, {
            status: options.status ?? 'failed',
            agentMode: options.agentMode,
            createdAt: options.createdAt,
        }),
        output: String(reason ?? ''),
        outputPreview: String(options.outputPreview ?? ''),
        completedAt: options.completedAt ?? new Date().toISOString(),
    };
}
