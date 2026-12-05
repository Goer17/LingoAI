import { reactive, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '@/services/api';
function emptyForm() {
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
/**
 * Normalize a category received from the server into `{ entries, activeIds }`.
 * Tolerates the legacy single-selection format (`activeId`) and missing
 * categories so the settings page never crashes on stale payloads.
 */
function normalizeCategory(raw) {
    if (!raw || !Array.isArray(raw.entries)) {
        return { entries: [], activeIds: [] };
    }
    const entries = raw.entries;
    const knownIds = new Set(entries.map((entry) => entry.id));
    let activeIds = Array.isArray(raw.activeIds)
        ? [...new Set(raw.activeIds.filter((id) => typeof id === 'string' && knownIds.has(id)))]
        : [];
    if (activeIds.length === 0 && typeof raw.activeId === 'string' && knownIds.has(raw.activeId)) {
        activeIds = [raw.activeId];
    }
    return { entries, activeIds };
}
export const useSettingsStore = defineStore('settings', () => {
    const form = reactive(emptyForm());
    const loading = ref(false);
    const saving = ref(false);
    /** True once the server payload has been applied to the form. */
    const loaded = ref(false);
    function applyData(data) {
        form.models = {
            language: normalizeCategory(data.models?.language),
            audio: normalizeCategory(data.models?.audio),
            image: normalizeCategory(data.models?.image),
        };
        form.autoImageGeneration = data.autoImageGeneration ?? false;
        form.quizMaxQuestions = data.quizMaxQuestions ?? { vocabulary: 10, listening: 10 };
        form.autoDailyQuiz = data.autoDailyQuiz ?? false;
        form.quizFeedbackSound = data.quizFeedbackSound ?? true;
        form.expressionMaxQuestions = data.expressionMaxQuestions ?? 20;
        form.updatedAt = data.updatedAt;
        loaded.value = true;
    }
    async function fetchSettings() {
        loading.value = true;
        try {
            const data = await api.getSettings();
            applyData(data);
        }
        finally {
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
            const data = await api.saveSettings({
                models: form.models,
                autoImageGeneration: form.autoImageGeneration,
                quizMaxQuestions: form.quizMaxQuestions,
                autoDailyQuiz: form.autoDailyQuiz,
                quizFeedbackSound: form.quizFeedbackSound,
                expressionMaxQuestions: form.expressionMaxQuestions,
            });
            applyData(data);
        }
        finally {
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
