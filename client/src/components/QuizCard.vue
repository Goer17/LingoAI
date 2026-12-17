<template>
  <section v-if="question" class="quiz-card">
    <div class="quiz-meta">
      <span>Question {{ index + 1 }} / {{ total }}</span>
      <span>
        {{ question.type === 'fill_blank' ? 'Fill in the Blank' : (question.type === 'translation' ? 'Translation' : 'Listening') }}
      </span>
    </div>
    <p class="quiz-instruction">
      <template v-if="question.type === 'translation'">
        Translate this sentence into English.
      </template>
      <template v-else-if="question.type === 'fill_blank'">
        Complete the missing word. Keep the original spelling.
      </template>
      <template v-else>
        Listen to the sentence and type the missing part.
      </template>
    </p>
    <img
      v-if="question.type === 'fill_blank' && question.imageUrl"
      :src="question.imageUrl"
      class="quiz-image"
      alt="Hint image for this sentence"
    />
    <div
      v-if="canRegenerateImage"
      class="quiz-image-regen"
    >
      <span class="quiz-image-regen-copy">Think this image doesn't fit? Want to regenerate it?</span>
      <button
        class="button button-secondary button-tight quiz-image-regen-button"
        type="button"
        :disabled="regeneratingImage"
        @click="handleRegenerateImage"
      >
        {{ regeneratingImage ? 'Generating...' : (regenerateConfirm ? 'Confirm' : 'Regenerate image') }}
      </button>
    </div>
    <div v-if="question.type === 'listening'" class="audio-box">
      <button class="icon-button" type="button" aria-label="Play audio" title="Play audio" @click="$emit('play-audio')">
        <Volume2 :size="18" />
      </button>
    </div>
    <form class="quiz-form" @submit.prevent="handleSubmit">
      <div v-if="showInlineListeningBlanks" class="sentence-box sentence-box-inline">
        <template v-for="segment in listeningSegments" :key="segment.key">
          <span v-if="segment.type === 'text'">{{ segment.text }}</span>
          <template v-else>
            <input
              v-if="!awaitingNext"
              :ref="(el) => setBlankRef(el, segment.blankIndex)"
              v-model="listeningAnswers[segment.blankIndex]"
              type="text"
              class="inline-blank-input"
              :style="{ width: getBlankWidth(segment.blank.answer) }"
              :aria-label="`Blank ${segment.blankIndex + 1}`"
              @keydown="handleBlankKeydown($event, segment.blankIndex)"
              @keydown.enter.prevent="handleSubmit"
            />
            <span
              v-else
              class="inline-blank-input inline-blank-readonly"
              :class="getBlankReviewClass(segment.blankIndex)"
              :style="{ width: getBlankWidth(segment.blank.answer) }"
            >
              <template v-if="showListeningCorrection && isIncorrectBlank(segment.blankIndex)">
                <del>{{ displayListeningAnswers[segment.blankIndex] ?? '' }}</del>
              </template>
              <template v-else>
                {{ displayListeningAnswers[segment.blankIndex] ?? '' }}
              </template>
            </span>
            <span
              v-if="showListeningCorrection && isIncorrectBlank(segment.blankIndex)"
              class="inline-blank-correct inline-blank-correct-success"
            >
              ({{ segment.blank.answer }})
            </span>
          </template>
        </template>
      </div>
      <div v-else class="sentence-box">
        <template v-if="question.type === 'translation'">
          {{ question.sentence }}
        </template>
        <template v-else-if="question.type === 'fill_blank' && showFillBlankWithInlineAnswer">
          <template v-for="segment in fillBlankSegments" :key="segment.key">
            <span v-if="segment.type === 'text'">{{ segment.text }}</span>
            <span v-else class="inline-blank-input inline-blank-readonly inline-blank-review-wrong fill-blank-inline-answer">
              <del>{{ submittedAnswer }}</del>
            </span>
            <span v-if="segment.type === 'blank'" class="inline-blank-correct inline-blank-correct-success">
              ({{ question.answer }})
            </span>
          </template>
        </template>
        <template v-else>
          {{ maskedSentence }}
          <span
            v-if="awaitingNext && !feedbackIsCorrect && question.type === 'fill_blank'"
            class="inline-blank-correct inline-blank-correct-success"
          >
            ({{ question.answer }})
          </span>
        </template>
      </div>
      <textarea
        v-if="isTranslation && !awaitingNext"
        ref="editableInput"
        v-model="model"
        class="quiz-translation-input"
        :rows="translationRows"
        placeholder="Translate the sentence, then press Enter (Shift+Enter for a new line)"
        @input="resizeTranslationInput"
        @keydown.enter.exact.prevent="handleSubmit"
      />
      <div
        v-else-if="isTranslation && awaitingNext"
        ref="readonlyInput"
        class="quiz-translation-echo"
      >
        {{ submittedAnswer }}
      </div>
      <input
        v-if="!isTranslation && !showInlineListeningBlanks && !awaitingNext"
        ref="editableInput"
        v-model="model"
        type="text"
        placeholder="Type your answer and press Enter"
      />
      <input
        v-if="!isTranslation && !showInlineListeningBlanks && awaitingNext"
        ref="readonlyInput"
        :value="submittedAnswer"
        type="text"
        readonly
        aria-label="Submitted answer"
      />
      <button ref="submitButton" class="button button-primary" type="submit" :disabled="submitDisabled">
        {{ submitLabel }}
      </button>
    </form>
    <p
      v-if="awaitingNext && question"
      class="quiz-answer-reveal"
    >
      Answer: <strong>{{ question.answer }}</strong>
    </p>
    <div v-if="awaitingNext && question?.type === 'translation' && (judgePolished || judgeReason)" class="quiz-judge-note">
      <div v-if="judgePolished" class="quiz-judge-line">
        <span class="quiz-judge-label">Polished</span>
        <div class="quiz-judge-body quiz-polished-diff">
          <span
            v-for="(seg, segIdx) in polishedDiff.segments"
            :key="segIdx"
          >{{ seg.spaceBefore ? ' ' : '' }}<del v-if="seg.kind === 'remove'" class="diff-del">{{ seg.text }}</del><ins v-else-if="seg.kind === 'add'" class="diff-ins">{{ seg.text }}</ins><template v-else>{{ seg.text }}</template></span><span v-if="!polishedDiff.hasChanges" class="diff-unchanged-chip">No edits needed</span>
        </div>
      </div>
      <div v-if="judgeReason" class="quiz-judge-line">
        <span class="quiz-judge-label">Why</span>
        <div class="quiz-judge-body chat-content" v-html="renderMarkdown(judgeReason)" />
      </div>
    </div>
    <p
      v-if="feedback"
      :class="feedbackIsCorrect ? 'success-text quiz-inline-feedback' : 'error-text quiz-inline-feedback'"
    >
      <Check v-if="feedbackIsCorrect" :size="14" class="feedback-icon" />
      <X v-else :size="14" class="feedback-icon" />
      {{ feedback }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { Check, Volume2, X } from 'lucide-vue-next';
import { renderMarkdown } from '@/utils/markdown';
import { buildInlineDiff } from '@/utils/textDiff';
import type { QuizQuestion } from '@/types/models';

const model = defineModel<string>({ required: true });

const props = defineProps<{
  question: QuizQuestion | null;
  sourceType: 'vocabulary_task' | 'listening_task' | 'mistake_review' | 'expression_task';
  submittedAnswer: string;
  feedback: string;
  feedbackIsCorrect: boolean;
  index: number;
  total: number;
  submitting: boolean;
  awaitingNext: boolean;
  regeneratingImage?: boolean;
  judgeReason?: string;
  judgePolished?: string;
  submittedListeningAnswers: string[];
}>();

const emit = defineEmits<{
  submit: [payload?: { response: string; blankAnswers: string[] }];
  'play-audio': [];
  'regenerate-image': [];
}>();

const canRegenerateImage = computed(() => (
  props.awaitingNext
  && props.question?.type === 'fill_blank'
  && Boolean(props.question.imageUrl)
));
const regenerateConfirm = ref(false);

const maskedSentence = computed(() => {
  if (!props.question) {
    return '';
  }

  if (props.question.maskedSentence) {
    if (props.question.maskedSentence.includes('[BLANK]')) {
      return props.question.maskedSentence.replace('[BLANK]', '_'.repeat(Math.max(6, props.question.answer.length)));
    }
    return props.question.maskedSentence;
  }

  const answer = props.question.answer;
  const source = props.question.sentence;
  const index = source.toLowerCase().indexOf(answer.toLowerCase());
  if (index < 0) {
    return source;
  }

  const mask = '_'.repeat(Math.max(6, answer.length));
  return `${source.slice(0, index)}${mask}${source.slice(index + answer.length)}`;
});

const sortedListeningBlanks = computed(() => (
  props.question?.type === 'listening' && Array.isArray(props.question.blanks)
    ? props.question.blanks.slice().sort((a, b) => a.start - b.start)
    : []
));

const showInlineListeningBlanks = computed(() => sortedListeningBlanks.value.length > 0);

const listeningAnswers = ref<string[]>([]);
const blankRefs = ref<Array<HTMLInputElement | null>>([]);
const displayListeningAnswers = computed(() => {
  if (props.awaitingNext && props.submittedListeningAnswers.length > 0) {
    return props.submittedListeningAnswers;
  }

  return listeningAnswers.value;
});
const showListeningCorrection = computed(() => (
  props.awaitingNext
  && props.question?.type === 'listening'
  && !props.feedbackIsCorrect
));
const showFillBlankWithInlineAnswer = computed(() => (
  props.awaitingNext
  && props.question?.type === 'fill_blank'
  && !props.feedbackIsCorrect
  && props.sourceType !== 'listening_task'
  && Boolean(props.question.maskedSentence?.includes('[BLANK]'))
));

const fillBlankSegments = computed(() => {
  const question = props.question;
  if (!question?.maskedSentence?.includes('[BLANK]')) {
    return [{ key: 'raw', type: 'text', text: maskedSentence.value }] as Array<{ key: string; type: 'text'; text: string } | { key: string; type: 'blank' }>;
  }

  const [before, ...rest] = question.maskedSentence.split('[BLANK]');
  const after = rest.join('[BLANK]');
  return [
    { key: 'before', type: 'text', text: before },
    { key: 'blank', type: 'blank' as const },
    { key: 'after', type: 'text', text: after },
  ];
});

const listeningSegments = computed(() => {
  const question = props.question;
  if (!question || !showInlineListeningBlanks.value) {
    return [];
  }

  const blanks = sortedListeningBlanks.value;
  const output: Array<
    { key: string; type: 'text'; text: string }
    | { key: string; type: 'blank'; blankIndex: number; blank: (typeof blanks)[number] }
  > = [];

  let cursor = 0;
  for (let i = 0; i < blanks.length; i += 1) {
    const blank = blanks[i];
    if (blank.start > cursor) {
      output.push({
        key: `text-${i}-${cursor}`,
        type: 'text',
        text: question.sentence.slice(cursor, blank.start),
      });
    }

    output.push({
      key: `blank-${i}-${blank.start}`,
      type: 'blank',
      blankIndex: i,
      blank,
    });

    cursor = blank.end;
  }

  if (cursor < question.sentence.length) {
    output.push({
      key: `text-tail-${cursor}`,
      type: 'text',
      text: question.sentence.slice(cursor),
    });
  }

  return output;
});

const submitLabel = computed(() => {
  if (props.submitting) {
    return 'Checking...';
  }

  if (props.awaitingNext) {
    return props.index + 1 === props.total ? 'Finish' : 'Next';
  }

  return 'Check';
});

const submitDisabled = computed(() => {
  if (props.submitting) {
    return true;
  }

  if (props.awaitingNext) {
    return false;
  }

  if (showInlineListeningBlanks.value) {
    return listeningAnswers.value.some((item) => !item.trim());
  }

  return !model.value.trim();
});

const isTranslation = computed(() => props.question?.type === 'translation');
const polishedDiff = computed(() => buildInlineDiff(props.submittedAnswer ?? '', props.judgePolished ?? ''));
/** Rough line count for the initial height; the textarea grows from there. */
const translationRows = computed(() => {
  const length = (model.value ?? '').length;
  return Math.min(8, Math.max(1, Math.ceil(length / 70) + 1));
});

function resizeTranslationInput(event: Event) {
  const el = event.target as HTMLTextAreaElement;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

const editableInput = ref<HTMLTextAreaElement | HTMLInputElement | null>(null);
const readonlyInput = ref<HTMLElement | null>(null);
const submitButton = ref<HTMLButtonElement | null>(null);

/**
 * Put focus back where Enter advances the quiz (mirrors the awaitingNext
 * watcher). Used after Esc dismisses the floating tutor composer.
 */
function focusNextControl() {
  if (!props.awaitingNext) {
    editableInput.value?.focus();
    return;
  }

  if (showInlineListeningBlanks.value) {
    submitButton.value?.focus();
    return;
  }

  readonlyInput.value?.focus();
}

defineExpose({ focusNextControl });

watch(
  () => props.awaitingNext,
  async (value) => {
    await nextTick();
    if (showInlineListeningBlanks.value) {
      if (value) {
        submitButton.value?.focus();
      } else {
        blankRefs.value[0]?.focus();
      }
      return;
    }

    if (value) {
      if (isTranslation.value) {
        submitButton.value?.focus();
        return;
      }
      readonlyInput.value?.focus();
      return;
    }

    editableInput.value?.focus();
  },
  { immediate: true },
);

watch(
  () => props.question?.id,
  (nextId, prevId) => {
    if (!nextId || nextId === prevId || props.submitting) {
      return;
    }

    regenerateConfirm.value = false;

    if (props.awaitingNext) {
      return;
    }

    if (!showInlineListeningBlanks.value || !props.question?.blanks) {
      listeningAnswers.value = [];
      blankRefs.value = [];
      return;
    }

    listeningAnswers.value = props.question.blanks.map(() => '');
    blankRefs.value = props.question.blanks.map(() => null);
  },
  { immediate: true },
);

function setBlankRef(el: unknown, index: number) {
  blankRefs.value[index] = el instanceof HTMLInputElement ? el : null;
}

function handleBlankKeydown(event: KeyboardEvent, index: number) {
  if (event.key === 'ArrowRight') {
    event.preventDefault();
    blankRefs.value[Math.min(index + 1, blankRefs.value.length - 1)]?.focus();
    return;
  }

  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    blankRefs.value[Math.max(index - 1, 0)]?.focus();
  }
}

function buildListeningResponse() {
  const question = props.question;
  if (!question || !showInlineListeningBlanks.value) {
    return '';
  }

  const blanks = sortedListeningBlanks.value;
  let cursor = 0;
  let output = '';
  for (let i = 0; i < blanks.length; i += 1) {
    const blank = blanks[i];
    output += question.sentence.slice(cursor, blank.start);
    output += listeningAnswers.value[i] ?? '';
    cursor = blank.end;
  }

  output += question.sentence.slice(cursor);
  return output;
}

function handleSubmit() {
  if (showInlineListeningBlanks.value && !props.awaitingNext) {
    emit('submit', {
      response: buildListeningResponse(),
      blankAnswers: [...listeningAnswers.value],
    });
    return;
  }

  emit('submit');
}

function handleRegenerateImage() {
  if (!regenerateConfirm.value) {
    regenerateConfirm.value = true;
    return;
  }

  regenerateConfirm.value = false;
  emit('regenerate-image');
}

function getBlankWidth(answer: string) {
  return `${Math.max(6, answer.length + 3)}ch`;
}

function isIncorrectBlank(index: number) {
  const blank = sortedListeningBlanks.value[index];
  if (!showListeningCorrection.value || !blank) {
    return false;
  }

  return normalizeComparison(displayListeningAnswers.value[index] ?? '')
    !== normalizeComparison(blank.answer);
}

function normalizeComparison(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function getBlankReviewClass(index: number) {
  if (!props.awaitingNext || props.question?.type !== 'listening') {
    return '';
  }

  return isIncorrectBlank(index) ? 'inline-blank-review-wrong' : 'inline-blank-review-correct';
}
</script>
