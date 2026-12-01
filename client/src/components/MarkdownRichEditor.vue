<template>
  <EditorContent :editor="editor" class="rich-editor-host" />
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TurndownService from 'turndown';

/**
 * Typora-style Markdown editor built on TipTap (ProseMirror).
 *
 * ProseMirror owns the document model and the caret, so converting `## ` into a
 * heading or `**x**` into bold cannot lose the cursor the way hand-written
 * contenteditable surgery does. The note is stored as Markdown: the incoming
 * Markdown is rendered to HTML for the editor, and every change is serialised
 * back with turndown.
 */
const props = defineProps<{ value: string }>();
const emit = defineEmits<{ 'update:value': [value: string] }>();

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
  replacement: (content: string, node: Node) => {
    const parent = (node as HTMLElement).parentElement;
    const index = parent ? [...parent.children].indexOf(node as Element) + 1 : 1;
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

watch(
  () => props.value,
  (value) => {
    const instance = editor.value;
    if (!instance || value === lastMarkdown.value) {
      return;
    }

    lastMarkdown.value = value;
    applyingExternal = true;
    instance.commands.setContent(md.render(value), { emitUpdate: false });
    applyingExternal = false;
  },
);

onBeforeUnmount(() => {
  editor.value?.destroy();
});
</script>