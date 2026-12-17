<template>
  <div class="rich-editor-shell">
    <input
      ref="fileInputRef"
      type="file"
      accept="image/png,image/jpeg,image/webp,image/gif"
      multiple
      class="rich-editor-file-input"
      @change="handleFileSelect"
    />
    <EditorContent :editor="editor" class="rich-editor-host" />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { Extension, mergeAttributes, Node as TiptapNode } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import MarkdownIt from 'markdown-it';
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
const props = defineProps<{
  value: string;
  noteId?: string;
  uploadImage?: (file: File) => Promise<string>;
}>();

const emit = defineEmits<{
  'update:value': [value: string];
  uploading: [active: boolean];
  'upload-error': [message: string];
}>();

const NoteImage = TiptapNode.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: '' },
      title: { default: null },
    };
  },
  parseHTML() {
    return [{ tag: 'img[src]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes({ class: 'rich-editor-image' }, HTMLAttributes)];
  },
});

const ActiveHeading = Extension.create({
  name: 'activeHeading',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('activeHeading'),
        props: {
          decorations(state) {
            const { $from } = state.selection;
            for (let depth = $from.depth; depth > 0; depth -= 1) {
              const node = $from.node(depth);
              if (node.type.name === 'heading') {
                const start = $from.before(depth);
                return DecorationSet.create(state.doc, [
                  Decoration.node(start, start + node.nodeSize, { class: 'is-active-heading' }),
                ]);
              }
            }
            return DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

const turndown = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '*',
  strongDelimiter: '**',
});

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

// Keep block images separated by blank lines so Markdown round-trips cleanly.
turndown.addRule('noteImage', {
  filter: 'img',
  replacement: (_content: string, node: Node) => {
    const el = node as HTMLImageElement;
    const src = el.getAttribute('src')?.trim() ?? '';
    if (!src) {
      return '';
    }
    const alt = (el.getAttribute('alt') ?? '').replace(/[[\]]/g, '').trim();
    const title = el.getAttribute('title');
    const titlePart = title ? ` "${title.replace(/"/g, '\\"')}"` : '';
    return `\n\n![${alt}](${src}${titlePart})\n\n`;
  },
});

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

const fileInputRef = ref<HTMLInputElement | null>(null);
let applyingExternal = false;
let activeUploads = 0;
const lastMarkdown = ref(props.value);

function isImageFile(file: File) {
  return file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
}

function cleanAltFromFile(file: File) {
  const base = file.name.replace(/\.[^.]+$/, '').replace(/[[\]]/g, '').trim();
  return base && base.toLowerCase() !== 'image' ? base : 'image';
}

function extractClipboardImages(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) {
    return [];
  }

  const files: File[] = [];
  for (const item of Array.from(clipboardData.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        files.push(file);
      }
    }
  }
  if (files.length > 0) {
    return files;
  }

  return Array.from(clipboardData.files ?? []).filter(isImageFile);
}

async function insertImages(rawFiles: File[], dropPos?: number) {
  const upload = props.uploadImage;
  const instance = editor.value;
  const files = rawFiles.filter(isImageFile);
  if (!upload || !instance || instance.isDestroyed || files.length === 0) {
    return;
  }

  const targetNoteId = props.noteId;
  activeUploads += 1;
  emit('uploading', true);
  emit('upload-error', '');

  try {
    const uploaded: Array<{ src: string; alt: string }> = [];
    for (const file of files) {
      const src = await upload(file);
      uploaded.push({ src, alt: cleanAltFromFile(file) });
    }

    if (instance.isDestroyed || props.noteId !== targetNoteId || uploaded.length === 0) {
      return;
    }

    const content = [
      ...uploaded.map((item) => ({ type: 'image', attrs: item })),
      { type: 'paragraph' },
    ];
    const chain = instance.chain().focus();
    if (typeof dropPos === 'number') {
      chain.insertContentAt(dropPos, content).run();
    } else {
      chain.insertContent(content).run();
    }
  } catch (err) {
    if (props.noteId === targetNoteId) {
      emit('upload-error', err instanceof Error ? err.message : 'Failed to upload image.');
    }
  } finally {
    activeUploads = Math.max(0, activeUploads - 1);
    if (activeUploads === 0) {
      emit('uploading', false);
    }
  }
}

function openImagePicker() {
  fileInputRef.value?.click();
}

function handleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  if (files.length > 0) {
    void insertImages(files);
  }
}

defineExpose({ openImagePicker, insertImages });

const editor = useEditor({
  content: md.render(props.value),
  extensions: [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      codeBlock: { languageClassPrefix: 'language-' },
    }),
    NoteImage,
    ActiveHeading,
    Placeholder.configure({
      placeholder: 'Write in Markdown — headings, lists, quotes, or paste images with Ctrl+V.',
      showOnlyWhenEditable: true,
      showOnlyCurrent: false,
    }),
  ],
  editorProps: {
    attributes: {
      class: 'rich-editor',
      spellcheck: 'false',
    },
    handlePaste: (_view, event) => {
      if (!props.uploadImage) {
        return false;
      }
      const images = extractClipboardImages(event.clipboardData);
      if (images.length === 0) {
        return false;
      }
      event.preventDefault();
      void insertImages(images);
      return true;
    },
    handleDrop: (view, event, _slice, moved) => {
      if (moved || !props.uploadImage) {
        return false;
      }
      const images = Array.from(event.dataTransfer?.files ?? []).filter(isImageFile);
      if (images.length === 0) {
        return false;
      }
      event.preventDefault();
      const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
      void insertImages(images, coords?.pos);
      return true;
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
