import GLib from 'gi://GLib?version=2.0';
import { mathTokenAt } from './math.js';

const MARKUP_SPECIAL_RE = /[&<>"'\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const MARKUP_CONTROL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const MARKUP_ENTITY_RE = /[&<>"']/g;
const MARKUP_ENTITIES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
};
const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const TASK_RE = /^(\s*)[-*+]\s+\[([ xX])\](?:\s+(.*))?$/;
const BULLET_RE = /^\s*[-*]\s+(.+)$/;
const NUMBERED_RE = /^\s*(\d+)\.\s+(.+)$/;
const QUOTE_RE = /^\s*>\s+(.+)$/;
const OPENING_FENCE_RE = /^```([\w#+.-]*)\s*$/;
const DIVIDER_RE = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/;
const TABLE_ALIGN_RE = /^:?-{3,}:?$/;
const BARE_BLOCK_PREFIX_RE = /^ {0,3}(?:#{1,6}|>|[-+*]|\d+\.?)\s*$/u;
const BARE_TASK_PREFIX_RE = /^ {0,3}[-+*]\s+\[[ xX]?\]?\s*$/u;
const DISPLAY_MATH_START_RE = /^ {0,3}(?:\$\$|\\\[)/;

function escapeMarkup(value) {
    const text = typeof value === 'string' ? value : String(value ?? '');
    if (!text || !MARKUP_SPECIAL_RE.test(text))
        return text;
    if (MARKUP_CONTROL_RE.test(text))
        return GLib.markup_escape_text(text, -1);
    return text.replace(MARKUP_ENTITY_RE, (ch) => MARKUP_ENTITIES[ch]);
}

export function utf8ByteLength(value) {
    const text = typeof value === 'string' ? value : String(value ?? '');
    const len = text.length;
    let bytes = 0;

    for (let i = 0; i < len; i++) {
        const code = text.charCodeAt(i);
        if (code < 0x80) {
            bytes += 1;
        } else if (code < 0x800) {
            bytes += 2;
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                bytes += 4;
                i++;
            } else {
                bytes += 3;
            }
        } else {
            bytes += 3;
        }
    }

    return bytes;
}

function trimBlankLines(lines) {
    let start = 0;
    let end = lines.length;

    while (start < end && lines[start].trim() === '')
        start++;

    while (end > start && lines[end - 1].trim() === '')
        end--;

    return lines.slice(start, end);
}

function hasUnescapedTrailingPipe(text) {
    if (!text.endsWith('|'))
        return false;

    let backslashCount = 0;

    for (let index = text.length - 2; index >= 0 && text.charCodeAt(index) === 92; index--)
        backslashCount++;

    return (backslashCount & 1) === 0;
}

function splitTableRow(line) {
    let text = String(line ?? '').trim();

    if (!text.includes('|'))
        return null;

    if (text.startsWith('|'))
        text = text.slice(1);

    if (hasUnescapedTrailingPipe(text))
        text = text.slice(0, -1);

    const cells = [];
    let cell = '';
    const len = text.length;

    for (let index = 0; index < len; index++) {
        const code = text.charCodeAt(index);
        if (code === 36 || code === 92) {
            const math = mathTokenAt(text, index);
            if (math) {
                cell += math.raw;
                index = math.nextIndex - 1;
                continue;
            }
        }

        if (code === 92 && index + 1 < len && text.charCodeAt(index + 1) === 124) {
            cell += '|';
            index++;
            continue;
        }

        if (code === 124) {
            cells.push(cell.trim());
            cell = '';
            continue;
        }

        cell += text[index];
    }

    cells.push(cell.trim());

    if (cells.length < 2)
        return null;

    return cells;
}

function parseTableAlignment(cell) {
    const marker = cell.replace(/\s+/g, '');

    if (!TABLE_ALIGN_RE.test(marker))
        return null;

    if (marker.startsWith(':') && marker.endsWith(':'))
        return 'center';

    if (marker.endsWith(':'))
        return 'right';

    return 'left';
}

function parseTableSeparator(line) {
    const cells = splitTableRow(line);

    if (!cells)
        return null;

    const alignments = new Array(cells.length);
    for (let i = 0; i < cells.length; i++) {
        const alignment = parseTableAlignment(cells[i]);
        if (alignment === null)
            return null;
        alignments[i] = alignment;
    }

    return alignments;
}

function normalizeTableCells(cells, columnCount) {
    const normalized = new Array(columnCount);

    for (let index = 0; index < columnCount; index++)
        normalized[index] = cells[index] ?? '';

    return normalized;
}

function parseMarkdownTable(lines, startIndex) {
    const firstLine = lines[startIndex];
    if (!firstLine || !firstLine.includes('|'))
        return null;

    const secondLine = lines[startIndex + 1];
    if (!secondLine || !secondLine.includes('-') || !secondLine.includes('|'))
        return null;

    const headers = splitTableRow(firstLine);
    const alignments = parseTableSeparator(secondLine);

    if (!headers || !alignments || headers.length !== alignments.length)
        return null;

    const rows = [];
    let index = startIndex + 2;

    while (index < lines.length) {
        const cells = splitTableRow(lines[index]);

        if (!cells)
            break;

        rows.push(normalizeTableCells(cells, headers.length));
        index++;
    }

    return {
        block: {
            type: 'table',
            headers: normalizeTableCells(headers, headers.length),
            alignments,
            rows,
        },
        nextIndex: index,
    };
}

function isMarkdownDivider(line) {
    if (!line || line.length < 3)
        return false;
    let i = 0;
    while (i < 3 && i < line.length && line.charCodeAt(i) === 32)
        i++;
    const code = i < line.length ? line.charCodeAt(i) : 0;
    if (code !== 42 && code !== 95 && code !== 45) // * _ -
        return false;
    return DIVIDER_RE.test(line);
}

function normalizeLinkTarget(target) {
    const value = String(target ?? '');

    if (!value.startsWith('/') || value.startsWith('//'))
        return value;

    try {
        return GLib.filename_to_uri(value, null);
    } catch {
        return value;
    }
}

function matchOpeningFence(line) {
    if (!line || line.charCodeAt(0) !== 96 || line.length < 3)
        return null;
    if (line.charCodeAt(1) !== 96 || line.charCodeAt(2) !== 96)
        return null;
    return OPENING_FENCE_RE.exec(line);
}

export function parseMarkdownBlocks(markdown, options = {}) {
    const raw = typeof markdown === 'string' ? markdown : String(markdown ?? '');
    const normalized = raw.includes('\r') ? raw.replace(/\r\n/g, '\n') : raw;
    const lines = normalized.split('\n');
    const blocks = [];
    let paragraphLines = [];
    let codeLines = [];
    let codeLanguage = '';
    let inCodeBlock = false;
    const splitMath = options.splitMath !== false;

    const flushParagraph = () => {
        if (paragraphLines.length === 0)
            return;
        const trimmedLines = trimBlankLines(paragraphLines);

        if (trimmedLines.length > 0)
            blocks.push({ type: 'markdown', content: trimmedLines.join('\n') });

        paragraphLines = [];
    };

    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];

        if (!inCodeBlock) {
            const openingFence = matchOpeningFence(line);
            if (openingFence) {
                flushParagraph();
                inCodeBlock = true;
                codeLanguage = openingFence[1] ?? '';
                codeLines = [];
                continue;
            }
        } else if (line.trim() === '```') {
            blocks.push({
                type: 'code',
                language: codeLanguage,
                content: codeLines.join('\n'),
            });
            inCodeBlock = false;
            codeLanguage = '';
            codeLines = [];
            continue;
        }

        if (inCodeBlock) {
            codeLines.push(line);
        } else {
            if (splitMath && DISPLAY_MATH_START_RE.test(line)) {
                const remaining = lines.slice(index).join('\n').trimStart();
                const math = mathTokenAt(remaining, 0);
                if (math?.display) {
                    flushParagraph();
                    blocks.push({ type: 'math', content: math.raw });
                    const lineCount = math.raw.split('\n').length;
                    index += lineCount - 1;
                    const tailEnd = remaining.indexOf('\n', math.nextIndex);
                    const tail = tailEnd < 0
                        ? remaining.slice(math.nextIndex)
                        : remaining.slice(math.nextIndex, tailEnd);
                    if (tail.trim())
                        paragraphLines.push(tail);
                    continue;
                }
            }

            const table = parseMarkdownTable(lines, index);
            if (table) {
                flushParagraph();
                blocks.push(table.block);
                index = table.nextIndex - 1;
                continue;
            }

            if (isMarkdownDivider(line)) {
                flushParagraph();
                blocks.push({ type: 'divider' });
                continue;
            }

            paragraphLines.push(line);
        }
    }

    if (inCodeBlock) {
        blocks.push({
            type: 'code',
            language: codeLanguage,
            content: codeLines.join('\n'),
        });
    } else {
        flushParagraph();
    }

    if (blocks.length === 0)
        blocks.push({ type: 'markdown', content: '' });

    let hasMath = false;
    let hasCode = false;
    for (let i = 0; i < blocks.length; i++) {
        const type = blocks[i].type;
        if (type === 'math')
            hasMath = true;
        else if (type === 'code')
            hasCode = true;
    }

    if (hasMath && hasCode) {
        // Saved artifacts refer to block positions from before math was split out.
        const sourceIndices = parseMarkdownBlocks(normalized, { splitMath: false })
            .flatMap((block, idx) => (block.type === 'code' ? [idx] : []));
        let codeIndex = 0;
        for (const block of blocks) {
            if (block.type === 'code')
                block.sourceBlockIndex = sourceIndices[codeIndex++];
        }
    }

    return blocks;
}

function isWhitespaceCode(source, index) {
    if (index < 0 || index >= source.length)
        return false;
    const code = source.charCodeAt(index);
    if (code < 128)
        return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11;
    return /\s/.test(source[index]);
}

function streamingMarkdownState(markdown) {
    const source = typeof markdown === 'string' ? markdown : String(markdown ?? '');
    const len = source.length;
    let inCodeBlock = false;
    let inInlineCode = false;
    let boldOpen = false;
    let emphasisOpen = false;
    let lastOpenBracket = -1;
    let lastCloseBracket = -1;
    let lastLinkStart = -1;
    let lastLinkEnd = -1;
    let linkTargetHasContent = false;
    let mathEnd = 0;

    for (let lineStart = 0; lineStart <= len;) {
        const newlineIndex = source.indexOf('\n', lineStart);
        const lineEnd = newlineIndex < 0 ? len : newlineIndex;

        if (!inCodeBlock && lineStart >= mathEnd
            && lineEnd - lineStart >= 3
            && source.charCodeAt(lineStart) === 96
            && source.charCodeAt(lineStart + 1) === 96
            && source.charCodeAt(lineStart + 2) === 96
            && OPENING_FENCE_RE.test(source.slice(lineStart, lineEnd))) {
            inCodeBlock = true;
        } else if (inCodeBlock && source.slice(lineStart, lineEnd).trim() === '```') {
            inCodeBlock = false;
        } else if (!inCodeBlock) {
            let backslashRun = 0;
            const scanStart = lineStart >= mathEnd ? lineStart : mathEnd;

            for (let index = scanStart; index < lineEnd; index++) {
                const code = source.charCodeAt(index);

                if (!inInlineCode && (code === 36 || code === 92)) {
                    const math = mathTokenAt(source, index, { incomplete: true });
                    if (math) {
                        if (!math.complete)
                            return { inMath: true };
                        // Display formulas can span lines. Resume scanning after them.
                        mathEnd = math.nextIndex;
                        index = math.nextIndex - 1;
                        backslashRun = 0;
                        continue;
                    }
                }

                if (code === 92) { // \
                    backslashRun++;
                    continue;
                }

                const escaped = (backslashRun & 1) === 1;
                backslashRun = 0;

                if (code === 96 && !escaped) { // `
                    inInlineCode = !inInlineCode;
                    continue;
                }

                if (inInlineCode || escaped)
                    continue;

                if (code === 91) { // [
                    lastOpenBracket = index;
                } else if (code === 93) { // ]
                    lastCloseBracket = index;

                    if (index + 1 < len && source.charCodeAt(index + 1) === 40 && lastOpenBracket >= 0) {
                        lastLinkStart = index;
                        linkTargetHasContent = false;
                    }
                } else if (code === 41) { // )
                    lastLinkEnd = index;
                } else if (lastLinkStart > lastLinkEnd
                    && index > lastLinkStart + 1
                    && !isWhitespaceCode(source, index)) {
                    linkTargetHasContent = true;
                }

                if (code !== 42) // *
                    continue;

                if (index + 1 < len && source.charCodeAt(index + 1) === 42) {
                    boldOpen = !boldOpen;
                    index++;
                    continue;
                }

                const hasNonWsNext = index + 1 < len && !isWhitespaceCode(source, index + 1);
                const hasNonWsPrev = index > 0 && !isWhitespaceCode(source, index - 1);

                if (hasNonWsNext || hasNonWsPrev)
                    emphasisOpen = !emphasisOpen;
            }
        }

        if (newlineIndex < 0)
            break;

        lineStart = newlineIndex + 1;
    }

    return {
        boldOpen,
        emphasisOpen,
        inCodeBlock,
        inInlineCode,
        incompleteBracket: lastOpenBracket > lastCloseBracket,
        incompleteLinkTarget: lastLinkStart > lastLinkEnd && !linkTargetHasContent,
        lastOpenBracket,
        linkOpen: lastLinkStart > lastLinkEnd && linkTargetHasContent,
    };
}

function hideIncompleteBlockPrefix(candidate) {
    const lineStart = candidate.lastIndexOf('\n') + 1;
    const line = candidate.slice(lineStart);
    if (!line)
        return candidate;
    const isBareBlockPrefix = BARE_BLOCK_PREFIX_RE.test(line);
    const isBareTaskPrefix = !isBareBlockPrefix && BARE_TASK_PREFIX_RE.test(line);

    return isBareBlockPrefix || isBareTaskPrefix
        ? candidate.slice(0, lineStart)
        : candidate;
}

export function stabilizeStreamingMarkdown(markdown) {
    const source = typeof markdown === 'string' ? markdown : String(markdown ?? '');
    const state = streamingMarkdownState(source);
    if (state.inMath)
        return source;

    // The block parser already renders an unfinished fence as a code block.
    if (state.inCodeBlock)
        return source;

    if (state.inInlineCode) {
        if (source.endsWith('`'))
            return source.slice(0, -1);

        return `${source}\``;
    }

    if (state.incompleteBracket || state.incompleteLinkTarget)
        return hideIncompleteBlockPrefix(source.slice(0, state.lastOpenBracket));

    if (state.linkOpen)
        return `${source})`;

    if (state.boldOpen) {
        if (source.endsWith('**'))
            return hideIncompleteBlockPrefix(source.slice(0, -2));

        if (source.endsWith('*') && !source.endsWith('**'))
            return `${source.slice(0, -1)}**`;

        return `${source}**`;
    }

    if (state.emphasisOpen) {
        if (source.endsWith('*'))
            return source.slice(0, -1);

        return `${source}*`;
    }

    if (source.endsWith('*'))
        return source.slice(0, -1);

    return hideIncompleteBlockPrefix(source);
}

export function inlineMarkdownToPangoMarkup(text) {
    return inlineMarkdownToPangoRenderModel(text).markup;
}

function createRenderBuilder() {
    return {
        markupParts: [],
        plainParts: [],
        byteOffset: 0,
        excludedAnimationRanges: [],
        mathRanges: [],
    };
}

function finishRenderBuilder(builder) {
    return {
        markup: builder.markupParts.join(''),
        plainText: builder.plainParts.join(''),
        excludedAnimationRanges: builder.excludedAnimationRanges,
        mathRanges: builder.mathRanges,
    };
}

function pushLiteral(builder, text, preEscapedMarkup = null) {
    if (!text)
        return;
    builder.markupParts.push(preEscapedMarkup ?? escapeMarkup(text));
    builder.plainParts.push(text);
    builder.byteOffset += utf8ByteLength(text);
}

function findInlineCloser(text, fromIndex, endIndex, delimiter, skipMath) {
    const delimLen = delimiter.length;
    const firstCode = delimiter.charCodeAt(0);
    const secondCode = delimLen > 1 ? delimiter.charCodeAt(1) : 0;

    for (let cursor = fromIndex; cursor < endIndex; cursor++) {
        const code = text.charCodeAt(cursor);
        if (skipMath && (code === 36 || code === 92)) {
            const math = mathTokenAt(text, cursor);
            if (math && math.nextIndex <= endIndex) {
                cursor = math.nextIndex - 1;
                continue;
            }
        }
        if (code === firstCode) {
            if (!secondCode)
                return cursor;
            if (cursor + 1 < endIndex && text.charCodeAt(cursor + 1) === secondCode)
                return cursor;
        }
    }

    return -1;
}

function parseInlineRange(source, startIndex, endIndex, builder) {
    let index = startIndex;
    let plainStart = startIndex;

    const flushPlain = (upTo) => {
        if (upTo > plainStart) {
            pushLiteral(builder, source.slice(plainStart, upTo));
            plainStart = upTo;
        }
    };

    while (index < endIndex) {
        const code = source.charCodeAt(index);

        // Fast-skip ordinary characters without allocations or helper calls.
        if (code !== 36 && code !== 92 && code !== 42 && code !== 96 && code !== 91) {
            index++;
            continue;
        }

        // Math token ($...$, $$...$$, \(...\), \[...\])
        if (code === 36 || code === 92) {
            const math = mathTokenAt(source, index);
            if (math && math.nextIndex <= endIndex) {
                flushPlain(index);
                const rawText = math.raw.includes('\n') ? math.raw.replace(/\n/g, ' ') : math.raw;
                const startByte = builder.byteOffset;
                pushLiteral(builder, rawText);
                const endByte = builder.byteOffset;
                builder.mathRanges.push({
                    start: startByte,
                    end: endByte,
                    tex: math.tex,
                    display: math.display,
                });
                builder.excludedAnimationRanges.push({
                    start: startByte,
                    end: endByte,
                });
                index = math.nextIndex;
                plainStart = index;
                continue;
            }

            if (code === 92 && index + 1 < endIndex) {
                const nextCode = source.charCodeAt(index + 1);
                if (nextCode === 36 || nextCode === 92) {
                    flushPlain(index);
                    const escapedChar = nextCode === 36 ? '$' : '\\';
                    pushLiteral(builder, escapedChar, escapedChar);
                    index += 2;
                    plainStart = index;
                    continue;
                }
            }

            index++;
            continue;
        }

        // Bold (**...**) or italic (*...*)
        if (code === 42) {
            const isBold = index + 1 < endIndex && source.charCodeAt(index + 1) === 42;
            const delimiter = isBold ? '**' : '*';
            const delimLen = isBold ? 2 : 1;
            const closeIndex = findInlineCloser(source, index + delimLen, endIndex, delimiter, true);
            if (closeIndex > index + delimLen) {
                flushPlain(index);
                builder.markupParts.push(isBold ? '<b>' : '<i>');
                parseInlineRange(source, index + delimLen, closeIndex, builder);
                builder.markupParts.push(isBold ? '</b>' : '</i>');
                index = closeIndex + delimLen;
                plainStart = index;
                continue;
            }
            index++;
            continue;
        }

        // Inline code (`...`)
        if (code === 96) {
            const closeIndex = findInlineCloser(source, index + 1, endIndex, '`', false);
            if (closeIndex > index + 1) {
                flushPlain(index);
                const inner = source.slice(index + 1, closeIndex);
                const startByte = builder.byteOffset;
                builder.markupParts.push('<tt>');
                pushLiteral(builder, inner);
                builder.markupParts.push('</tt>');
                const endByte = builder.byteOffset;
                if (endByte > startByte) {
                    builder.excludedAnimationRanges.push({
                        start: startByte,
                        end: endByte,
                    });
                }
                index = closeIndex + 1;
                plainStart = index;
                continue;
            }
            index++;
            continue;
        }

        // Link ([label](url))
        if (code === 91) {
            const labelEnd = source.indexOf(']', index + 1);
            if (labelEnd > index + 1
                && labelEnd + 1 < endIndex
                && source.charCodeAt(labelEnd + 1) === 40) {
                const urlEnd = source.indexOf(')', labelEnd + 2);
                if (urlEnd > labelEnd + 2 && urlEnd < endIndex) {
                    const url = source.slice(labelEnd + 2, urlEnd);
                    flushPlain(index);
                    builder.markupParts.push(`<a href="${escapeMarkup(normalizeLinkTarget(url))}">`);
                    parseInlineRange(source, index + 1, labelEnd, builder);
                    builder.markupParts.push('</a>');
                    index = urlEnd + 1;
                    plainStart = index;
                    continue;
                }
            }
            index++;
            continue;
        }

        index++;
    }

    flushPlain(endIndex);
}

export function inlineMarkdownToPangoRenderModel(text) {
    const source = typeof text === 'string' ? text : String(text ?? '');
    const builder = createRenderBuilder();
    parseInlineRange(source, 0, source.length, builder);
    return finishRenderBuilder(builder);
}

function headingSize(level) {
    if (level <= 1)
        return 'xx-large';

    if (level === 2)
        return 'x-large';

    if (level === 3)
        return 'large';

    return 'medium';
}

function headingLineHeight(level) {
    if (level <= 1)
        return '1.05';

    if (level === 2)
        return '1.08';

    if (level === 3)
        return '1.12';

    return null;
}

function headingText(text) {
    return text.trim().replace(/\s+#+\s*$/, '').trimEnd();
}

function parseLineIntoBuilder(line, builder) {
    if (line.trim() === '')
        return;

    const first = line.charCodeAt(0);

    if (first === 35) { // #
        const heading = HEADING_RE.exec(line);
        if (heading) {
            const level = heading[1].length;
            const lineHeight = headingLineHeight(level);
            const lineHeightAttribute = lineHeight ? ` line_height="${lineHeight}"` : '';
            const content = headingText(heading[2]);
            builder.markupParts.push(
                `<span weight="bold" size="${headingSize(level)}"${lineHeightAttribute}>`,
            );
            parseInlineRange(content, 0, content.length, builder);
            builder.markupParts.push('</span>');
            return;
        }
    }

    // Check task, bullet, numbered list, or blockquote only when line starts with
    // whitespace or a matching block marker.
    if (first === 32 || first === 9 || first === 45 || first === 42 || first === 43
        || first === 62 || (first >= 48 && first <= 57)) {
        const task = TASK_RE.exec(line);
        if (task) {
            const marker = task[2].toLowerCase() === 'x' ? '☑' : '☐';
            const prefix = `${task[1]}${marker} `;
            pushLiteral(builder, prefix, prefix);
            const content = task[3] ?? '';
            parseInlineRange(content, 0, content.length, builder);
            return;
        }

        const bullet = BULLET_RE.exec(line);
        if (bullet) {
            pushLiteral(builder, '• ', '• ');
            parseInlineRange(bullet[1], 0, bullet[1].length, builder);
            return;
        }

        const numbered = NUMBERED_RE.exec(line);
        if (numbered) {
            const prefix = `${numbered[1]}. `;
            pushLiteral(builder, prefix, prefix);
            parseInlineRange(numbered[2], 0, numbered[2].length, builder);
            return;
        }

        const quote = QUOTE_RE.exec(line);
        if (quote) {
            builder.markupParts.push('<i>');
            pushLiteral(builder, '› ', '› ');
            parseInlineRange(quote[1], 0, quote[1].length, builder);
            builder.markupParts.push('</i>');
            return;
        }
    }

    parseInlineRange(line, 0, line.length, builder);
}

export function markdownToPangoRenderModel(markdown) {
    const raw = typeof markdown === 'string' ? markdown : String(markdown ?? '');
    const normalized = raw.includes('\r') ? raw.replace(/\r\n/g, '\n') : raw;
    const builder = createRenderBuilder();
    let lineStart = 0;
    const len = normalized.length;

    while (true) {
        const newlineIndex = normalized.indexOf('\n', lineStart);
        const lineEnd = newlineIndex < 0 ? len : newlineIndex;

        if (lineStart > 0)
            pushLiteral(builder, '\n', '\n');

        if (lineEnd > lineStart)
            parseLineIntoBuilder(normalized.slice(lineStart, lineEnd), builder);

        if (newlineIndex < 0)
            break;

        lineStart = newlineIndex + 1;
    }

    return finishRenderBuilder(builder);
}

export function markdownToPangoMarkup(markdown) {
    return markdownToPangoRenderModel(markdown).markup;
}
