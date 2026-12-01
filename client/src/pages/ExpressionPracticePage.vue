<template>
  <section class="practice-page">
    <header class="practice-head">
      <div>
        <p class="eyebrow">Expression · Translation</p>
        <h2>{{ headerTitle }}</h2>
        <p class="muted-text practice-sub">
          Translate the Chinese sentence into English. Grammar and natural phrasing both count.
        </p>
      </div>
      <RouterLink class="button button-secondary button-tight" to="/writing">Back to notes</RouterLink>
    </header>

    <p v-if="error" class="error-text">{{ error }}</p>

    <section v-if="loading" class="card practice-card">
      <p class="empty-copy">Loading…</p>
    </section>

    <section v-else-if="failed" class="card practice-card">
      <p class="eyebrow">Could not build the round</p>
      <p class="empty-copy">{{ task?.error || 'Question generation failed.' }}</p>
      <RouterLink class="button button-primary" to="/tasks">Back to tasks</RouterLink>
    </section>

    <section v-else-if="finishedRound" class="card practice-card">
      <p class="eyebrow">Round complete</p>
      <h3>{{ Math.round((finishedRound.accuracy ?? 0) * 100) }}% correct</h3>
      <p class="muted-text">
        {{ correctCount }} / {{ finishedRound.questions.length }} answers accepted.
      </p>

      <p class="practice-familiarity">
        Familiarity
        <strong>{{ finishedRound.familiarityBefore ?? 0 }} → {{ finishedRound.familiarityAfter ?? 0 }}</strong>
        <span v-if="finishedRound.knownAfter" class="practice-known">known</span>
      </p>

      <div class="practice-summary-actions">
        <button class="button button-primary" type="button" :disabled="starting" @click="startAnother">
          {{ starting ? 'Building…' : 'Practise again' }}
        </button>
        <RouterLink class="button button-secondary" to="/writing">Back to notes</RouterLink>
      </div>
    </section>

    <section v-else-if="current" class="card practice-card">
      <div class="practice-progress">
        <span>Question {{ index + 1 }} / {{ total }}</span>
        <span class="muted-text">{{ correctCount }} correct</span>
      </div>

      <p class="practice-chinese">{{ current.chinese }}</p>

      <textarea
        v-model="draft"
        class="practice-input"
        rows="3"
        placeholder="Your English translation…"
        :disabled="judging || revealed"
        @keydown.enter.exact.prevent="submit"
      />

      <div class="practice-actions">
        <span class="muted-text practice-hint">Enter to submit · Shift+Enter for a new line</span>
        <button
          v-if="!revealed"
          class="button button-primary"
          type="button"
          :disabled="judging || !draft.trim()"
          @click="submit"
        >
          {{ judging ? 'Checking…' : 'Submit' }}
        </button>
        <button v-else class="button button-primary" type="button" @click="next">
          {{ index + 1 === total ? 'Finish' : 'Next' }}
        </button>
      </div>

      <div v-if="revealed" class="practice-verdict" :class="current.isCorrect ? 'is-correct' : 'is-wrong'">
        <p class="practice-verdict-label">{{ current.isCorrect ? 'Correct' : 'Not quite' }}</p>
        <p class="practice-verdict-reason">{{ current.reason }}</p>
        <p class="practice-verdict-line">
          <span>Polished</span> {{ current.corrected || current.answer }}
        </p>
        <p class="practice-verdict-line">
          <span>Reference</span> {{ current.reference }}
        </p>
      </div>

      <form v-if="revealed" class="practice-chat" @submit.prevent="askTutor">
        <div v-if="chat.length" class="practice-chat-log">
          <p v-for="(turn, i) in chat" :key="i" class="practice-chat-turn" :class="turn.role">
            <span class="practice-chat-role">{{ turn.role === 'user' ? 'You' : 'Tutor' }}</span>
            <span class="practice-chat-text">{{ turn.content }}</span>
          </p>
        </div>
        <div class="practice-chat-form">
          <input
            v-model="chatDraft"
            type="text"
            placeholder="Ask the tutor about this sentence…"
            :disabled="chatLoading"
          />
          <button
            class="button button-secondary button-tight"
            type="submit"
            :disabled="chatLoading || !chatDraft.trim()"
          >
            {{ chatLoading ? 'Thinking…' : 'Ask' }}
          </button>
        </div>
        <p v-if="chatError" class="error-text practice-chat-error">{{ chatError }}</p>
      </form>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '@/services/api';
import type { ExpressionRound, LearningTask } from '@/types/models';

const route = useRoute();
const router = useRouter();
const taskId = String(route.params.taskId ?? '');

const task = ref<LearningTask | null>(null);
const round = ref<ExpressionRound | null>(null);
const loading = ref(true);
const error = ref('');
const index = ref(0);
const draft = ref('');
const judging = ref(false);
const revealed = ref(false);
const finishedRound = ref<ExpressionRound | null>(null);
const starting = ref(false);
const chat = ref<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
const chatDraft = ref('');
const chatLoading = ref(false);
const chatError = ref('');

let pollTimer: ReturnType<typeof setTimeout> | null = null;

const current = computed(() => round.value?.questions[index.value] ?? null);
const total = computed(() => round.value?.questions.length ?? 0);
const correctCount = computed(() => (
  round.value?.questions.filter((question) => question.isCorrect === true).length ?? 0
));
const failed = computed(() => task.value?.status === 'failed');
const headerTitle = computed(() => {
  const titles = round.value?.topicTitles ?? [];
  return titles.length ? titles.join(' + ') : 'Translation practice';
});

function stopPolling() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

async function load(allowPoll = true) {
  try {
    const data = await api.getExpressionTask(taskId);
    task.value = data.task;
    round.value = data.round;
    loading.value = false;

    if (data.task.status === 'pending' && allowPoll) {
      pollTimer = setTimeout(() => void load(true), 2500);
      return;
    }

    if (data.round && data.round.completedAt) {
      finishedRound.value = data.round;
    }

    // Resume after a reload: jump to the first unanswered question.
    const firstOpen = data.round?.questions.findIndex((question) => question.isCorrect === undefined) ?? -1;
    if (firstOpen >= 0) {
      index.value = firstOpen;
    }
  } catch (err) {
    loading.value = false;
    error.value = err instanceof Error ? err.message : 'Failed to load the practice round.';
  }
}

async function submit() {
  const question = current.value;
  const roundId = round.value?.id;
  const answer = draft.value.trim();
  if (!question || !roundId || !answer || judging.value || revealed.value) {
    return;
  }

  error.value = '';
  judging.value = true;
  try {
    const data = await api.submitExpressionAnswer(roundId, question.id, answer);
    round.value = data.round;
    revealed.value = true;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to check the answer.';
  } finally {
    judging.value = false;
  }
}

/** Follow-up question about the item that was just marked. */
async function askTutor() {
  const question = current.value;
  const roundId = round.value?.id;
  const message = chatDraft.value.trim();
  if (!question || !roundId || !message || chatLoading.value) {
    return;
  }

  chatError.value = '';
  chatLoading.value = true;
  chatDraft.value = '';
  chat.value = [...chat.value, { role: 'user', content: message }];
  try {
    const data = await api.askExpressionTutor(roundId, question.id, message, chat.value.slice(0, -1));
    chat.value = [...chat.value, { role: 'assistant', content: data.reply }];
  } catch (err) {
    chatError.value = err instanceof Error ? err.message : 'Tutor chat failed.';
  } finally {
    chatLoading.value = false;
  }
}

async function next() {
  revealed.value = false;
  draft.value = '';
  chat.value = [];
  chatDraft.value = '';
  chatError.value = '';
  if (index.value + 1 < total.value) {
    index.value += 1;
    return;
  }

  const roundId = round.value?.id;
  if (!roundId) {
    return;
  }

  try {
    const finished = await api.finishExpressionRound(roundId);
    finishedRound.value = finished;
    round.value = finished;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to finish the round.';
  }
}

async function startAnother() {
  starting.value = true;
  error.value = '';
  try {
    const topicIds = round.value?.topicIds ?? [];
    const nextTask = await api.createExpressionPractice(topicIds[0]);
    await router.push(`/expression-practice/${nextTask.id}`);
    window.location.reload();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to start another round.';
  } finally {
    starting.value = false;
  }
}

onMounted(() => {
  void load(true);
});

onBeforeUnmount(stopPolling);
</script>