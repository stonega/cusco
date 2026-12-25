function isEscaped(source, index) {
    let backslashes = 0;
    while (index > 0 && source.charCodeAt(--index) === 92)
        backslashes++;
    return (backslashes & 1) === 1;
}

function isAsciiWhitespace(code) {
    return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11;
}

function isWhitespaceAt(source, index) {
    if (index < 0 || index >= source.length)
        return false;
    const code = source.charCodeAt(index);
    if (code < 128)
        return isAsciiWhitespace(code);
    return /\s/.test(source[index]);
}

function isDigitOrDollar(code) {
    return (code >= 48 && code <= 57) || code === 36;
}

export function mathTokenAt(source, index, { incomplete = false } = {}) {
    const len = source.length;
    if (index >= len)
        return null;

    const first = source.charCodeAt(index);
    if (first !== 36 && first !== 92)
        return null;

    let openerLength = 0;
    let display = false;
    let closerFirst = 36;
    let closerSecond = 0;
    let isSingleDollar = false;
    let isParenOpener = false;

    if (first === 36) {
        if (index + 1 < len && source.charCodeAt(index + 1) === 36) {
            openerLength = 2;
            display = true;
            closerFirst = 36;
            closerSecond = 36;
        } else {
            openerLength = 1;
            isSingleDollar = true;
            closerFirst = 36;
        }
    } else {
        const next = index + 1 < len ? source.charCodeAt(index + 1) : 0;
        if (next === 91) { // \[
            openerLength = 2;
            display = true;
            closerFirst = 92;
            closerSecond = 93; // \]
        } else if (next === 40) { // \(
            openerLength = 2;
            isParenOpener = true;
            closerFirst = 92;
            closerSecond = 41; // \)
        } else {
            return null;
        }
    }

    if (isEscaped(source, index))
        return null;

    const start = index + openerLength;
    if (isSingleDollar) {
        if (start >= len || isWhitespaceAt(source, start))
            return null;
        if (index > 0 && isDigitOrDollar(source.charCodeAt(index - 1)))
            return null;
    }

    const closerLength = closerSecond ? 2 : 1;

    for (let end = start; end < len; end++) {
        const code = source.charCodeAt(end);
        if (isSingleDollar && code === 96) // `
            return null;
        if (!display && code === 10) // \n
            return null;
        if (code !== closerFirst)
            continue;
        if (closerSecond && (end + 1 >= len || source.charCodeAt(end + 1) !== closerSecond))
            continue;
        if (isEscaped(source, end))
            continue;
        // Do not join dollar amounts, e.g. "$5 and $10", into a formula.
        if (isSingleDollar) {
            if (isWhitespaceAt(source, end - 1))
                return null;
            if (end + 1 < len && isDigitOrDollar(source.charCodeAt(end + 1)))
                return null;
        }
        const tex = source.slice(start, end);
        if (!tex.trim())
            return null;
        const nextIndex = end + closerLength;
        return {
            tex,
            display,
            raw: source.slice(index, nextIndex),
            nextIndex,
            complete: true,
        };
    }

    return incomplete && (display || isParenOpener)
        ? { nextIndex: len, complete: false }
        : null;
}
