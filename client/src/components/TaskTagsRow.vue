<template>
  <div ref="rowRef" class="task-tags">
    <span
      v-for="(tag, index) in displayedTags"
      :key="`${index}-${tag}`"
      class="task-tag"
      :class="{ 'task-tag-shrink': displayedTags.length === 1 }"
      :title="tag"
    >
      {{ tag }}
    </span>
    <span v-if="showEllipsis" class="task-tag task-tag-ellipsis" aria-hidden="true">...</span>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  tags: string[];
  maxTags?: number;
  hasMore?: boolean;
}>();

const rowRef = ref<HTMLElement | null>(null);
const maxAllowed = computed(() => (
  props.maxTags ? Math.min(props.tags.length, props.maxTags) : props.tags.length
));
const visibleCount = ref(maxAllowed.value);

const displayedTags = computed(() => props.tags.slice(0, visibleCount.value));
const showEllipsis = computed(() => (
  Boolean(props.hasMore) || props.tags.length > visibleCount.value
));

let fitGeneration = 0;
let observer: ResizeObserver | null = null;

async function fitToSingleLine() {
  const token = ++fitGeneration;
  const limit = maxAllowed.value;
  visibleCount.value = limit;
  await nextTick();

  const el = rowRef.value;
  if (!el || token !== fitGeneration || el.clientWidth === 0) {
    return;
  }

  while (visibleCount.value > 1 && el.scrollWidth > el.clientWidth + 1) {
    visibleCount.value -= 1;
    await nextTick();
    if (token !== fitGeneration) {
      return;
    }
  }
}

watch(
  () => [props.tags.join('\u0000'), props.maxTags ?? '', Boolean(props.hasMore)] as const,
  () => {
    void fitToSingleLine();
  },
  { immediate: true },
);

onMounted(() => {
  void fitToSingleLine();
  if (typeof ResizeObserver !== 'undefined' && rowRef.value) {
    observer = new ResizeObserver(() => {
      void fitToSingleLine();
    });
    observer.observe(rowRef.value);
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});
</script>
