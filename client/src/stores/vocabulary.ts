import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '@/services/api';
import { getSpeechUrl } from '@/utils/audio';
import { runOptimisticChat } from '@/utils/chat';
import { useExampleImagesStore } from '@/stores/exampleImages';
import type { SearchResult, VocabularyEntry } from '@/types/models';

/** Vocabulary notebook: search, saved words, notes, word chat and audio. */
export const useVocabularyStore = defineStore('vocabulary', () => {
  const items = ref<VocabularyEntry[]>([]);
  const selectedId = ref('');
  const searchResult = ref<SearchResult | null>(null);
  const loading = ref(false);
  const searching = ref(false);
  const savingWord = ref(false);

  const selectedWord = computed(() => items.value.find((item) => item.id === selectedId.value) ?? null);

  function replaceWord(entry: VocabularyEntry) {
    items.value = items.value.map((item) => (item.id === entry.id ? entry : item));
  }

  function updateWord(id: string, update: (entry: VocabularyEntry) => VocabularyEntry) {
    items.value = items.value.map((item) => (item.id === id ? update(item) : item));
  }

  /** Replace the whole list (e.g. with the familiarity updates of a finished quiz). */
  function setItems(entries: VocabularyEntry[]) {
    items.value = entries;
  }

  async function fetchVocabulary() {
    loading.value = true;
    try {
      items.value = await api.getVocabulary();
      if (!selectedId.value && items.value.length > 0) {
        selectedId.value = items.value[0].id;
      }
    } finally {
      loading.value = false;
    }
  }

  async function selectWord(id: string) {
    selectedId.value = id;
    replaceWord(await api.getWord(id));
  }

  async function searchWord(query: string) {
    searching.value = true;
    try {
      searchResult.value = await api.searchWord(query);
      // Warm the pronunciation in the background.
      void getSpeechUrl(searchResult.value.ttsText).catch(() => undefined);
    } finally {
      searching.value = false;
    }
  }

  async function saveWord() {
    if (!searchResult.value?.found) {
      throw new Error('Cannot save because the word was not found.');
    }

    savingWord.value = true;
    try {
      const data = await api.saveWord(searchResult.value);
      items.value = await api.getVocabulary();
      selectedId.value = data.entry.id;
      // Auto Generation queued the example images: show them as generating.
      if (data.created && data.pendingImages.length > 0) {
        useExampleImagesStore().markLoading(data.pendingImages);
      }
      return data;
    } finally {
      savingWord.value = false;
    }
  }

  async function saveNote(id: string, note: string) {
    const entry = await api.updateWordNote(id, note);
    replaceWord(entry);
    return entry;
  }

  async function sendChatMessage(message: string) {
    const wordId = selectedId.value;
    if (!wordId) {
      throw new Error('No word selected.');
    }

    await runOptimisticChat(
      (update) => updateWord(wordId, (entry) => ({ ...entry, chatHistory: update(entry.chatHistory) })),
      message,
      (onDelta) => api.streamWordChat(wordId, message, onDelta),
    );
  }

  async function clearChatHistory() {
    if (!selectedId.value) {
      throw new Error('No word selected.');
    }
    replaceWord(await api.clearWordChat(selectedId.value));
  }

  async function deleteWord(id: string) {
    await api.deleteWord(id);
    items.value = items.value.filter((item) => item.id !== id);
    if (selectedId.value === id) {
      selectedId.value = items.value[0]?.id ?? '';
    }
  }

  /** Pronunciation URL: stored clip → bundled recording → TTS (decided by the server). */
  async function wordAudioUrl(id: string, force = false) {
    const { audioUrl, audioFile } = await api.wordAudio(id, force);
    updateWord(id, (entry) => ({ ...entry, audioFile: audioFile ?? undefined }));
    return audioUrl;
  }

  return {
    items,
    selectedId,
    selectedWord,
    searchResult,
    loading,
    searching,
    savingWord,
    replaceWord,
    setItems,
    fetchVocabulary,
    selectWord,
    searchWord,
    saveWord,
    saveNote,
    sendChatMessage,
    clearChatHistory,
    deleteWord,
    wordAudioUrl,
  };
});
