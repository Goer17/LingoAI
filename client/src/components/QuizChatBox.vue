<template>
  <section class="card quiz-chat-card quiz-chat-float" :style="floatStyle">
    <div class="quiz-chat-float-head" @pointerdown="startDrag">
      <button
        v-if="canAppeal && !appealAccepted"
        class="button button-secondary button-tight quiz-chat-appeal"
        type="button"
        :disabled="appealing || loading"
        title="Ask the tutor to re-judge this answer"
        @click="handleAppeal"
      >
        <Scale :size="14" />
        {{ appealing ? 'Reviewing...' : 'Appeal' }}
      </button>
      <span class="quiz-chat-float-title">Tutor</span>
    </div>
    <div class="detail-content">
      <div ref="chatHistoryRef" class="chat-history quiz-chat-history">
        <div
          v-for="(msg, index) in chatMessages"
          :key="index"
          class="chat-bubble"
          :class="msg.role"
        >
          <span class="chat-role">{{ msg.role === 'user' ? 'You' : 'Tutor' }}</span>
          <div class="chat-content markdown-content" v-html="renderMarkdown(msg.content)" />
        </div>
        <p v-if="chatMessages.length === 0" class="empty-copy">
          Ask the tutor about this question.
        </p>
        <p v-if="error" class="error-text">{{ error }}</p>
      </div>

      <form class="chat-form" @submit.prevent="handleSend">
        <textarea
          ref="inputRef"
          v-model="draft"
          rows="2"
          placeholder="Why is this the answer? Explain the grammar... (Tab from the quiz)"
          :disabled="loading"
          @keydown.enter.exact.prevent="handleSend"
          @keydown.esc.prevent="handleEscape"
        />
        <button class="button button-primary" type="submit" :disabled="loading || !draft.trim()">
          {{ loading ? 'Thinking...' : 'Ask' }}
        </button>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { Scale } from 'lucide-vue-next';
import { api } from '@/services/api';
import type { QuizSession } from '@/types/models';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
}

const props = defineProps<{
  sessionId: string;
  questionId: string;
  word: string;
  sentence: string;
  type: 'fill_blank' | 'listening' | 'translation';
  answer: string;
  userResponse: string;
  isCorrect: boolean;
  canAppeal: boolean;
  questionIndex: number;
}>();

const emit = defineEmits<{
  'appeal-resolved': [payload: { session: QuizSession; accepted: boolean }];
  /** Esc leaves the composer so the quiz regains keyboard focus. */
  dismiss: [];
}>();

const POSITION_KEY = 'lingoai-quiz-tutor-position';
const position = ref<{ x: number; y: number } | null>(null);
const dragging = ref(false);

const floatStyle = computed(() => (position.value
  ? { left: `${position.value.x}px`, top: `${position.value.y}px`, right: 'auto' }
  : undefined));

function clampPosition(x: number, y: number) {
  const width = 380;
  const height = 420;
  const maxX = Math.max(8, window.innerWidth - width - 8);
  const maxY = Math.max(8, window.innerHeight - height - 8);
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
}

/** Drag the panel by its header; the position survives page reloads. */
function startDrag(event: PointerEvent) {
  if ((event.target as HTMLElement).closest('button')) {
    return;
  }

  const panel = (event.currentTarget as HTMLElement).closest('.quiz-chat-float') as HTMLElement | null;
  if (!panel) {
    return;
  }

  const rect = panel.getBoundingClientRect();
  const offsetX = event.clientX - rect.left;
  const offsetY = event.clientY - rect.top;
  dragging.value = true;

  const move = (moveEvent: PointerEvent) => {
    const next = clampPosition(moveEvent.clientX - offsetX, moveEvent.clientY - offsetY);
    position.value = next;
  };

  const up = () => {
    dragging.value = false;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (position.value) {
      window.localStorage.setItem(POSITION_KEY, JSON.stringify(position.value));
    }
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

onMounted(() => {
  try {
    const saved = window.localStorage.getItem(POSITION_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as { x?: number; y?: number };
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        position.value = clampPosition(parsed.x, parsed.y);
      }
    }
  } catch {
    // A corrupt value only means the default corner is used.
  }
});

const draft = ref('');
const loading = ref(false);
const appealing = ref(false);
const appealAccepted = ref(false);
const chatMessages = ref<ChatMsg[]>([]);
const chatHistoryRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLTextAreaElement | null>(null);
const error = ref('');

/** Focus the composer, used by the quiz page's Tab shortcut. */
function focusInput() {
  inputRef.value?.focus();
}

/**
 * Esc leaves the composer: blur it and let the quiz page put focus back on its
 * own control, so the next Enter advances to the next question.
 */
function handleEscape() {
  inputRef.value?.blur();
  emit('dismiss');
}

defineExpose({ focusInput });

watch(
  () => props.questionIndex,
  () => {
    chatMessages.value = [];
    draft.value = '';
    error.value = '';
    appealAccepted.value = false;
    appealing.value = false;
  },
);

watch(
  () => chatMessages.value.length,
  async () => {
    await nextTick();
    if (!chatHistoryRef.value) {
      return;
    }

    chatHistoryRef.value.scrollTop = chatHistoryRef.value.scrollHeight;
  },
);

async function handleAppeal() {
  if (appealing.value || loading.value) {
    return;
  }

  appealing.value = true;
  error.value = '';
  chatMessages.value = [
    ...chatMessages.value,
    {
      role: 'user',
      content: 'Appeal: I believe my answer should be accepted. Please re-judge it and explain your reasoning.',
    },
  ];

  try {
    const result = await api.appealQuizAnswer(props.sessionId, props.questionId);
    const verdictLine = result.accepted
      ? '**Re-judged: Correct.**'
      : '**Re-judged: Still incorrect.**';
    chatMessages.value = [
      ...chatMessages.value,
      {
        role: 'assistant',
        content: `${verdictLine}\n\n${result.reason}`,
      },
    ];

    if (result.accepted) {
      appealAccepted.value = true;
    }

    emit('appeal-resolved', {
      session: result.session,
      accepted: result.accepted,
    });
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Appeal failed.';
  } finally {
    appealing.value = false;
  }
}

async function handleSend() {
  const text = draft.value.trim();
  if (!text || loading.value) {
    return;
  }

  draft.value = '';
  const userMsg: ChatMsg = { role: 'user', content: text };
  chatMessages.value = [...chatMessages.value, userMsg];

  loading.value = true;
  error.value = '';

  try {
    let streamedContent = '';
    const assistantMsg: ChatMsg = { role: 'assistant', content: '' };
    chatMessages.value = [...chatMessages.value, assistantMsg];
    const assistantIndex = chatMessages.value.length - 1;

    await api.streamQuizQuestionChat(
      {
        messages: chatMessages.value.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
        word: props.word,
        sentence: props.sentence,
        type: props.type,
        answer: props.answer,
        userResponse: props.userResponse,
        isCorrect: props.isCorrect,
        newMessage: text,
      },
      (chunk) => {
        streamedContent += chunk;
        chatMessages.value[assistantIndex] = { ...assistantMsg, content: streamedContent };
      },
    );
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Chat failed.';
    // Remove the empty assistant bubble on error.
    chatMessages.value = chatMessages.value.filter((m) => m.content !== '');
  } finally {
    loading.value = false;
  }
}

function renderMarkdown(content: string) {
  const normalized = escapeHtml(content).replace(/\r\n/g, '\n');
  const codeBlocks: string[] = [];
  const withCodeTokens = normalized.replace(/```([a-zA-Z0-9_-]+)?\n([\s\S]*?)```/g, (_match, lang, block) => {
    const token = `@@CODEBLOCK_${codeBlocks.length}@@`;
    const langAttr = lang ? ` data-lang="${lang}"` : '';
    codeBlocks.push(`<pre class="md-pre"${langAttr}><code>${block}</code></pre>`);
    return token;
  });

  const lines = withCodeTokens.split('\n');
  const parts: string[] = [];
  let listType: 'ul' | 'ol' | null = null;

  function closeListIfNeeded() {
    if (!listType) {
      return;
    }
    parts.push(`</${listType}>`);
    listType = null;
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      closeListIfNeeded();
      continue;
    }

    if (/^@@CODEBLOCK_\d+@@$/.test(trimmed)) {
      closeListIfNeeded();
      parts.push(trimmed);
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      closeListIfNeeded();
      const level = heading[1].length;
      parts.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    const unordered = trimmed.match(/^[-*+]\s+(.+)$/);
    if (unordered) {
      if (listType !== 'ul') {
        closeListIfNeeded();
        listType = 'ul';
        parts.push('<ul>');
      }
      parts.push(`<li>${renderInlineMarkdown(unordered[1])}</li>`);
      continue;
    }

    const ordered = trimmed.match(/^\d+\.\s+(.+)$/);
    if (ordered) {
      if (listType !== 'ol') {
        closeListIfNeeded();
        listType = 'ol';
        parts.push('<ol>');
      }
      parts.push(`<li>${renderInlineMarkdown(ordered[1])}</li>`);
      continue;
    }

    const quote = trimmed.match(/^>\s?(.+)$/);
    if (quote) {
      closeListIfNeeded();
      parts.push(`<blockquote>${renderInlineMarkdown(quote[1])}</blockquote>`);
      continue;
    }

    closeListIfNeeded();
    parts.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
  }

  closeListIfNeeded();
  return parts.join('').replace(/@@CODEBLOCK_(\d+)@@/g, (_match, index) => codeBlocks[Number(index)] ?? '');
}

function renderInlineMarkdown(text: string) {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;');
}
</script>
