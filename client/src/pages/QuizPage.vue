<template>
  <div class="quiz-page">
    <div v-if="!showSummary && quizStore.session" class="quiz-timer-corner" aria-label="Elapsed time">
      <Clock :size="14" />
      <span>{{ formattedTotalTime }}</span>
    </div>

    <section v-if="showSummary" class="quiz-summary card">
      <p class="eyebrow">Session Complete</p>
      <h1>[{{ score }} / {{ total }}]</h1>
      <p v-if="totalElapsedMs > 0" class="quiz-summary-stats">
        <Clock :size="14" />
        <span>{{ formattedTotalTime }}</span>
      </p>
      <p class="subtle-copy">
        {{ quizStore.session?.sourceType === 'mistake_review'
          ? 'Mistake review complete. Solved items have been cleared from your mistake notebook.'
          : 'Familiarity has been updated based on your answers.' }}
      </p>
      <RouterLink class="button button-primary" to="/tasks">Back to Tasks</RouterLink>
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
        :source-type="quizStore.session?.sourceType ?? 'vocabulary_task'"
        @submit="submit"
        @play-audio="playQuestionAudio"
        @regenerate-image="regenerateQuestionImage"
      />
      <div v-if="awaitingNext && displayQuestion" class="quiz-answer-stack">
        <WordDetailPanel
          v-if="answerWordEntry"
          :word="answerWordEntry"
          :show-chinese="showChinese"
          :loading="false"
          :has-common-audio="Boolean(answerCommonUrl)"
          :hide-note="true"
          :hide-chat="true"
          :hide-delete="true"
          :familiarity-change="wordFamiliarityChange"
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
          :familiarity-change="listeningFamiliarityChange"
          @play-audio="playAnswerSentenceAudio"
          @regenerate-audio="regenerateAnswerSentenceAudio"
        />
        <section
          v-else-if="displayQuestion.type === 'listening' && quizStore.session?.sourceType !== 'vocabulary_task'"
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
        v-if="awaitingNext && frozenQuestion && answeredSessionId"
        :key="`${answeredSessionId}:${frozenQuestion.id}`"
        ref="tutorChatRef"
        :session-id="answeredSessionId"
        :question-id="frozenQuestion.id"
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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Clock } from 'lucide-vue-next';
import QuizCard from '@/components/QuizCard.vue';
import QuizChatBox from '@/components/QuizChatBox.vue';
import SentenceDetailPanel from '@/components/SentenceDetailPanel.vue';
import WordDetailPanel from '@/components/WordDetailPanel.vue';
import { api } from '@/services/api';
import { useListeningStore } from '@/stores/listening';
import { useQuizStore } from '@/stores/quiz';
import { useSettingsStore } from '@/stores/settings';
import { useVocabularyStore } from '@/stores/vocabulary';
import { freshUrl, playAudio } from '@/utils/audio';
import { playFeedbackSound, unlockFeedbackSound } from '@/utils/feedbackSound';
import type { FamiliarityChange, ListeningEntry, QuizQuestion, QuizSession, VocabularyEntry } from '@/types/models';

function normalizeKey(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

const route = useRoute();
const quizStore = useQuizStore();
const vocabularyStore = useVocabularyStore();
const listeningStore = useListeningStore();
const settingsStore = useSettingsStore();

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
const answeredSessionId = ref('');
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
const regeneratingQuestionIds = ref(new Set<string>());
const currentFamiliarityChange = ref<FamiliarityChange | null>(null);
const judgeReason = ref('');
const judgePolished = ref('');
const tutorChatRef = ref<{ focusInput: () => void } | null>(null);
const quizCardRef = ref<{ focusNextControl: () => void } | null>(null);

const TIMER_KEY_PREFIX = 'lingoai-quiz-timer:';
const totalElapsedMs = ref(0);
let timerTickHandle: ReturnType<typeof setInterval> | null = null;
let lastTickAt = 0;

function formatMmSs(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function loadStoredTimer(sessionId: string) {
  try {
    const raw = window.localStorage.getItem(`${TIMER_KEY_PREFIX}${sessionId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function persistTimer(sessionId: string | undefined) {
  if (!sessionId) {
    return;
  }
  try {
    window.localStorage.setItem(`${TIMER_KEY_PREFIX}${sessionId}`, String(Math.round(totalElapsedMs.value)));
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

function tickTimer() {
  const now = Date.now();
  const delta = lastTickAt > 0 ? Math.min(now - lastTickAt, 2000) : 0;
  lastTickAt = now;

  const session = quizStore.session;
  if (!session || session.completed || document.hidden || delta <= 0) {
    return;
  }

  totalElapsedMs.value += delta;
  persistTimer(session.id);
}

function handleVisibilityChange() {
  if (document.hidden) {
    persistTimer(quizStore.session?.id);
    lastTickAt = 0;
  } else {
    lastTickAt = Date.now();
  }
}

onMounted(async () => {
  const unlock = () => {
    if (soundEnabled.value) {
      unlockFeedbackSound();
    }
  };
  window.addEventListener('pointerdown', unlock, { once: true, passive: true });
  window.addEventListener('keydown', unlock, { once: true });
  window.addEventListener('keydown', handleQuizKeydown);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  lastTickAt = Date.now();
  timerTickHandle = setInterval(tickTimer, 500);

  void settingsStore.fetchSettings().catch(() => undefined);

  await loadQuizSession(String(route.params.id));
});

async function loadQuizSession(sessionId: string) {
  persistTimer(quizStore.session?.id);
  error.value = '';
  feedback.value = '';
  awaitingNext.value = false;
  frozenQuestion.value = null;
  answeredSessionId.value = '';
  submittedAnswer.value = '';
  submittedListeningAnswers.value = [];
  answer.value = '';
  judgeReason.value = '';
  judgePolished.value = '';
  currentFamiliarityChange.value = null;
  regeneratingQuestionIds.value = new Set();
  totalElapsedMs.value = loadStoredTimer(sessionId);
  lastTickAt = Date.now();
  if (quizStore.session?.id !== sessionId) {
    quizStore.clear();
  }

  try {
    const session = await quizStore.load(sessionId);
    if (vocabularyStore.items.length === 0) {
      await vocabularyStore.fetchVocabulary().catch(() => undefined);
    }
    if (session.questions.some((question) => question.type === 'listening')) {
      listeningEntries.value = await api.getListening().catch(() => []);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load quiz.';
  }
}

watch(
  () => String(route.params.id ?? ''),
  (nextId, prevId) => {
    if (nextId && prevId && nextId !== prevId) {
      void loadQuizSession(nextId);
    }
  },
);

onBeforeUnmount(() => {
  persistTimer(quizStore.session?.id);
  if (timerTickHandle) {
    clearInterval(timerTickHandle);
    timerTickHandle = null;
  }
  window.removeEventListener('keydown', handleQuizKeydown);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});

const currentIndex = computed(() => quizStore.session?.currentIndex ?? 0);
const currentQuestion = computed(() => quizStore.session?.questions[currentIndex.value] ?? null);
const total = computed(() => quizStore.session?.questions.length ?? 0);
const completed = computed(() => Boolean(quizStore.session?.completed));
const showSummary = computed(() => completed.value && !awaitingNext.value);
const score = computed(() => quizStore.session?.answers.filter((item) => item.isCorrect).length ?? 0);
const formattedTotalTime = computed(() => formatMmSs(totalElapsedMs.value));
const displayQuestion = computed(() => (
  awaitingNext.value || submitting.value ? frozenQuestion.value ?? currentQuestion.value : currentQuestion.value
));
const regeneratingImage = computed(() => Boolean(
  displayQuestion.value?.id && regeneratingQuestionIds.value.has(displayQuestion.value.id),
));
const displayIndex = computed(() => (awaitingNext.value ? Math.max(currentIndex.value - 1, 0) : currentIndex.value));

const answerWordEntry = computed(() => {
  const question = displayQuestion.value;
  if (!awaitingNext.value || !question?.word) {
    return null;
  }
  // Vocabulary quizzes mix fill_blank and listening questions, and both reveal
  // the target word card. listening_task questions store the whole sentence in
  // `word`, so they fall through to the sentence card instead.
  if (question.type === 'listening' && quizStore.session?.sourceType === 'listening_task') {
    return null;
  }

  const target = normalizeKey(question.word);
  return target ? vocabularyStore.items.find((item) => normalizeKey(item.text) === target) ?? null : null;
});

const answerSentenceEntry = computed(() => {
  const question = displayQuestion.value;
  if (!awaitingNext.value || question?.type !== 'listening') {
    return null;
  }

  const target = normalizeKey(question.sentence);
  if (!target) {
    return null;
  }

  const candidates = [...listeningStore.items, ...listeningEntries.value];
  return candidates.find((item) => normalizeKey(item.sentence) === target) ?? null;
});

const wordFamiliarityChange = computed(() => (
  currentFamiliarityChange.value
  && currentFamiliarityChange.value.kind === 'word'
  && currentFamiliarityChange.value.id === answerWordEntry.value?.id
    ? currentFamiliarityChange.value
    : null
));

const listeningFamiliarityChange = computed(() => (
  currentFamiliarityChange.value
  && currentFamiliarityChange.value.kind === 'listening'
  && currentFamiliarityChange.value.id === answerSentenceEntry.value?.id
    ? currentFamiliarityChange.value
    : null
));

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
  if (!question || feedbackIsCorrect.value) {
    return false;
  }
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
    answeredSessionId.value = '';
    submittedAnswer.value = '';
    submittedListeningAnswers.value = [];
    feedback.value = '';
    answer.value = '';
    judgeReason.value = '';
    judgePolished.value = '';
    currentFamiliarityChange.value = null;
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
    const data = await quizStore.submitAnswer(question.id, response, payload?.blankAnswers);
    const answerRecord = data.session.answers.find((item) => item.questionId === question.id);
    if (!answerRecord) {
      throw new Error('Failed to record the answer for this question.');
    }
    if (data.updatedListening) {
      const updatedEntry = data.updatedListening;
      listeningEntries.value = listeningEntries.value.some((item) => item.id === updatedEntry.id)
        ? listeningEntries.value.map((item) => (item.id === updatedEntry.id ? updatedEntry : item))
        : [...listeningEntries.value, updatedEntry];
    }
    currentFamiliarityChange.value = data.familiarityChange
      ? { ...data.familiarityChange, key: `${question.id}:${Date.now()}` }
      : null;
    answeredSessionId.value = data.session.id;
    submittedAnswer.value = response;
    submittedListeningAnswers.value = payload?.blankAnswers ? [...payload.blankAnswers] : [];
    awaitingNext.value = true;
    judgeReason.value = answerRecord.reason ?? '';
    judgePolished.value = answerRecord.corrected ?? '';

    if (data.session.completed) {
      persistTimer(data.session.id);
    }
    const isCorrect = Boolean(answerRecord.isCorrect);
    feedbackIsCorrect.value = isCorrect;
    feedback.value = data.session.completed
      ? 'Press Enter again to finish.'
      : 'Press Enter again for next question.';
    playCue(isCorrect ? 'correct' : 'incorrect');
  } catch (err) {
    frozenQuestion.value = null;
    answeredSessionId.value = '';
    submittedListeningAnswers.value = [];
    error.value = err instanceof Error ? err.message : 'Failed to submit answer.';
  } finally {
    submitting.value = false;
  }
}

async function saveNote() {
  const target = noteTarget.value;
  if (!target || noteSaving.value || noteDraft.value === target.note) {
    return;
  }

  noteSaving.value = true;
  noteError.value = '';
  try {
    if (target.kind === 'word') {
      await vocabularyStore.saveNote(target.id, noteDraft.value);
    } else {
      const entry = await listeningStore.saveNote(target.id, noteDraft.value);
      listeningEntries.value = listeningEntries.value.map((item) => (item.id === entry.id ? entry : item));
    }
  } catch (err) {
    noteError.value = err instanceof Error ? err.message : 'Failed to save the note.';
    noteDraft.value = target.note;
  } finally {
    noteSaving.value = false;
  }
}

async function regenerateQuestionImage() {
  const question = displayQuestion.value;
  const session = quizStore.session;
  if (!question || !session || regeneratingQuestionIds.value.has(question.id)) {
    return;
  }

  const targetSessionId = session.id;
  const targetQuestionId = question.id;

  error.value = '';
  const nextSet = new Set(regeneratingQuestionIds.value);
  nextSet.add(targetQuestionId);
  regeneratingQuestionIds.value = nextSet;

  try {
    const data = await api.regenerateQuizQuestionImage(targetSessionId, targetQuestionId);
    quizStore.patchQuestionImage(targetSessionId, targetQuestionId, data.imageUrl);
    if (frozenQuestion.value?.id === targetQuestionId) {
      frozenQuestion.value = { ...frozenQuestion.value, imageUrl: data.imageUrl };
    }
  } catch (err) {
    if (displayQuestion.value?.id === targetQuestionId) {
      error.value = err instanceof Error ? err.message : 'Image regeneration failed.';
    }
  } finally {
    const afterSet = new Set(regeneratingQuestionIds.value);
    afterSet.delete(targetQuestionId);
    regeneratingQuestionIds.value = afterSet;
  }
}

function handleAppealResolved(payload: {
  questionId: string;
  session: QuizSession;
  accepted: boolean;
  updatedWord?: VocabularyEntry;
  updatedListening?: ListeningEntry;
  familiarityChange?: FamiliarityChange;
  vocabulary?: VocabularyEntry[];
  listening?: ListeningEntry[];
}) {
  quizStore.mergeSessionUpdate(payload.session);
  if (payload.vocabulary) {
    vocabularyStore.setItems(payload.vocabulary);
  } else if (payload.updatedWord) {
    vocabularyStore.replaceWord(payload.updatedWord);
  }
  if (payload.listening) {
    listeningStore.applyEntries(payload.listening);
  } else if (payload.updatedListening) {
    const updatedEntry = payload.updatedListening;
    listeningStore.replaceEntry(updatedEntry);
    listeningEntries.value = listeningEntries.value.some((item) => item.id === updatedEntry.id)
      ? listeningEntries.value.map((item) => (item.id === updatedEntry.id ? updatedEntry : item))
      : [...listeningEntries.value, updatedEntry];
  }
  if (payload.accepted && frozenQuestion.value?.id === payload.questionId) {
    if (payload.familiarityChange) {
      currentFamiliarityChange.value = {
        ...payload.familiarityChange,
        key: `appeal:${payload.questionId}:${Date.now()}`,
      };
    }
    feedbackIsCorrect.value = true;
    feedback.value = quizStore.session?.completed
      ? 'Press Enter again to finish.'
      : 'Press Enter again for next question.';
    playCue('correct');
  }
}

function handleQuizKeydown(event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !tutorChatRef.value) {
    return;
  }

  const target = event.target as Element | null;
  if (target?.closest?.('.quiz-chat-float')) {
    return;
  }

  event.preventDefault();
  tutorChatRef.value.focusInput();
}

watch(
  () => `${noteTarget.value?.kind ?? ''}:${noteTarget.value?.id ?? ''}`,
  () => {
    noteDraft.value = noteTarget.value?.note ?? '';
    noteError.value = '';
  },
  { immediate: true },
);

async function playQuestionAudio() {
  if (!displayQuestion.value?.audioUrl) {
    return;
  }

  try {
    await playAudio(displayQuestion.value.audioUrl);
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
    await playAudio(answerCommonUrl.value ?? await vocabularyStore.wordAudioUrl(entry.id));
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
    await playAudio(freshUrl(await vocabularyStore.wordAudioUrl(entry.id, true)));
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
    await playAudio(await listeningStore.audioUrl(entry.id));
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
    await playAudio(freshUrl(await listeningStore.audioUrl(entry.id, true)));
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
      answerCommonUrl.value = (await api.getCommonAudio(text)).audioUrl;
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
      await playAudio(question.audioUrl);
    } catch {
      // Browser autoplay policies can block playback.
    }
  },
  { immediate: true },
);
</script>
