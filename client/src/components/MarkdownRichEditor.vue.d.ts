/**
 * Typora-style Markdown editor built on TipTap (ProseMirror).
 *
 * ProseMirror owns the document model and the caret, so converting `## ` into a
 * heading or `**x**` into bold cannot lose the cursor the way hand-written
 * contenteditable surgery does. The note is stored as Markdown: the incoming
 * Markdown is rendered to HTML for the editor, and every change is serialised
 * back with turndown.
 */
type __VLS_Props = {
    value: string;
};
declare const _default: import("vue").DefineComponent<__VLS_Props, {}, {}, {}, {}, import("vue").ComponentOptionsMixin, import("vue").ComponentOptionsMixin, {
    "update:value": (value: string) => any;
}, string, import("vue").PublicProps, Readonly<__VLS_Props> & Readonly<{
    "onUpdate:value"?: ((value: string) => any) | undefined;
}>, {}, {}, {}, {}, string, import("vue").ComponentProvideOptions, false, {}, any>;
export default _default;
