<template>
  <section class="vocabulary-page">
    <SearchBar v-model="query" :loading="store.searching" :suggest="fetchSuggestions" @search="handleSearch" />

    <p v-if="message" class="success-text">{{ message }}</p>
    <p v-if="error" class="error-text">{{ error }}</p>

    <SearchResultCard
      :result="store.searchResult"
      :show-chinese="showChinese"
      :saving="store.savingWord"
      :has-common-audio="Boolean(searchCommonUrl)"
      @save="handleSaveWord"
      @toggle-translation="showChinese = !showChinese"
      @play-audio="playSearchAudio"
      @regenerate-audio="regenerateSearchAudio"
    />

    <div class="workspace-grid">
      <WordList :items="store.items" :selected-id="store.selectedId" @select="store.selectWord" />
      <WordDetailPanel
        :word="store.selectedWord"
        :show-chinese="showChinese"
        :loading="chatLoading"
        :has-common-audio="Boolean(wordCommonUrl)"
        @toggle-translation="showChinese = !showChinese"
        @play-audio="playWordAudio"
        @regenerate-audio="regenerateWordAudio"
        @save-note="handleSaveNote"
        @send-chat="handleSendChat"
        @clear-chat="handleClearChat"
        @delete="handleDeleteWord"
      />
    </div>

    <div class="learning-bar">
      <div>
        <p class="eyebrow">Practice</p>
        <h2>Generate a Practice Session</h2>
      </div>
      <button class="button button-primary" type="button" :disabled="quizLoading" @click="startLearning">
        {{ quizLoading ? 'Preparing...' : 'Practice' }}
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import SearchBar from '@/components/SearchBar.vue';
import SearchResultCard from '@/components/SearchResultCard.vue';
import WordDetailPanel from '@/components/WordDetailPanel.vue';
import WordList from '@/components/WordList.vue';
import { api } from '@/services/api';
import { useTasksStore } from '@/stores/tasks';
import { useVocabularyStore } from '@/stores/vocabulary';
import { freshUrl, getSpeechUrl, playAudio, regenerateSpeechUrl } from '@/utils/audio';

const store = useVocabularyStore();
const tasksStore = useTasksStore();
const router = useRouter();
const query = ref('');
const error = ref('');
const message = ref('');
const showChinese = ref(false);
const chatLoading = ref(false);
const quizLoading = ref(false);
const searchCommonUrl = ref<string | null>(null);
const wordCommonUrl = ref<string | null>(null);

async function lookupCommonAudio(text: string | undefined): Promise<string | null> {
  if (!text) {
    return null;
  }
  try {
    return (await api.getCommonAudio(text)).audioUrl;
  } catch {
    return null;
  }
}

watch(
  () => store.searchResult,
  async (result) => {
    searchCommonUrl.value = result?.found ? await lookupCommonAudio(result.text) : null;
  },
  { immediate: true },
);

watch(
  () => store.selectedWord?.id,
  async () => {
    wordCommonUrl.value = await lookupCommonAudio(store.selectedWord?.text);
  },
  { immediate: true },
);

onMounted(async () => {
  try {
    await store.fetchVocabulary();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load vocabulary.';
  }
});

async function fetchSuggestions(prefix: string): Promise<string[]> {
  try {
    return (await api.suggestWords(prefix)).suggestions;
  } catch {
    return [];
  }
}

async function handleSearch() {
  error.value = '';
  message.value = '';
  try {
    await store.searchWord(query.value.trim());
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Search failed.';
  }
}

async function handleSaveWord() {
  error.value = '';
  message.value = '';
  try {
    const data = await store.saveWord();
    message.value = data.created ? 'Word added to vocabulary.' : 'This word already exists.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Save failed.';
  }
}

async function handleSaveNote(note: string) {
  if (!store.selectedId) {
    return;
  }
  error.value = '';
  try {
    await store.saveNote(store.selectedId, note);
    message.value = 'Note saved.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to save note.';
  }
}

async function handleSendChat(messageInput: string) {
  error.value = '';
  chatLoading.value = true;
  try {
    await store.sendChatMessage(messageInput);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Chat failed.';
  } finally {
    chatLoading.value = false;
  }
}

async function handleClearChat() {
  error.value = '';
  try {
    await store.clearChatHistory();
    message.value = 'Tutor chat cleared.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to clear chat.';
  }
}

async function handleDeleteWord(id: string) {
  error.value = '';
  message.value = '';
  try {
    await store.deleteWord(id);
    message.value = 'Word deleted.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to delete word.';
  }
}

async function playSearchAudio(input: string) {
  error.value = '';
  try {
    await playAudio(searchCommonUrl.value ?? await getSpeechUrl(input));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio playback failed.';
  }
}

async function regenerateSearchAudio(input: string) {
  error.value = '';
  try {
    await playAudio(await regenerateSpeechUrl(input));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio regeneration failed.';
  }
}

async function playWordAudio() {
  const word = store.selectedWord;
  if (!word) {
    return;
  }

  error.value = '';
  try {
    await playAudio(wordCommonUrl.value ?? await store.wordAudioUrl(word.id));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio playback failed.';
  }
}

async function regenerateWordAudio() {
  const word = store.selectedWord;
  if (!word) {
    return;
  }

  error.value = '';
  try {
    await playAudio(freshUrl(await store.wordAudioUrl(word.id, true)));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio regeneration failed.';
  }
}

async function startLearning() {
  error.value = '';
  quizLoading.value = true;
  try {
    await tasksStore.createVocabularyTask();
    await router.push('/tasks');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to create task.';
  } finally {
    quizLoading.value = false;
  }
}
</script>
