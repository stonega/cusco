function utf8SequenceLength(byte) {
    if ((byte & 0x80) === 0)
        return 1;

    if ((byte & 0xE0) === 0xC0)
        return 2;

    if ((byte & 0xF0) === 0xE0)
        return 3;

    if ((byte & 0xF8) === 0xF0)
        return 4;

    return 1;
}

function completeUtf8PrefixLength(bytes) {
    let sequenceStart = bytes.length - 1;
    let continuationBytes = 0;

    while (sequenceStart >= 0
        && continuationBytes < 3
        && (bytes[sequenceStart] & 0xC0) === 0x80) {
        continuationBytes++;
        sequenceStart--;
    }

    if (sequenceStart < 0)
        return 0;

    const availableBytes = bytes.length - sequenceStart;
    return utf8SequenceLength(bytes[sequenceStart]) > availableBytes
        ? sequenceStart
        : bytes.length;
}

function combineByteChunks(prefix, suffix) {
    if (prefix.length === 0)
        return suffix;

    const combined = new Uint8Array(prefix.length + suffix.length);
    combined.set(prefix);
    combined.set(suffix, prefix.length);
    return combined;
}

// GJS TextDecoder lacks streaming mode. Keep incomplete UTF-8 sequences
// between pipe or network reads and flush them only at end of input.
export class Utf8ChunkDecoder {
    constructor() {
        this._decoder = new TextDecoder();
        this._pending = new Uint8Array(0);
    }

    push(bytes) {
        const combined = combineByteChunks(this._pending, bytes);
        const prefixLength = completeUtf8PrefixLength(combined);
        this._pending = combined.slice(prefixLength);
        return this._decoder.decode(combined.subarray(0, prefixLength));
    }

    finish() {
        const last = this._decoder.decode(this._pending);
        this._pending = new Uint8Array(0);
        return last;
    }
}
