<template>
  <section class="card detail-card">
    <div v-if="word" class="detail-content">
      <div class="detail-head">
        <div>
          <p class="eyebrow">Details</p>
          <h2>{{ word.text }}</h2>
          <p class="subtle-copy">
            {{ word.type }} · <FamiliarityBadge :familiarity="word.familiarity" :max="16" :known="word.known" :change="familiarityChange" /> · {{ word.pronunciation }}
          </p>
        </div>
        <div class="result-actions">
          <button
            v-if="!hasCommonAudio"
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
          <button
            class="icon-button"
            type="button"
            aria-label="Play pronunciation"
            title="Play pronunciation"
            @click="$emit('play-audio')"
          >
            <Volume2 :size="18" />
          </button>
          <button class="button button-secondary" type="button" @click="$emit('toggle-translation')">
            {{ showChinese ? 'Hide Chinese' : 'Show Chinese' }}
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

      <div class="meaning-grid detail-grid">
        <article v-for="(meaning, index) in word.meanings" :key="`${meaning.partOfSpeech}-${index}`" class="meaning-card">
          <strong>{{ meaning.partOfSpeech }}</strong>
          <p>{{ meaning.englishMeaning }}</p>
          <p v-if="showChinese" class="muted-text">{{ meaning.chineseMeaning }}</p>
          <p class="example-text">{{ meaning.example }}</p>
          <p v-if="showChinese" class="muted-text">{{ meaning.exampleTranslation }}</p>
          <div class="example-image-row">
            <button
              class="icon-button example-image-btn"
              type="button"
              :disabled="Boolean(images.state(meaning.example)?.loading)"
              :title="imageButtonTitle(meaning.example)"
              :aria-label="imageButtonTitle(meaning.example)"
              @click="handleExampleImage(meaning.example)"
            >
              <Image v-if="!images.state(meaning.example)" :size="14" />
              <RefreshCw v-else-if="!images.state(meaning.example)?.loading" :size="14" />
              <Loader2 v-else class="example-image-spin" :size="14" />
            </button>
            <span class="muted-text example-image-label">{{ imageLabel(meaning.example) }}</span>
            <span v-if="images.state(meaning.example)?.error" class="error-text example-image-error">
              {{ images.state(meaning.example)?.error }}
            </span>
          </div>
          <img
            v-if="images.state(meaning.example)?.url"
            :src="images.state(meaning.example)?.url"
            class="example-image"
            alt="Illustration for this example sentence"
          />
        </article>
      </div>

      <p class="token-row"><span>Derivatives</span> {{ word.derivatives.join(' · ') || 'None' }}</p>

      <label v-if="!hideNote" class="field">
        <span>Note</span>
        <textarea :value="word.note" rows="5" placeholder="Add your own note..." @change="handleNoteChange" />
      </label>

      <div v-if="!hideChat" class="chat-shell">
        <div class="section-heading inline-heading">
          <div>
            <p class="eyebrow">Tutor Chat</p>
            <h3>Ask About This Word</h3>
          </div>
          <button
            class="button button-secondary"
            type="button"
            :disabled="loading || word.chatHistory.length === 0"
            @click="$emit('clear-chat')"
          >
            Clear
          </button>
        </div>
        <div ref="chatHistoryRef" class="chat-history">
          <div v-for="message in word.chatHistory" :key="message.id" class="chat-bubble" :class="message.role">
            <span class="chat-role">{{ message.role }}</span>
            <div class="chat-content markdown-content" v-html="renderMarkdown(message.content)" />
          </div>
          <p v-if="word.chatHistory.length === 0" class="empty-copy">No discussion yet.</p>
        </div>
        <form class="chat-form" @submit.prevent="submit">
          <textarea
            v-model="draft"
            rows="3"
            placeholder="Ask about collocations, tone, or common mistakes..."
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
      <h2>Select a word</h2>
      <p class="subtle-copy">The right panel will show meanings, notes, audio, and tutor chat.</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { Check, Image, Loader2, RefreshCw, Volume2 } from 'lucide-vue-next';
import { useExampleImagesStore } from '@/stores/exampleImages';
import { renderMarkdown } from '@/utils/markdown';
import FamiliarityBadge from '@/components/FamiliarityBadge.vue';
import type { FamiliarityChange, VocabularyEntry } from '@/types/models';

const images = useExampleImagesStore();

const draft = ref('');
const chatHistoryRef = ref<HTMLElement | null>(null);
const props = defineProps<{
  word: VocabularyEntry | null;
  showChinese: boolean;
  loading: boolean;
  hasCommonAudio?: boolean;
  hideNote?: boolean;
  hideChat?: boolean;
  hideDelete?: boolean;
  familiarityChange?: FamiliarityChange | null;
}>();

const emit = defineEmits<{
  'toggle-translation': [];
  'play-audio': [];
  'regenerate-audio': [];
  'save-note': [note: string];
  'send-chat': [message: string];
  'clear-chat': [];
  delete: [id: string];
}>();

const deleteConfirm = ref(false);
const regenerateConfirm = ref(false);

function imageLabel(example: string) {
  const state = images.state(example);
  if (state?.loading) {
    return 'Generating...';
  }
  return state?.url ? 'Image ready' : 'Generate image';
}

function imageButtonTitle(example: string) {
  const state = images.state(example);
  if (state?.loading) {
    return 'Generating...';
  }
  return state?.url ? 'Regenerate image' : 'Generate an image for this sentence';
}

function handleExampleImage(example: string) {
  const state = images.state(example);
  void images.generate(example, props.word?.text, Boolean(state?.url));
}

function submit() {
  if (!draft.value.trim() || !props.word) {
    return;
  }

  emit('send-chat', draft.value.trim());
  draft.value = '';
}

function handleNoteChange(event: Event) {
  if (event.target instanceof HTMLTextAreaElement) {
    emit('save-note', event.target.value);
  }
}

function handleDeleteClick() {
  if (deleteConfirm.value) {
    emit('delete', props.word?.id ?? '');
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
  () => props.word?.id,
  async () => {
    deleteConfirm.value = false;
    regenerateConfirm.value = false;

    if (!props.word) {
      return;
    }
    const examples = [...new Set(props.word.meanings.map((meaning) => meaning.example.trim()).filter(Boolean))];
    await Promise.all(examples.map((example) => images.lookup(example)));
  },
  { immediate: true },
);

watch(
  () => {
    const history = props.word?.chatHistory ?? [];
    const last = history[history.length - 1];
    return `${history.length}:${last?.id ?? ''}:${last?.content.length ?? 0}`;
  },
  async () => {
    await nextTick();
    if (chatHistoryRef.value) {
      chatHistoryRef.value.scrollTop = chatHistoryRef.value.scrollHeight;
    }
  },
);
</script>

<style scoped>
.example-image-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.example-image-btn {
  width: 24px;
  height: 24px;
}

.example-image-label {
  font-size: 0.75rem;
}

.example-image-error {
  font-size: 0.75rem;
  flex: 1;
}

.example-image-spin {
  animation: example-image-rotate 1s linear infinite;
}

.example-image {
  display: block;
  max-width: 100%;
  margin-top: 0.5rem;
  border-radius: 8px;
  border: 1px solid var(--border-color, #e2e2e2);
}

@keyframes example-image-rotate {
  to {
    transform: rotate(360deg);
  }
}
</style>
