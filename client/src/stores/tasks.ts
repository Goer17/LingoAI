import { ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '@/services/api';
import type { LearningTask, MistakeEntry } from '@/types/models';

/** Background learning tasks queue and mistake notebook. */
export const useTasksStore = defineStore('tasks', () => {
  const tasks = ref<LearningTask[]>([]);
  const mistakes = ref<MistakeEntry[]>([]);
  const loading = ref(false);

  function prependTask(task: LearningTask) {
    tasks.value = [task, ...tasks.value.filter((item) => item.id !== task.id)];
    return task;
  }

  async function fetchTasks() {
    loading.value = true;
    try {
      const data = await api.getTasks();
      tasks.value = data.tasks;
      mistakes.value = data.mistakes;
    } finally {
      loading.value = false;
    }
  }

  async function createVocabularyTask() {
    return prependTask(await api.createVocabularyTask());
  }

  async function createListeningTask(groupId?: string) {
    return prependTask(await api.createListeningTask(groupId));
  }

  async function createExpressionTask(topicId?: string) {
    return prependTask(await api.createExpressionTask(topicId));
  }

  async function retryTask(taskId: string) {
    const updated = await api.retryTask(taskId);
    tasks.value = tasks.value.map((item) => (item.id === updated.id ? updated : item));
    return updated;
  }

  async function deleteTask(taskId: string) {
    await api.deleteTask(taskId);
    tasks.value = tasks.value.filter((item) => item.id !== taskId);
  }

  async function startMistakeReview() {
    const { sessionId } = await api.startMistakeReview();
    return sessionId;
  }

  return {
    tasks,
    mistakes,
    loading,
    fetchTasks,
    createVocabularyTask,
    createListeningTask,
    createExpressionTask,
    retryTask,
    deleteTask,
    startMistakeReview,
  };
});
