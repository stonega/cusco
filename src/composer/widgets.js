import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango?version=1.0';
import { createBundledIcon } from '../bundledIcons.js';

export function isComposerSendKey(key, state, sendWithEnter) {
    return (key === Gdk.KEY_Return || key === Gdk.KEY_KP_Enter)
        && !(state & Gdk.ModifierType.SHIFT_MASK)
        && Boolean(sendWithEnter || (state & Gdk.ModifierType.CONTROL_MASK));
}

// Reserve room for the 26px controls and 5px margin below the scrolling text.
export const EDITOR_MIN_HEIGHT = 88 - 31;
export const EDITOR_MAX_HEIGHT = 176 - 31;

export function createAttachmentRow() {
    const attachmentRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 6,
        visible: false,
    });
    attachmentRow.add_css_class('cusco-attachment-row');
    const attachmentPreviewList = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        hexpand: true,
    });
    const attachmentPreviewScroller = new Gtk.ScrolledWindow({
        child: attachmentPreviewList,
        hexpand: true,
        hscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
        vscrollbar_policy: Gtk.PolicyType.NEVER,
        min_content_height: 42,
        max_content_height: 50,
        propagate_natural_height: true,
    });
    attachmentPreviewScroller.add_css_class('cusco-attachment-preview-scroller');
    attachmentRow.append(attachmentPreviewScroller);

    return { attachmentRow, attachmentPreviewList, attachmentPreviewScroller };
}

export function createAttachButton(onAttach) {
    const attachButton = new Gtk.Button({
        tooltip_text: 'Attach file or image',
        valign: Gtk.Align.CENTER,
    });
    attachButton.set_child(createBundledIcon('attachment-symbolic.svg', 'mail-attachment-symbolic'));
    attachButton.add_css_class('flat');
    attachButton.add_css_class('circular');
    attachButton.connect('clicked', onAttach);
    return attachButton;
}

export function createComposerInput(composerBuffer) {
    const composer = new Gtk.TextView({
        buffer: composerBuffer,
        accepts_tab: false,
        hexpand: true,
        top_margin: 8,
        bottom_margin: 4,
        left_margin: 10,
        right_margin: 10,
        wrap_mode: Gtk.WrapMode.WORD_CHAR,
    });
    composer.add_css_class('cusco-composer-text');

    const composerPlaceholder = new Gtk.Label({
        label: 'Message Cusco',
        xalign: 0,
        yalign: 0,
        halign: Gtk.Align.START,
        valign: Gtk.Align.START,
        margin_top: 10,
        margin_start: 12,
    });
    composerPlaceholder.add_css_class('dim-label');
    composerPlaceholder.set_can_target(false);

    const composerScroller = new Gtk.ScrolledWindow({
        child: composer,
        hexpand: true,
        min_content_height: EDITOR_MIN_HEIGHT,
        max_content_height: EDITOR_MAX_HEIGHT,
        propagate_natural_height: true,
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        vscrollbar_policy: Gtk.PolicyType.AUTOMATIC,
    });
    const editor = new Gtk.Overlay({
        child: composerScroller,
        hexpand: true,
    });
    editor.add_overlay(composerPlaceholder);

    const frame = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true });
    frame.add_css_class('cusco-composer-input');
    frame.set_overflow(Gtk.Overflow.HIDDEN);
    frame.append(editor);
    const footer = new Gtk.Box();
    frame.append(footer);

    const composerInlineControls = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 4,
        halign: Gtk.Align.START,
        valign: Gtk.Align.END,
        margin_start: 8,
        margin_bottom: 5,
    });
    composerInlineControls.add_css_class('cusco-composer-inline-controls');
    footer.append(composerInlineControls);

    const composerHint = new Gtk.Label({
        xalign: 1,
        yalign: 1,
        hexpand: true,
        ellipsize: Pango.EllipsizeMode.END,
        valign: Gtk.Align.END,
        margin_end: 12,
        margin_bottom: 8,
    });
    composerHint.add_css_class('caption');
    composerHint.add_css_class('dim-label');
    composerHint.set_can_target(false);
    footer.append(composerHint);

    return {
        composer, frame, footer, composerPlaceholder, composerScroller,
        composerInlineControls, composerHint,
    };
}
