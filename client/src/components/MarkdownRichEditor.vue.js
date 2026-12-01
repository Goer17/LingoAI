import { onBeforeUnmount, ref, watch } from 'vue';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TurndownService from 'turndown';
const props = defineProps();
const emit = defineEmits();
const turndown = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
});
// `markdown-it` lives in the app already; use the same renderer as the rest of
// the UI so pasted/typed Markdown looks identical elsewhere.
// eslint-disable-next-line @typescript-eslint/no-var-requires
import MarkdownIt from 'markdown-it';
// TipTap wraps list item content in <p>; flatten it back to a single line.
turndown.addRule('listItem', {
    filter: 'li',
    replacement: (content, node) => {
        const parent = node.parentElement;
        const index = parent ? [...parent.children].indexOf(node) + 1 : 1;
        const prefix = parent?.tagName === 'OL' ? `${index}. ` : '- ';
        const text = content
            .replace(/^\n+/, '')
            .replace(/\n+$/, '')
            .replace(/\n{2,}/g, '\n')
            .replace(/\n/g, '\n  ');
        return `${prefix}${text}\n`;
    },
});
const md = new MarkdownIt({ html: false, linkify: true, breaks: false });
let applyingExternal = false;
const lastMarkdown = ref(props.value);
const editor = useEditor({
    content: md.render(props.value),
    extensions: [
        StarterKit.configure({
            heading: { levels: [1, 2, 3, 4] },
            codeBlock: { languageClassPrefix: 'language-' },
        }),
        Placeholder.configure({
            placeholder: 'Write in Markdown — headings, lists and quotes format as you type.',
            showOnlyWhenEditable: true,
            showOnlyCurrent: false,
        }),
    ],
    editorProps: {
        attributes: {
            class: 'rich-editor',
            spellcheck: 'false',
        },
    },
    onUpdate: ({ editor: instance }) => {
        if (applyingExternal) {
            return;
        }
        const markdown = turndown.turndown(instance.getHTML()).replace(/\n{3,}/g, '\n\n').trim();
        if (markdown === lastMarkdown.value) {
            return;
        }
        lastMarkdown.value = markdown;
        emit('update:value', markdown);
    },
});
watch(() => props.value, (value) => {
    const instance = editor.value;
    if (!instance || value === lastMarkdown.value) {
        return;
    }
    lastMarkdown.value = value;
    applyingExternal = true;
    instance.commands.setContent(md.render(value), { emitUpdate: false });
    applyingExternal = false;
});
onBeforeUnmount(() => {
    editor.value?.destroy();
});
debugger; /* PartiallyEnd: #3632/scriptSetup.vue */
const __VLS_ctx = {};
let __VLS_components;
let __VLS_directives;
const __VLS_0 = {}.EditorContent;
/** @type {[typeof __VLS_components.EditorContent, ]} */ ;
// @ts-ignore
const __VLS_1 = __VLS_asFunctionalComponent(__VLS_0, new __VLS_0({
    editor: (__VLS_ctx.editor),
    ...{ class: "rich-editor-host" },
}));
const __VLS_2 = __VLS_1({
    editor: (__VLS_ctx.editor),
    ...{ class: "rich-editor-host" },
}, ...__VLS_functionalComponentArgsRest(__VLS_1));
var __VLS_4 = {};
var __VLS_3;
/** @type {__VLS_StyleScopedClasses['rich-editor-host']} */ ;
var __VLS_dollars;
const __VLS_self = (await import('vue')).defineComponent({
    setup() {
        return {
            EditorContent: EditorContent,
            editor: editor,
        };
    },
    __typeEmits: {},
    __typeProps: {},
});
export default (await import('vue')).defineComponent({
    setup() {
        return {};
    },
    __typeEmits: {},
    __typeProps: {},
});
; /* PartiallyEnd: #4569/main.vue */
