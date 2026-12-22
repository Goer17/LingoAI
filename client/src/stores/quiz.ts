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

  function clear() {
    session.value = null;
  }

  function setSession(next: QuizSession) {
    session.value = next;
  }

  /**
   * Merge an async server session update (e.g. image regeneration or appeal)
   * without ever rolling back answers or progress recorded while it was in flight.
   */
  function mergeSessionUpdate(next: QuizSession) {
    const current = session.value;
    if (!current || current.id !== next.id) {
      return;
    }
    if (next.answers.length >= current.answers.length) {
      session.value = next;
      return;
    }

    const updatedQuestions = new Map(next.questions.map((item) => [item.id, item]));
    const updatedAnswers = new Map(next.answers.map((item) => [item.questionId, item]));
    session.value = {
      ...current,
      questions: current.questions.map((item) => updatedQuestions.get(item.id) ?? item),
      answers: current.answers.map((item) => {
        const incoming = updatedAnswers.get(item.questionId);
        return incoming && incoming.isCorrect ? { ...item, isCorrect: true } : item;
      }),
    };
  }

  /** Patch one question's imageUrl without touching other questions or answers. */
  function patchQuestionImage(sessionId: string, questionId: string, imageUrl: string) {
    const current = session.value;
    if (!current || current.id !== sessionId) {
      return;
    }
    session.value = {
      ...current,
      questions: current.questions.map((item) => (
        item.id === questionId ? { ...item, imageUrl } : item
      )),
    };
  }

  async function submitAnswer(questionId: string, response: string, blankAnswers?: string[]) {
    if (!session.value) {
      throw new Error('No quiz session loaded.');
    }

    const data = await api.submitQuizAnswer(session.value.id, questionId, response, blankAnswers);
    session.value = data.session;
    if (data.vocabulary) {
      useVocabularyStore().setItems(data.vocabulary);
    } else if (data.updatedWord) {
      useVocabularyStore().replaceWord(data.updatedWord);
    }
    if (data.listening) {
      useListeningStore().applyEntries(data.listening);
    } else if (data.updatedListening) {
      useListeningStore().replaceEntry(data.updatedListening);
    }
    return data;
  }

  return {
    session,
    load,
    clear,
    setSession,
    mergeSessionUpdate,
    patchQuestionImage,
    submitAnswer,
  };
});
