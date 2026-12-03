<template>
  <section class="practice-redirect">
    <p class="eyebrow">Expression · Translation</p>
    <h2>{{ heading }}</h2>
    <p class="muted-text">{{ detail }}</p>
    <p v-if="error" class="error-text">{{ error }}</p>
    <RouterLink v-if="done" class="button button-secondary button-tight" to="/writing">
      Back to notes
    </RouterLink>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '@/services/api';

/**
 * Compatibility entry point for /expression-practice/:taskId.
 *
 * Practice now runs in the normal quiz page. Links created before that change
 * (or a stale client bundle) still land here: wait for the background
 * generation, then hand over to /quiz/<sessionId>.
 */
const route = useRoute();
const router = useRouter();
const taskId = String(route.params.taskId ?? '');

const error = ref('');
const detail = ref('Preparing the translation round…');
const done = ref(false);
const heading = computed(() => (error.value ? 'Could not open the practice' : 'Opening practice…'));

let timer: ReturnType<typeof setTimeout> | null = null;
const startedAt = Date.now();

async function poll() {
  try {
    const task = await api.getExpressionTask(taskId);

    if (task.status === 'ready' && !task.quizSessionId) {
      // Task created before practice moved into the quiz page: attach a session.
      const resumed = await api.resumeExpressionTask(taskId);
      if (resumed.quizSessionId) {
        done.value = true;
        await router.replace(`/quiz/${resumed.quizSessionId}`);
        return;
      }

      error.value = 'This practice has no questions any more. Start a new one from the notes page.';
      return;
    }

    if (task.status === 'ready' && task.quizSessionId) {
      done.value = true;
      await router.replace(`/quiz/${task.quizSessionId}`);
      return;
    }

    if (task.status === 'failed') {
      error.value = task.error || 'Question generation failed.';
      return;
    }

    if (Date.now() - startedAt > 180000) {
      error.value = 'Generation is taking longer than usual. Try again from the notes page.';
      return;
    }

    timer = setTimeout(poll, 2500);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Practice task not found.';
  }
}

onMounted(poll);
onBeforeUnmount(() => {
  if (timer) {
    clearTimeout(timer);
  }
});
</script>