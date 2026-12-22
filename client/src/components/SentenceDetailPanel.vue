<template>
  <section class="card detail-card">
    <div v-if="sentence" class="detail-content">
      <div class="detail-head">
        <div class="detail-head-main">
          <p class="eyebrow">Details</p>
          <h2>Sentence</h2>
          <p v-if="!editing">{{ sentence.sentence }}</p>
          <form v-else class="sentence-edit" @submit.prevent="saveEdit">
            <input
              v-model="draftSentence"
              class="sentence-edit-input"
              type="text"
              aria-label="Sentence text"
              placeholder="Sentence text"
            />
            <div class="sentence-edit-actions">
              <button class="button button-primary button-tight" type="submit" :disabled="!draftSentence.trim()">
                Save
              </button>
              <button class="button button-secondary button-tight" type="button" @click="cancelEdit">
                Cancel
              </button>
            </div>
          </form>
          <p class="subtle-copy">
            <FamiliarityBadge :familiarity="sentence.familiarity" :max="12" :known="sentence.known" :change="familiarityChange" />
          </p>
        </div>
        <div class="result-actions">
          <button
            v-if="editable && !editing"
            class="icon-button"
            type="button"
            aria-label="Edit sentence"
            title="Edit sentence"
            @click="startEdit"
          >
            <Pencil :size="18" />
          </button>
          <button
            class="icon-button"
            type="button"
            :class="{ confirm: regenerateConfirm }"
            :aria-label="regenerateConfirm ? 'Confirm regenerate audio' : 'Regenerate audio'"
            :title="regenerateConfirm ? 'Click again to confirm' : 'Regenerate audio'"
            @click="handleRegenerateClick"
          >
            <RefreshCw v-if="!regenerateConfirm" :size="18" />
            <Check v-else :size="18" />
          </button>
          <button class="icon-button" type="button" aria-label="Play sentence" title="Play sentence" @click="$emit('play-audio')">
            <Volume2 :size="18" />
          </button>
          <button
            v-if="!hideDelete"
            class="button button-secondary delete-action"
            type="button"
            :class="{ confirm: deleteConfirm }"
            @click="handleDeleteClick"
          >
            {{ deleteConfirm ? 'Confirm' : 'Delete' }}
          </button>
        </div>
      </div>

      <label v-if="!hideNote" class="field">
        <span>Note</span>
        <textarea :value="sentence.note" rows="5" placeholder="Add your own note..." @change="handleNoteChange" />
      </label>

      <div v-if="!hideChat" class="chat-shell">
        <div class="section-heading inline-heading">
          <div>
            <p class="eyebrow">Tutor Chat</p>
            <h3>Ask About This Sentence</h3>
          </div>
          <button
            class="button button-secondary"
            type="button"
            :disabled="loading || chatItems.length === 0"
            @click="$emit('clear-chat')"
          >
            Clear
          </button>
        </div>
        <div ref="chatHistoryRef" class="chat-history">
          <div v-for="message in chatItems" :key="message.id" class="chat-bubble" :class="message.role">
            <span class="chat-role">{{ message.role }}</span>
            <div class="chat-content markdown-content" v-html="renderMarkdown(message.content)" />
          </div>
          <p v-if="chatItems.length === 0" class="empty-copy">No discussion yet.</p>
        </div>
        <form class="chat-form" @submit.prevent="submit">
          <textarea
            v-model="draft"
            rows="3"
            placeholder="Ask about grammar, nuance, or alternatives..."
            @keydown.enter.exact.prevent="submit"
          />
          <button class="button button-primary" type="submit" :disabled="loading || !draft.trim()">
            {{ loading ? 'Sending...' : 'Send' }}
          </button>
        </form>
      </div>
    </div>

    <div v-else class="placeholder-panel">
      <p class="eyebrow">Details</p>
      <h2>Select a sentence</h2>
      <p class="subtle-copy">The right panel will show notes and tutor chat.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Check, Pencil, RefreshCw, Volume2 } from 'lucide-vue-next';
import { renderMarkdown } from '@/utils/markdown';
import FamiliarityBadge from '@/components/FamiliarityBadge.vue';
import type { FamiliarityChange, ListeningEntry } from '@/types/models';

const draft = ref('');
const chatHistoryRef = ref<HTMLElement | null>(null);
const props = defineProps<{
  sentence: ListeningEntry | null;
  loading: boolean;
  hideNote?: boolean;
  hideChat?: boolean;
  hideDelete?: boolean;
  /** Show the inline sentence editor. Off by default so the quiz reveal card
   *  (which reuses this panel) stays read-only. */
  editable?: boolean;
  familiarityChange?: FamiliarityChange | null;
}>();

const emit = defineEmits<{
  'play-audio': [];
  'regenerate-audio': [];
  'save-note': [note: string];
  'send-chat': [message: string];
  'clear-chat': [];
  delete: [id: string];
  'update-sentence': [sentence: string];
}>();

const chatItems = computed(() => props.sentence?.chatHistory ?? []);
const deleteConfirm = ref(false);
const regenerateConfirm = ref(false);
const editing = ref(false);
const draftSentence = ref('');

function submit() {
  if (!draft.value.trim() || !props.sentence) {
    return;
  }

  emit('send-chat', draft.value.trim());
  draft.value = '';
}

function handleNoteChange(event: Event) {
  const target = event.target;
  if (!(target instanceof HTMLTextAreaElement)) {
    return;
  }

  emit('save-note', target.value);
}

function startEdit() {
  if (!props.sentence) {
    return;
  }

  draftSentence.value = props.sentence.sentence;
  editing.value = true;
}

function cancelEdit() {
  editing.value = false;
  draftSentence.value = '';
}

function saveEdit() {
  const text = draftSentence.value.trim().replace(/\s+/g, ' ');
  if (!text || !props.sentence) {
    return;
  }

  if (text !== props.sentence.sentence) {
    emit('update-sentence', text);
  }

  editing.value = false;
  draftSentence.value = '';
}

function handleDeleteClick() {
  if (deleteConfirm.value) {
    emit('delete', props.sentence?.id ?? '');
    deleteConfirm.value = false;
    return;
  }

  deleteConfirm.value = true;
}

function handleRegenerateClick() {
  if (regenerateConfirm.value) {
    emit('regenerate-audio');
    regenerateConfirm.value = false;
    return;
  }

  regenerateConfirm.value = true;
}

watch(
  () => props.sentence?.id,
  () => {
    deleteConfirm.value = false;
    regenerateConfirm.value = false;
    editing.value = false;
    draftSentence.value = '';
  },
);

watch(
  () => {
    const history = props.sentence?.chatHistory ?? [];
    const last = history[history.length - 1];
    return `${history.length}:${last?.id ?? ''}:${last?.content.length ?? 0}`;
  },
  async () => {
    await nextTick();
    if (!chatHistoryRef.value) {
      return;
    }

    chatHistoryRef.value.scrollTop = chatHistoryRef.value.scrollHeight;
  },
);
</script>
