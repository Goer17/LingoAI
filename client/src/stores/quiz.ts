import { ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '@/services/api';
import { useListeningStore } from '@/stores/listening';
import { useVocabularyStore } from '@/stores/vocabulary';
import type { QuizSession } from '@/types/models';

/** Active quiz session state and answer submission. */
export const useQuizStore = defineStore('quiz', () => {
  const session = ref<QuizSession | null>(null);

  async function load(id: string) {
    session.value = await api.getQuiz(id);
    return session.value;
  }

  function setSession(next: QuizSession) {
    session.value = next;
  }

  async function submitAnswer(questionId: string, response: string) {
    if (!session.value) {
      throw new Error('No quiz session loaded.');
    }

    const data = await api.submitQuizAnswer(session.value.id, questionId, response);
    session.value = data.session;
    if (data.vocabulary) {
      useVocabularyStore().setItems(data.vocabulary);
    }
    if (data.listening) {
      useListeningStore().applyEntries(data.listening);
    }
    return data;
  }

  return {
    session,
    load,
    setSession,
    submitAnswer,
  };
});
