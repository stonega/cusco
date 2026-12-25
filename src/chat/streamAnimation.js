import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib?version=2.0';
import GObject from 'gi://GObject?version=2.0';
import Graphene from 'gi://Graphene?version=1.0';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango?version=1.0';
import { MathLabel } from './math.js';

import {
    normalizeStreamAnimationStyle,
    streamRevealUnits,
} from './streamingText.js';

const DEFAULT_STREAM_ANIMATION_DURATION_MS_EXPORT = 200;
export const DEFAULT_STREAM_ANIMATION_DURATION_MS = DEFAULT_STREAM_ANIMATION_DURATION_MS_EXPORT;
const PRESSURED_STREAM_ANIMATION_DURATION_MS = 120;
const MAX_ACTIVE_ANIMATION_RANGES = 32;
const BLUR_RADIUS_PX = 4;
const SLIDE_OFFSET_PX = 4;

function utf8Length(value) {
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

function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
}

function interpolate(first, second, progress) {
    return first + (second - first) * progress;
}

function rangesOverlap(first, second) {
    return first.start < second.end && second.start < first.end;
}

function isExcluded(range, excludedRanges) {
    return excludedRanges.some((excluded) => rangesOverlap(range, excluded));
}

function easeOutCubic(value) {
    const progress = Math.max(0, Math.min(1, value));
    return 1 - Math.pow(1 - progress, 3);
}

export function streamEntranceFrame(style, value) {
    const normalizedStyle = normalizeStreamAnimationStyle(style);

    if (normalizedStyle === 'none') {
        return {
            opacity: 1,
            translationY: 0,
            blurRadius: 0,
        };
    }

    const progress = easeOutCubic(value);

    return {
        opacity: progress,
        translationY: normalizedStyle === 'slideUp'
            ? SLIDE_OFFSET_PX * (1 - progress)
            : 0,
        blurRadius: normalizedStyle === 'blurIn'
            ? BLUR_RADIUS_PX * (1 - progress)
            : 0,
    };
}

function mergeByteRanges(ranges, textLength) {
    const normalized = ranges
        .map((range) => ({
            start: Math.max(0, Math.min(textLength, range.start)),
            end: Math.max(0, Math.min(textLength, range.end)),
        }))
        .filter((range) => range.start < range.end)
        .sort((first, second) => first.start - second.start);
    const merged = [];

    for (const range of normalized) {
        const previous = merged.at(-1);

        if (previous && range.start <= previous.end) {
            previous.end = Math.max(previous.end, range.end);
        } else {
            merged.push({ ...range });
        }
    }

    return merged;
}

export function animationVisibleByteRanges(hiddenRanges, textLength) {
    const visible = [];
    let start = 0;

    for (const hidden of mergeByteRanges(hiddenRanges, textLength)) {
        if (start < hidden.start)
            visible.push({ start, end: hidden.start });

        start = hidden.end;
    }

    if (start < textLength)
        visible.push({ start, end: textLength });

    return visible;
}

function layoutLineMetrics(layout) {
    const lines = [];
    const iterator = layout.get_iter();

    do {
        const line = iterator.get_line_readonly();
        const lineStart = line.get_start_index();
        const [, lineLogical] = iterator.get_line_extents();
        const [lineY, lineBottom] = iterator.get_line_yrange();

        lines.push({
            line,
            start: lineStart,
            end: lineStart + line.get_length(),
            x: lineLogical.x,
            y: lineY,
            bottom: lineBottom,
        });
    } while (iterator.next_line());

    return lines;
}

function layoutRangeClips(lines, ranges) {
    const clips = [];
    let pendingFullLine = null;

    const flushPendingFullLine = () => {
        if (!pendingFullLine)
            return;
        const clip = new Graphene.Rect();
        clip.init(
            pendingFullLine.left,
            pendingFullLine.top,
            Math.max(0, pendingFullLine.right - pendingFullLine.left),
            Math.max(1, pendingFullLine.bottom - pendingFullLine.top),
        );
        clips.push(clip);
        pendingFullLine = null;
    };

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        const lineMetrics = lines[lineIndex];
        const { line } = lineMetrics;
        let lineMerged = false;

        for (let r = 0; r < ranges.length; r++) {
            const range = ranges[r];
            const start = Math.max(lineMetrics.start, range.start);
            const end = Math.min(lineMetrics.end, range.end);

            if (start >= end)
                continue;

            // Pango's GJS binding truncates get_x_ranges() to one integer, so
            // use caret positions. Streaming ranges are small logical runs;
            // taking the min/max also handles right-to-left runs.
            const startX = line.index_to_x(start, false);
            const endX = line.index_to_x(end, false);

            if (startX === endX)
                continue;

            const left = (lineMetrics.x + Math.min(startX, endX)) / Pango.SCALE;
            const right = (lineMetrics.x + Math.max(startX, endX)) / Pango.SCALE;
            const top = lineMetrics.y / Pango.SCALE;
            const bottom = Math.max(top + 1, lineMetrics.bottom / Pango.SCALE);
            const isFullLine = start === lineMetrics.start && end === lineMetrics.end;

            if (isFullLine) {
                if (pendingFullLine && pendingFullLine.lastLineIndex === lineIndex - 1) {
                    if (left < pendingFullLine.left)
                        pendingFullLine.left = left;
                    if (right > pendingFullLine.right)
                        pendingFullLine.right = right;
                    if (top < pendingFullLine.top)
                        pendingFullLine.top = top;
                    if (bottom > pendingFullLine.bottom)
                        pendingFullLine.bottom = bottom;
                    pendingFullLine.lastLineIndex = lineIndex;
                } else {
                    flushPendingFullLine();
                    pendingFullLine = {
                        left,
                        right,
                        top,
                        bottom,
                        lastLineIndex: lineIndex,
                    };
                }
                lineMerged = true;
                continue;
            }

            flushPendingFullLine();
            const clip = new Graphene.Rect();
            clip.init(left, top, right - left, bottom - top);
            clips.push(clip);
        }

        if (!lineMerged)
            flushPendingFullLine();
    }

    flushPendingFullLine();
    return clips;
}

function appendClippedLayout(snapshot, layout, color, ranges, lines) {
    for (const clip of layoutRangeClips(lines, ranges)) {
        snapshot.push_clip(clip);
        snapshot.append_layout(layout, color);
        snapshot.pop();
    }
}

function animationGroupRanges(groups) {
    return groups.flatMap((group) => group.ranges);
}

export function animationByteRanges(
    previousText,
    nextText,
    excludedRanges = [],
    previousByteLength = null,
) {
    const previous = String(previousText ?? '');
    const next = String(nextText ?? '');

    if (!next.startsWith(previous))
        return [];

    const suffix = next.slice(previous.length);
    const ranges = [];
    let byteOffset = Number.isFinite(previousByteLength)
        ? previousByteLength
        : utf8Length(previous);

    for (const unit of streamRevealUnits(suffix)) {
        const start = byteOffset;
        const end = start + utf8Length(unit);
        const range = { start, end };
        byteOffset = end;

        if (unit.trim() && !isExcluded(range, excludedRanges))
            ranges.push(range);
    }

    return ranges;
}

export function animationByteRangeGroup(
    previousText,
    nextText,
    excludedRanges = [],
    maximumAnimatedUnits = MAX_ACTIVE_ANIMATION_RANGES,
    byteLengths = null,
) {
    const maximumValue = Number(maximumAnimatedUnits);
    const maximum = Number.isFinite(maximumValue)
        ? clamp(Math.floor(maximumValue), 0, MAX_ACTIVE_ANIMATION_RANGES)
        : MAX_ACTIVE_ANIMATION_RANGES;

    if (maximum === 0)
        return [];

    let ranges = animationByteRanges(
        previousText,
        nextText,
        excludedRanges,
        byteLengths?.previousBytes ?? null,
    );

    if (ranges.length > maximum)
        ranges = ranges.slice(-maximum);

    const nextBytes = Number.isFinite(byteLengths?.nextBytes)
        ? byteLengths.nextBytes
        : utf8Length(nextText);

    return mergeByteRanges(ranges, nextBytes);
}

export const AnimatedMarkdownLabel = GObject.registerClass(
class AnimatedMarkdownLabel extends MathLabel {
    _init(properties = {}) {
        super._init(properties);
        this._animationStyle = 'none';
        this._animationDurationMs = DEFAULT_STREAM_ANIMATION_DURATION_MS;
        this._motionEnabled = () => true;
        this._plainText = '';
        this._plainTextByteLength = 0;
        this._cachedLayout = null;
        this._cachedLineMetrics = null;
        this._cachedLayoutWidth = -1;
        this._activeGroups = [];
        this._maximumNewAnimationUnits = MAX_ACTIVE_ANIMATION_RANGES;
        this._tickCallbackId = 0;
        this._animationResolvers = [];
    }

    vfunc_unmap() {
        this.clearAnimations();
        super.vfunc_unmap();
    }

    configureStreamAnimation(options = {}) {
        this._animationStyle = normalizeStreamAnimationStyle(options.style ?? 'none');
        const durationMs = Number(options.durationMs);
        const baseDurationMs = Math.max(
            1,
            Number.isFinite(durationMs) ? durationMs : DEFAULT_STREAM_ANIMATION_DURATION_MS,
        );
        const pressureValue = Number(options.pressure);
        const pressure = Number.isFinite(pressureValue)
            ? clamp(pressureValue, 0, 1)
            : 0;
        const maximumAnimatedUnits = Number(options.maximumAnimatedUnits);

        this._animationDurationMs = interpolate(
            baseDurationMs,
            Math.min(baseDurationMs, PRESSURED_STREAM_ANIMATION_DURATION_MS),
            pressure,
        );
        this._maximumNewAnimationUnits = Number.isFinite(maximumAnimatedUnits)
            ? clamp(Math.floor(maximumAnimatedUnits), 0, MAX_ACTIVE_ANIMATION_RANGES)
            : MAX_ACTIVE_ANIMATION_RANGES;
        this._motionEnabled = options.motionEnabled ?? (() => true);

        if (!this._animationsEnabled())
            this.clearAnimations();
    }

    setRenderModel(model, options = {}) {
        const previousPlainText = this._plainText;
        const previousByteLength = this._plainTextByteLength;
        const nextPlainText = String(model?.plainText ?? '');
        const startsWithPrev = nextPlainText.startsWith(previousPlainText);
        const canExtend = startsWithPrev
            || previousPlainText.trim() === '';
        const animationStartText = previousPlainText.trim() === '' ? '' : previousPlainText;
        const animationStartBytes = animationStartText === '' ? 0 : previousByteLength;
        const nextTextBytes = startsWithPrev
            ? previousByteLength + utf8Length(nextPlainText.slice(previousPlainText.length))
            : utf8Length(nextPlainText);

        this.setMathModel(model);
        this._plainText = nextPlainText;
        this._plainTextByteLength = nextTextBytes;
        this._cachedLineMetrics = null;

        if (!options.animate
            || options.replace
            || !canExtend
            || !this._animationsEnabled()) {
            this.clearAnimations();
            return;
        }

        const ranges = animationByteRangeGroup(
            animationStartText,
            nextPlainText,
            model?.excludedAnimationRanges ?? [],
            this._maximumNewAnimationUnits,
            { previousBytes: animationStartBytes, nextBytes: nextTextBytes },
        );

        if (ranges.length === 0)
            return;

        const now = GLib.get_monotonic_time();
        this._activeGroups = this._activeGroups
            .map((group) => ({
                ...group,
                ranges: group.ranges.filter((range) => range.end <= nextTextBytes),
            }))
            .filter((group) => group.ranges.length > 0);
        this._activeGroups.push({
            ranges,
            startTime: now,
            durationUs: this._animationDurationMs * 1000,
        });

        while (this._activeGroups.length > 1
            && animationGroupRanges(this._activeGroups).length
                > MAX_ACTIVE_ANIMATION_RANGES) {
            this._activeGroups.shift();
        }

        this._ensureAnimationTick();
        this.queue_draw();
    }

    clearAnimations() {
        this._activeGroups = [];

        if (this._tickCallbackId) {
            this.remove_tick_callback(this._tickCallbackId);
            this._tickCallbackId = 0;
        }

        this.queue_draw();
        this._resolveAnimations();
    }

    waitForAnimations() {
        if (!this.get_mapped()) {
            this.clearAnimations();
            return Promise.resolve();
        }

        if (this._activeGroups.length === 0)
            return Promise.resolve();

        return new Promise((resolve) => {
            this._animationResolvers.push(resolve);
        });
    }

    _animationsEnabled() {
        if (!this.get_mapped()
            || this._animationStyle === 'none'
            || !this._motionEnabled()) {
            return false;
        }

        try {
            return Adw.get_enable_animations(this);
        } catch (_error) {
            return true;
        }
    }

    _ensureAnimationTick() {
        if (this._tickCallbackId || this._activeGroups.length === 0)
            return;

        this._tickCallbackId = this.add_tick_callback((_widget, frameClock) => {
            const now = frameClock.get_frame_time();
            this._activeGroups = this._activeGroups.filter((group) => (
                now < group.startTime + group.durationUs
            ));
            this.queue_draw();

            if (this._activeGroups.length > 0)
                return GLib.SOURCE_CONTINUE;

            this._tickCallbackId = 0;
            this._resolveAnimations();
            return GLib.SOURCE_REMOVE;
        });
    }

    _resolveAnimations() {
        const resolvers = this._animationResolvers.splice(0);

        for (const resolve of resolvers)
            resolve();
    }

    vfunc_snapshot(snapshot) {
        if (this._activeGroups.length === 0 || !this._animationsEnabled()) {
            if (this._activeGroups.length > 0)
                this.clearAnimations();

            super.vfunc_snapshot(snapshot);
            return;
        }

        const layout = this.get_layout();
        const [layoutX, layoutY] = this.get_layout_offsets();
        const color = this.get_color();
        const now = GLib.get_monotonic_time();
        const layoutWidth = layout.get_width();
        const textLength = this._plainTextByteLength;
        if (!this._cachedLineMetrics
            || this._cachedLayout !== layout
            || this._cachedLayoutWidth !== layoutWidth) {
            this._cachedLayout = layout;
            this._cachedLayoutWidth = layoutWidth;
            this._cachedLineMetrics = layoutLineMetrics(layout);
        }
        const lines = this._cachedLineMetrics;
        const layoutPoint = new Graphene.Point();
        const activeRanges = animationGroupRanges(this._activeGroups);
        layoutPoint.init(layoutX, layoutY);

        snapshot.save();
        snapshot.translate(layoutPoint);
        appendClippedLayout(
            snapshot,
            layout,
            color,
            animationVisibleByteRanges(activeRanges, textLength),
            lines,
        );
        snapshot.restore();

        for (const group of this._activeGroups) {
            const frame = streamEntranceFrame(
                this._animationStyle,
                (now - group.startTime) / group.durationUs,
            );
            const translation = new Graphene.Point();
            translation.init(
                layoutX,
                layoutY + frame.translationY,
            );
            snapshot.save();
            snapshot.translate(translation);
            snapshot.push_opacity(frame.opacity);

            if (frame.blurRadius > 0.01)
                snapshot.push_blur(frame.blurRadius);

            appendClippedLayout(snapshot, layout, color, group.ranges, lines);

            if (frame.blurRadius > 0.01)
                snapshot.pop();

            snapshot.pop();
            snapshot.restore();
        }
        this.snapshotMath(snapshot);
    }
});

export const AnimatedMessageActions = GObject.registerClass(
class AnimatedMessageActions extends Gtk.Box {
    _init(properties = {}) {
        super._init(properties);
        this._animationStyle = 'none';
        this._animationDurationMs = DEFAULT_STREAM_ANIMATION_DURATION_MS;
        this._motionEnabled = () => true;
        this._entranceActive = false;
        this._animationStartTime = null;
        this._tickCallbackId = 0;
        this._animationResolvers = [];
    }

    vfunc_unmap() {
        this.finishEntranceAnimation();
        super.vfunc_unmap();
    }

    configureStreamAnimation(options = {}) {
        let style = options.style ?? 'none';

        try {
            if (typeof style === 'function')
                style = style();
        } catch (_error) {
            style = 'none';
        }

        this._animationStyle = normalizeStreamAnimationStyle(style);
        const durationMs = Number(options.durationMs);
        this._animationDurationMs = Math.max(
            1,
            Number.isFinite(durationMs) ? durationMs : DEFAULT_STREAM_ANIMATION_DURATION_MS,
        );
        this._motionEnabled = typeof options.motionEnabled === 'function'
            ? options.motionEnabled
            : () => options.motionEnabled !== false;

        if (!this._animationsEnabled())
            this.finishEntranceAnimation();
    }

    startEntranceAnimation() {
        this.finishEntranceAnimation();

        if (!this._animationsEnabled())
            return false;

        this._entranceActive = true;
        this._animationStartTime = null;
        this._tickCallbackId = this.add_tick_callback((_widget, frameClock) => {
            const now = frameClock.get_frame_time();

            this._animationStartTime ??= now;
            this.queue_draw();

            if (now < this._animationStartTime + (this._animationDurationMs * 1000))
                return GLib.SOURCE_CONTINUE;

            this._entranceActive = false;
            this._animationStartTime = null;
            this._tickCallbackId = 0;
            this._resolveAnimations();
            return GLib.SOURCE_REMOVE;
        });
        this.queue_draw();
        return true;
    }

    finishEntranceAnimation() {
        this._entranceActive = false;
        this._animationStartTime = null;

        if (this._tickCallbackId) {
            this.remove_tick_callback(this._tickCallbackId);
            this._tickCallbackId = 0;
        }

        this.queue_draw();
        this._resolveAnimations();
    }

    waitForEntranceAnimation() {
        if (!this._entranceActive)
            return Promise.resolve();

        return new Promise((resolve) => {
            this._animationResolvers.push(resolve);
        });
    }

    _animationsEnabled() {
        if (this._animationStyle === 'none' || !this._motionEnabled())
            return false;

        try {
            return Adw.get_enable_animations(this);
        } catch (_error) {
            return true;
        }
    }

    _resolveAnimations() {
        const resolvers = this._animationResolvers.splice(0);

        for (const resolve of resolvers)
            resolve();
    }

    vfunc_snapshot(snapshot) {
        if (!this._entranceActive || !this._animationsEnabled()) {
            if (this._entranceActive)
                this.finishEntranceAnimation();

            super.vfunc_snapshot(snapshot);
            return;
        }

        const now = GLib.get_monotonic_time();
        const progress = this._animationStartTime === null
            ? 0
            : (now - this._animationStartTime) / (this._animationDurationMs * 1000);
        const frame = streamEntranceFrame(this._animationStyle, progress);
        const translation = new Graphene.Point();

        translation.init(0, frame.translationY);
        snapshot.save();
        snapshot.translate(translation);
        snapshot.push_opacity(frame.opacity);

        if (frame.blurRadius > 0.01)
            snapshot.push_blur(frame.blurRadius);

        super.vfunc_snapshot(snapshot);

        if (frame.blurRadius > 0.01)
            snapshot.pop();

        snapshot.pop();
        snapshot.restore();
    }
});
