import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '@/services/api';
import { runOptimisticChat } from '@/utils/chat';
import type { ListeningEntry, ListeningGroup } from '@/types/models';

/** Listening sentence bank, grouped by topic. */
export const useListeningStore = defineStore('listening', () => {
  const items = ref<ListeningEntry[]>([]);
  const groups = ref<ListeningGroup[]>([]);
  const selectedId = ref('');
  const selectedGroupId = ref('');

  const selected = computed(() => items.value.find((item) => item.id === selectedId.value) ?? null);
  const selectedGroup = computed(() => groups.value.find((group) => group.id === selectedGroupId.value) ?? null);

  function replaceEntry(entry: ListeningEntry) {
    items.value = items.value.map((item) => (item.id === entry.id ? entry : item));
  }

  function updateEntry(id: string, update: (entry: ListeningEntry) => ListeningEntry) {
    items.value = items.value.map((item) => (item.id === id ? update(item) : item));
  }

  /** Apply the familiarity updates of a finished quiz (the server sends every sentence). */
  function applyEntries(entries: ListeningEntry[]) {
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    items.value = items.value.map((item) => byId.get(item.id) ?? item);
  }

  async function fetchItems() {
    items.value = await api.getListening(selectedGroupId.value || undefined);
    if (!items.value.some((item) => item.id === selectedId.value)) {
      selectedId.value = items.value[0]?.id ?? '';
    }
  }

  async function fetchGroups() {
    groups.value = await api.getListeningGroups();
    if (!selectedGroupId.value && groups.value.length > 0) {
      selectedGroupId.value = groups.value[0].id;
    }
  }

  async function selectGroup(id: string) {
    selectedGroupId.value = id;
    await fetchItems();
  }

  async function createGroup(name: string) {
    const data = await api.createListeningGroup(name);
    groups.value = await api.getListeningGroups();
    if (data.created) {
      await selectGroup(data.group.id);
    }
    return data;
  }

  async function deleteGroup(id: string) {
    await api.deleteListeningGroup(id);
    groups.value = await api.getListeningGroups();
    if (selectedGroupId.value === id) {
      await selectGroup(groups.value[0]?.id ?? '');
    }
  }

  function select(id: string) {
    selectedId.value = id;
  }

  async function addSentence(sentence: string) {
    const data = await api.addListeningSentence(sentence, selectedGroupId.value || undefined);
    await fetchItems();
    selectedId.value = data.entry.id;
    return data;
  }

  async function deleteSentence(id: string) {
    await api.deleteListeningSentence(id);
    items.value = items.value.filter((item) => item.id !== id);
    if (selectedId.value === id) {
      selectedId.value = items.value[0]?.id ?? '';
    }
  }

  /** Rewrite a sentence; the server drops its stale audio. */
  async function updateSentence(id: string, text: string) {
    const entry = await api.updateListeningSentence(id, text);
    replaceEntry(entry);
    return entry;
  }

  async function saveNote(id: string, note: string) {
    const entry = await api.updateListeningNote(id, note);
    replaceEntry(entry);
    return entry;
  }

  async function sendChatMessage(message: string) {
    const entryId = selectedId.value;
    if (!entryId) {
      throw new Error('No sentence selected.');
    }

    await runOptimisticChat(
      (update) => updateEntry(entryId, (entry) => ({ ...entry, chatHistory: update(entry.chatHistory) })),
      message,
      (onDelta) => api.streamListeningChat(entryId, message, onDelta),
    );
  }

  async function clearChatHistory() {
    if (!selectedId.value) {
      throw new Error('No sentence selected.');
    }
    replaceEntry(await api.clearListeningChat(selectedId.value));
  }

  /** Audio URL for a sentence (generated on first use); `force` re-synthesizes it. */
  async function audioUrl(id: string, force = false) {
    const result = await api.listeningAudio(id, force);
    updateEntry(id, (entry) => ({ ...entry, audioFile: result.audioFile ?? undefined }));
    return result.audioUrl;
  }

  return {
    items,
    groups,
    selectedId,
    selectedGroupId,
    selected,
    selectedGroup,
    replaceEntry,
    applyEntries,
    fetchItems,
    fetchGroups,
    selectGroup,
    createGroup,
    deleteGroup,
    select,
    addSentence,
    deleteSentence,
    updateSentence,
    saveNote,
    sendChatMessage,
    clearChatHistory,
    audioUrl,
  };
});
