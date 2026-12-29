import { reactive, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '@/services/api';
import type { SettingsForm } from '@/types/models';

function emptyForm(): SettingsForm {
  return {
    models: {
      language: { entries: [], activeIds: [] },
      audio: { entries: [], activeIds: [] },
      image: { entries: [], activeIds: [] },
    },
    autoImageGeneration: false,
    quizMaxQuestions: { vocabulary: 10, listening: 10 },
    autoDailyQuiz: false,
    quizFeedbackSound: true,
    expressionMaxQuestions: 20,
    updatedAt: null,
  };
}

export const useSettingsStore = defineStore('settings', () => {
  const form = reactive<SettingsForm>(emptyForm());
  const loading = ref(false);
  const saving = ref(false);
  /** True once the server payload has been applied to the form. */
  const loaded = ref(false);

  function applyData(data: SettingsForm) {
    // The server always returns a complete, normalized settings object.
    Object.assign(form, data);
    loaded.value = true;
  }

  async function fetchSettings() {
    loading.value = true;
    try {
      applyData(await api.getSettings());
    } finally {
      loading.value = false;
    }
  }

  let savePromise: Promise<void> | null = null;
  let dirtyAfterSave = false;

  async function saveSettings() {
    // Never write defaults: a form that has not loaded yet would reset every
    // setting to its hard-coded initial value.
    if (!loaded.value) {
      await fetchSettings();
    }

    if (savePromise) {
      dirtyAfterSave = true;
      return savePromise;
    }

    saving.value = true;
    savePromise = (async () => {
      try {
        do {
          dirtyAfterSave = false;
          const { updatedAt: _ignored, ...payload } = form;
          const saved = await api.saveSettings(payload);
          if (!dirtyAfterSave) {
            applyData(saved);
          }
        } while (dirtyAfterSave);
      } finally {
        saving.value = false;
        savePromise = null;
      }
    })();
    return savePromise;
  }

  return {
    form,
    loading,
    saving,
    loaded,
    fetchSettings,
    saveSettings,
  };
});
