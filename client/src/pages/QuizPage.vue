<template>
  <div class="quiz-page">
    <section v-if="showSummary" class="quiz-summary card">
      <p class="eyebrow">Session Complete</p>
      <h1>[{{ score }} / {{ total }}]</h1>
      <p class="subtle-copy">Familiarity has been updated based on your answers.</p>
      <RouterLink class="button button-primary" :to="summaryBackTo">{{ summaryLabel }}</RouterLink>
    </section>

    <template v-else>
      <QuizCard
        ref="quizCardRef"
        v-model="answer"
        :submitted-answer="submittedAnswer"
        :submitted-listening-answers="submittedListeningAnswers"
        :feedback="feedback"
        :feedback-is-correct="feedbackIsCorrect"
        :question="displayQuestion"
        :index="displayIndex"
        :total="total"
        :submitting="submitting"
        :awaiting-next="awaitingNext"
        :regenerating-image="regeneratingImage"
        :judge-reason="judgeReason"
        :judge-polished="judgePolished"
        :source-type="store.quizSession?.sourceType ?? 'vocabulary_task'"
        @submit="submit"
        @play-audio="playAudio"
        @regenerate-image="regenerateQuestionImage"
      />
      <div v-if="awaitingNext && displayQuestion" class="quiz-answer-stack">
        <WordDetailPanel
          v-if="answerWordEntry"
          :word="answerWordEntry"
          :show-chinese="showChinese"
          :loading="false"
          :has-common-audio="!!answerCommonUrl"
          :hide-note="true"
          :hide-chat="true"
          :hide-delete="true"
          @toggle-translation="showChinese = !showChinese"
          @play-audio="playAnswerWordAudio"
          @regenerate-audio="regenerateAnswerWordAudio"
        />
        <SentenceDetailPanel
          v-else-if="answerSentenceEntry"
          :sentence="answerSentenceEntry"
          :loading="false"
          :hide-note="true"
          :hide-chat="true"
          :hide-delete="true"
          @play-audio="playAnswerSentenceAudio"
          @regenerate-audio="regenerateAnswerSentenceAudio"
        />
        <section
          v-else-if="displayQuestion.type === 'listening' && store.quizSession?.sourceType !== 'vocabulary_task'"
          class="card quiz-sentence-card"
        >
          <p class="eyebrow">Sentence</p>
          <p class="quiz-sentence-text">{{ answerSentenceText }}</p>
        </section>
        <label v-if="noteTarget" class="card quiz-note-card field">
          <span class="eyebrow">Note</span>
          <textarea
            v-model="noteDraft"
            rows="3"
            placeholder="Add your own note..."
            :disabled="noteSaving"
            @change="saveNote"
          />
          <span v-if="noteSaving" class="subtle-copy quiz-note-status">Saving...</span>
          <span v-else-if="noteError" class="error-text quiz-note-status">{{ noteError }}</span>
        </label>
      </div>
      <QuizChatBox
        v-if="awaitingNext && displayQuestion"
        ref="tutorChatRef"
        :session-id="store.quizSession?.id ?? ''"
        :question-id="displayQuestion.id"
        :word="displayQuestion.word"
        :sentence="displayQuestion.sentence"
        :type="displayQuestion.type"
        :answer="displayQuestion.answer"
        :user-response="submittedAnswer"
        :is-correct="feedbackIsCorrect"
        :can-appeal="canAppeal"
        :question-index="displayIndex"
        @appeal-resolved="handleAppealResolved"
        @dismiss="quizCardRef?.focusNextControl()"
      />
      <p v-if="error" class="error-text quiz-error">{{ error }}</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import type { ListeningEntry, QuizQuestion, QuizSession } from '@/types/models';
import { RouterLink, useRoute } from 'vue-router';
import QuizCard from '@/components/QuizCard.vue';
import QuizChatBox from '@/components/QuizChatBox.vue';
import SentenceDetailPanel from '@/components/SentenceDetailPanel.vue';
import WordDetailPanel from '@/components/WordDetailPanel.vue';
import { api } from '@/services/api';
import { useSettingsStore } from '@/stores/settings';
import { useVocabularyStore } from '@/stores/vocabulary';
import { buildMediaUrl, clearCachedMediaUrl, getStoredMediaAudioUrl } from '@/utils/audioCache';
import { playFeedbackSound, unlockFeedbackSound } from '@/utils/feedbackSound';

function normalizeWord(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

const route = useRoute();
const store = useVocabularyStore();
const settingsStore = useSettingsStore();
/** Answer cues can be switched off on the Settings page (default on). */
const soundEnabled = computed(() => settingsStore.form.quizFeedbackSound !== false);

function playCue(cue: 'correct' | 'incorrect') {
  if (soundEnabled.value) {
    playFeedbackSound(cue);
  }
}
const answer = ref('');
const error = ref('');
const submitting = ref(false);
const feedback = ref('');
const feedbackIsCorrect = ref(false);
const awaitingNext = ref(false);
const frozenQuestion = ref<QuizQuestion | null>(null);
const submittedAnswer = ref('');
const submittedListeningAnswers = ref<string[]>([]);
const lastAutoPlayedQuestionId = ref('');
const autoPlayArmed = ref(true);
const showChinese = ref(false);
const answerCommonUrl = ref<string | null>(null);
const listeningEntries = ref<ListeningEntry[]>([]);
const noteDraft = ref('');
const noteSaving = ref(false);
const noteError = ref('');
const regeneratingImage = ref(false);
const judgeReason = ref('');
const judgePolished = ref('');
const audioVersions = reactive<Record<string, number>>({});
const tutorChatRef = ref<{ focusInput: () => void } | null>(null);
const quizCardRef = ref<{ focusNextControl: () => void } | null>(null);

onMounted(async () => {
  // Unlock the feedback AudioContext on the first real gesture so the cue can
  // play from the async submit handler (see utils/feedbackSound.ts).
  const unlock = () => {
    if (soundEnabled.value) {
      unlockFeedbackSound();
    }
  };
  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true });
  window.addEventListener('keydown', handleQuizKeydown);

  // The cue setting lives in the server settings payload; load it so a quiz
  // opened directly (e.g. from a bookmark) honours it.
  void settingsStore.fetchSettings().catch(() => undefined);

  try {
    await store.loadQuiz(String(route.params.id));
    if (store.items.length === 0) {
      await store.fetchVocabulary().catch(() => undefined);
    }

    const needsListeningEntries = store.quizSession?.questions.some(
      (question) => question.type === 'listening',
    );
    if (needsListeningEntries) {
      if (store.listeningItems.length > 0) {
        listeningEntries.value = [...store.listeningItems];
      } else {
        listeningEntries.value = await api.getListening().catch(() => []);
      }
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load quiz.';
  }
});

const currentIndex = computed(() => store.quizSession?.currentIndex ?? 0);
const currentQuestion = computed(() => {
  if (!store.quizSession) {
    return null;
  }
  return store.quizSession.questions[currentIndex.value] ?? null;
});
const total = computed(() => store.quizSession?.questions.length ?? 0);
const completed = computed(() => Boolean(store.quizSession?.completed));
const showSummary = computed(() => completed.value && !awaitingNext.value);
const score = computed(() => store.quizSession?.answers.filter((item) => item.isCorrect).length ?? 0);
const displayQuestion = computed(() => {
  if (awaitingNext.value || submitting.value) {
    return frozenQuestion.value ?? currentQuestion.value;
  }

  return currentQuestion.value;
});
const summaryBackTo = computed(() => store.quizSession?.sourceType ? '/tasks' : '/vocabulary');
const summaryLabel = computed(() => store.quizSession?.sourceType ? 'Back to Tasks' : 'Back to Vocabulary');
const displayIndex = computed(() => {
  if (!awaitingNext.value) {
    return currentIndex.value;
  }

  return Math.max(currentIndex.value - 1, 0);
});
const answerWordEntry = computed(() => {
  const question = displayQuestion.value;
  if (!awaitingNext.value || !question?.word) {
    return null;
  }

  // Vocabulary quizzes mix fill_blank and listening questions, and both reveal
  // the target word card. listening_task questions store the whole sentence in
  // `word`, so they fall through to the sentence card instead.
  if (question.type === 'listening' && store.quizSession?.sourceType === 'listening_task') {
    return null;
  }

  const target = normalizeWord(question.word);
  if (!target) {
    return null;
  }

  return store.items.find((item) => normalizeWord(item.text) === target) ?? null;
});
const answerSentenceEntry = computed(() => {
  const question = displayQuestion.value;
  if (!awaitingNext.value || question?.type !== 'listening') {
    return null;
  }

  const target = question.sentence.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!target) {
    return null;
  }

  const candidates = [
    ...store.listeningItems,
    ...listeningEntries.value,
  ];
  return candidates.find((item) => (
    item.sentence.trim().replace(/\s+/g, ' ').toLowerCase() === target
  )) ?? null;
});
const answerSentenceText = computed(() => (
  answerSentenceEntry.value?.sentence ?? displayQuestion.value?.sentence ?? ''
));
const noteTarget = computed(() => {
  const word = answerWordEntry.value;
  if (word) {
    return { kind: 'word' as const, id: word.id, note: word.note ?? '' };
  }

  const sentence = answerSentenceEntry.value;
  if (sentence) {
    return { kind: 'listening' as const, id: sentence.id, note: sentence.note ?? '' };
  }

  return null;
});
const canAppeal = computed(() => {
  const question = displayQuestion.value;
  if (!question || feedbackIsCorrect.value) return false;
  // Listening questions always get an appeal after a wrong answer. Keep the
  // existing image-only rule for fill-in-the-blank questions.
  return question.type === 'listening' || (question.type === 'fill_blank' && Boolean(question.imageUrl));
});

async function submit(payload?: { response: string; blankAnswers: string[] }) {
  if (submitting.value) {
    return;
  }

  if (awaitingNext.value) {
    autoPlayArmed.value = true;
    awaitingNext.value = false;
    frozenQuestion.value = null;
    submittedAnswer.value = '';
    submittedListeningAnswers.value = [];
    feedback.value = '';
    answer.value = '';
    judgeReason.value = '';
    judgePolished.value = '';
    return;
  }

  const question = currentQuestion.value;
  const response = question?.type === 'listening' && payload?.response
    ? payload.response.trim()
    : answer.value.trim();
  if (!question || !response) {
    return;
  }

  error.value = '';
  feedback.value = '';
  submitting.value = true;
  autoPlayArmed.value = false;
  frozenQuestion.value = question;
  try {
    const data = await store.submitQuizAnswer(question.id, response);
    const answerRecord = data.session.answers.find((item) => item.questionId === question.id);
    submittedAnswer.value = response;
    submittedListeningAnswers.value = payload?.blankAnswers ? [...payload.blankAnswers] : [];
    awaitingNext.value = true;
    const nextHint = data.session.completed
      ? 'Press Enter again to finish.'
      : 'Press Enter again for next question.';

    judgeReason.value = answerRecord?.reason ?? '';
    judgePolished.value = answerRecord?.corrected ?? '';

    if (answerRecord?.isCorrect) {
      feedbackIsCorrect.value = true;
      feedback.value = nextHint;
      playCue('correct');
    } else {
      feedbackIsCorrect.value = false;
      feedback.value = nextHint;
      playCue('incorrect');
    }
  } catch (err) {
    frozenQuestion.value = null;
    submittedListeningAnswers.value = [];
    error.value = err instanceof Error ? err.message : 'Failed to submit answer.';
  } finally {
    submitting.value = false;
  }
}

async function saveNote() {
  const target = noteTarget.value;
  if (!target || noteSaving.value) {
    return;
  }

  if (noteDraft.value === (target.note ?? '')) {
    return;
  }

  noteSaving.value = true;
  noteError.value = '';
  try {
    if (target.kind === 'word') {
      await store.saveWordNoteById(target.id, noteDraft.value);
    } else {
      const entry = await store.saveListeningNoteById(target.id, noteDraft.value);
      listeningEntries.value = listeningEntries.value.map((item) => (
        item.id === entry.id ? entry : item
      ));
    }
  } catch (err) {
    noteError.value = err instanceof Error ? err.message : 'Failed to save the note.';
    noteDraft.value = target.note ?? '';
  } finally {
    noteSaving.value = false;
  }
}

async function regenerateQuestionImage() {
  const question = displayQuestion.value;
  const session = store.quizSession;
  if (!question || !session || regeneratingImage.value) {
    return;
  }

  error.value = '';
  regeneratingImage.value = true;
  try {
    const data = await api.regenerateQuizQuestionImage(session.id, question.id);
    store.setQuizSession(data.session);
    if (frozenQuestion.value?.id === question.id) {
      frozenQuestion.value = { ...frozenQuestion.value, imageUrl: data.imageUrl };
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Image regeneration failed.';
  } finally {
    regeneratingImage.value = false;
  }
}

function handleAppealResolved(payload: { session: QuizSession; accepted: boolean }) {
  store.setQuizSession(payload.session);
  if (payload.accepted) {
    feedbackIsCorrect.value = true;
    feedback.value = payload.session.completed
      ? 'Press Enter again to finish.'
      : 'Press Enter again for next question.';
    playCue('correct');
  }
}

/**
 * Tab jumps to the tutor composer. Only while the tutor panel is mounted and
 * the press did not start inside it, so Tab still moves through the page (and
 * out of the composer) normally everywhere else.
 */
function handleQuizKeydown(event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }

  if (!tutorChatRef.value) {
    return;
  }

  const target = event.target as Element | null;
  if (target?.closest?.('.quiz-chat-float')) {
    return;
  }

  event.preventDefault();
  tutorChatRef.value.focusInput();
}

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleQuizKeydown);
});

watch(
  () => `${noteTarget.value?.kind ?? ''}:${noteTarget.value?.id ?? ''}`,
  () => {
    noteDraft.value = noteTarget.value?.note ?? '';
    noteError.value = '';
  },
  { immediate: true },
);

async function playAudio() {
  if (!displayQuestion.value?.audioUrl) {
    return;
  }

  const audio = new Audio(displayQuestion.value.audioUrl);
  try {
    await audio.play();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio playback failed.';
  }
}

async function playAnswerWordAudio() {
  const entry = answerWordEntry.value;
  if (!entry) {
    return;
  }

  error.value = '';
  try {
    if (answerCommonUrl.value) {
      await new Audio(answerCommonUrl.value).play();
      return;
    }

    const version = audioVersions[entry.id];
    const directUrl = version && entry.audioFile
      ? buildMediaUrl(entry.audioFile, version)
      : getStoredMediaAudioUrl(entry.audioFile);
    const audioUrl = directUrl || await store.ensureWordAudio(entry.id);
    await new Audio(audioUrl).play();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio playback failed.';
  }
}

async function regenerateAnswerWordAudio() {
  const entry = answerWordEntry.value;
  if (!entry) {
    return;
  }

  error.value = '';
  try {
    const { audioFile } = await api.regenerateWordAudio(entry.id);
    if (!audioFile) {
      return;
    }

    entry.audioFile = audioFile;
    clearCachedMediaUrl(audioFile);
    const version = (audioVersions[entry.id] ?? 0) + 1;
    audioVersions[entry.id] = version;
    await new Audio(buildMediaUrl(audioFile, version)).play();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio regeneration failed.';
  }
}

async function playAnswerSentenceAudio() {
  const entry = answerSentenceEntry.value;
  if (!entry) {
    return;
  }

  error.value = '';
  try {
    const directUrl = getStoredMediaAudioUrl(entry.audioFile);
    const audioUrl = directUrl || await store.ensureListeningAudio(entry.id);
    await new Audio(audioUrl).play();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio playback failed.';
  }
}

async function regenerateAnswerSentenceAudio() {
  const entry = answerSentenceEntry.value;
  if (!entry) {
    return;
  }

  error.value = '';
  try {
    const { audioFile } = await api.regenerateListeningAudio(entry.id);
    if (!audioFile) {
      return;
    }

    entry.audioFile = audioFile;
    clearCachedMediaUrl(audioFile);
    const version = (audioVersions[entry.id] ?? 0) + 1;
    audioVersions[entry.id] = version;
    await new Audio(buildMediaUrl(audioFile, version)).play();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Audio regeneration failed.';
  }
}

watch(
  () => answerWordEntry.value?.text ?? '',
  async (text) => {
    if (!text) {
      answerCommonUrl.value = null;
      return;
    }

    try {
      const { audioUrl } = await api.hasCommonAudio(text);
      answerCommonUrl.value = audioUrl;
    } catch {
      answerCommonUrl.value = null;
    }
  },
  { immediate: true },
);

watch(
  () => [displayQuestion.value?.id, awaitingNext.value] as const,
  async ([questionId, waiting]) => {
    const question = displayQuestion.value;
    if (!questionId || !question || waiting || !autoPlayArmed.value || question.type !== 'listening' || !question.audioUrl) {
      return;
    }

    if (lastAutoPlayedQuestionId.value === questionId) {
      return;
    }

    lastAutoPlayedQuestionId.value = questionId;
    try {
      const audio = new Audio(question.audioUrl);
      await audio.play();
    } catch {
      // Browser autoplay policies can block playback.
    }
  },
  { immediate: true },
);
</script>
