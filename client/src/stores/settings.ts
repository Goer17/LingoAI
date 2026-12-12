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

  async function saveSettings() {
    // Never write defaults: a form that has not loaded yet would reset every
    // setting to its hard-coded initial value.
    if (!loaded.value) {
      await fetchSettings();
    }

    saving.value = true;
    try {
      const { updatedAt: _ignored, ...payload } = form;
      applyData(await api.saveSettings(payload));
    } finally {
      saving.value = false;
    }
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
