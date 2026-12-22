<template>
  <section class="vocabulary-page">
    <div class="card listening-input-card">
      <div class="section-heading">
        <p class="eyebrow">Listening</p>
        <h2>Add Practice Sentences</h2>
      </div>

      <div class="group-bar">
        <div class="group-selector">
          <label class="field" style="margin-bottom: 0;">
            <span>Group</span>
            <select v-model="activeGroupId">
              <option v-for="group in store.groups" :key="group.id" :value="group.id">
                {{ group.name }}
              </option>
            </select>
          </label>
        </div>
        <form class="new-group-form" @submit.prevent="handleCreateGroup">
          <input
            v-model="newGroupName"
            type="text"
            placeholder="New group name"
            :disabled="creatingGroup"
          />
          <button
            class="button button-secondary"
            type="submit"
            :disabled="creatingGroup || !newGroupName.trim()"
          >
            {{ creatingGroup ? 'Creating...' : 'Create Group' }}
          </button>
        </form>
        <button
          v-if="store.selectedGroup && store.selectedGroup.name !== 'Default'"
          class="button button-secondary delete-group-btn"
          type="button"
          :class="{ confirm: deleteGroupConfirm }"
          @click="handleDeleteGroupClick"
        >
          {{ deleteGroupConfirm ? 'Confirm Delete' : 'Delete Group' }}
        </button>
      </div>

      <form class="listening-form" @submit.prevent="handleAddSentence">
        <input
          v-model="sentenceInput"
          type="text"
          placeholder="Type an English sentence for listening practice"
          :disabled="adding"
        />
        <button class="button button-primary" type="submit" :disabled="adding || !sentenceInput.trim()">
          {{ adding ? 'Adding...' : 'Add Sentence' }}
        </button>
      </form>
    </div>

    <p v-if="message" class="success-text">{{ message }}</p>
    <p v-if="error" class="error-text">{{ error }}</p>

    <section class="card listening-list-card">
      <div class="workspace-grid listening-grid">
        <div class="card list-card">
          <div class="inline-heading">
            <h3>Sentence Bank</h3>
            <span class="muted-text">{{ activeItems.length }} items</span>
          </div>

          <p v-if="store.items.length === 0" class="empty-copy">
            No listening sentences yet{{ store.selectedGroup ? ' in this group' : '' }}.
          </p>

          <div v-else class="list-scroller">
            <button
              v-for="item in activeItems"
              :key="item.id"
              class="word-row"
              :class="{ active: store.selectedId === item.id }"
              type="button"
              @click="store.select(item.id)"
            >
              <div class="task-main sentence-item-main">
                <p class="sentence-item-text">{{ item.sentence }}</p>
                <p class="muted-text sentence-item-familiarity">
                  Familiarity: {{ item.familiarity }}
                </p>
              </div>
            </button>

            <p v-if="activeItems.length === 0" class="empty-copy">
              All sentences in this group are marked known.
            </p>

            <div v-if="knownItems.length > 0" class="known-collapse">
              <button
                type="button"
                class="known-collapse-toggle"
                :aria-expanded="showKnown"
                @click="showKnown = !showKnown"
              >
                <span class="known-collapse-label">
                  <ChevronDown v-if="showKnown" :size="15" />
                  <ChevronRight v-else :size="15" />
                  <span>Known</span>
                </span>
                <span class="known-collapse-count">{{ knownItems.length }}</span>
              </button>

              <div v-if="showKnown" class="known-collapse-list">
                <button
                  v-for="item in knownItems"
                  :key="item.id"
                  class="word-row is-known"
                  :class="{ active: store.selectedId === item.id }"
                  type="button"
                  @click="store.select(item.id)"
                >
                  <div class="task-main sentence-item-main">
                    <p class="sentence-item-text">{{ item.sentence }}</p>
                    <p class="muted-text sentence-item-familiarity">Known</p>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
        <SentenceDetailPanel
          :sentence="store.selected"
          :loading="chatLoading"
          editable
          @play-audio="playSelectedSentence"
          @regenerate-audio="regenerateSelectedAudio"
          @save-note="handleSaveNote"
          @send-chat="handleSendChat"
          @clear-chat="handleClearChat"
          @delete="handleDeleteSentence"
          @update-sentence="handleUpdateSentence"
        />
      </div>
    </section>

    <div class="learning-bar">
      <div>
        <p class="eyebrow">Practice</p>
        <h2>Generate a Listening Practice</h2>
      </div>
      <div class="learning-bar-actions">
        <button
          class="button button-primary"
          type="button"
          :disabled="taskLoading"
          @click="startLearning()"
        >
          {{ taskLoading ? 'Preparing...' : 'Practice (All)' }}
        </button>
        <button
          v-if="activeItems.length > 0"
          class="button button-secondary"
          type="button"
          :disabled="taskLoading"
          @click="startLearning(store.selectedGroupId)"
        >
          {{ taskLoading ? 'Preparing...' : `Practice (${store.selectedGroup?.name ?? 'Group'})` }}
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ChevronDown, ChevronRight } from 'lucide-vue-next';
import SentenceDetailPanel from '@/components/SentenceDetailPanel.vue';
import { useListeningStore } from '@/stores/listening';
import { useTasksStore } from '@/stores/tasks';
import { freshUrl, playAudio } from '@/utils/audio';

const store = useListeningStore();
const tasksStore = useTasksStore();
const router = useRouter();
const sentenceInput = ref('');
const error = ref('');
const message = ref('');
const adding = ref(false);
const taskLoading = ref(false);
const chatLoading = ref(false);
const creatingGroup = ref(false);
const deleteGroupConfirm = ref(false);
const newGroupName = ref('');

const showKnown = ref(false);
const activeItems = computed(() => store.items.filter((item) => !item.known));
const knownItems = computed(() => store.items.filter((item) => Boolean(item.known)));

watch(
  () => store.selectedGroupId,
  () => {
    showKnown.value = false;
  },
);

const activeGroupId = computed({
  get: () => store.selectedGroupId,
  set: (id: string) => {
    deleteGroupConfirm.value = false;
    void store.selectGroup(id);
  },
});

onMounted(async () => {
  try {
    await store.fetchGroups();
    await store.fetchItems();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load listening sentences.';
  }
});

async function handleCreateGroup() {
  const name = newGroupName.value.trim();
  if (!name) {
    return;
  }

  error.value = '';
  message.value = '';
  creatingGroup.value = true;
  try {
    const data = await store.createGroup(name);
    message.value = data.created ? `Group "${data.group.name}" created.` : `Group "${data.group.name}" already exists.`;
    newGroupName.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to create group.';
  } finally {
    creatingGroup.value = false;
  }
}

async function handleDeleteGroupClick() {
  if (!deleteGroupConfirm.value) {
    deleteGroupConfirm.value = true;
    return;
  }

  error.value = '';
  try {
    await store.deleteGroup(store.selectedGroupId);
    message.value = 'Group deleted. Sentences moved to Default.';
    deleteGroupConfirm.value = false;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to delete group.';
  }
}

async function handleAddSentence() {
  const sentence = sentenceInput.value.trim();
  if (!sentence) {
    return;
  }

  error.value = '';
  message.value = '';
  adding.value = true;
  try {
    const data = await store.addSentence(sentence);
    message.value = data.created ? 'Sentence added.' : 'Sentence already exists.';
    sentenceInput.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to add sentence.';
  } finally {
    adding.value = false;
  }
}

async function playSelectedSentence() {
  const sentence = store.selected;
  if (!sentence) {
    return;
  }

  error.value = '';
  try {
    await playAudio(await store.audioUrl(sentence.id));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio playback failed.';
  }
}

async function regenerateSelectedAudio() {
  const sentence = store.selected;
  if (!sentence) {
    return;
  }

  error.value = '';
  try {
    await playAudio(freshUrl(await store.audioUrl(sentence.id, true)));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio regeneration failed.';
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

async function handleUpdateSentence(sentence: string) {
  if (!store.selectedId) {
    return;
  }
  error.value = '';
  message.value = '';
  try {
    await store.updateSentence(store.selectedId, sentence);
    message.value = 'Sentence updated.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to update sentence.';
  }
}

async function handleDeleteSentence(id: string) {
  error.value = '';
  message.value = '';
  try {
    await store.deleteSentence(id);
    message.value = 'Sentence deleted.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to delete sentence.';
  }
}

async function startLearning(groupId?: string) {
  error.value = '';
  taskLoading.value = true;
  try {
    await tasksStore.createListeningTask(groupId);
    await router.push('/tasks');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to create listening task.';
  } finally {
    taskLoading.value = false;
  }
}
</script>

<style scoped>
.group-bar {
  display: flex;
  align-items: flex-end;
  gap: 0.75rem;
  margin-bottom: 1rem;
  flex-wrap: wrap;
}

.group-selector {
  flex: 0 0 auto;
  width: 200px;
}

.new-group-form {
  display: flex;
  gap: 0.5rem;
  align-items: flex-end;
  flex: 1;
  min-width: 250px;
}

.new-group-form input {
  flex: 1;
}

.delete-group-btn.confirm {
  background: var(--color-error, #dc2626);
  color: #fff;
  border-color: var(--color-error, #dc2626);
}

.learning-bar-actions {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
}
</style>
