<template>
  <section class="card list-card">
    <div class="section-heading inline-heading">
      <div>
        <p class="eyebrow">Vocabulary</p>
        <h2>Word List</h2>
      </div>
      <span class="count-chip">{{ activeItems.length }} items</span>
    </div>
    <div class="list-scroller">
      <button
        v-for="item in activeItems"
        :key="item.id"
        type="button"
        class="word-row"
        :class="{ active: item.id === selectedId }"
        @click="$emit('select', item.id)"
      >
        <span>{{ item.text }}</span>
        <span class="familiarity-pill">{{ item.familiarity }}</span>
      </button>

      <p v-if="activeItems.length === 0 && knownItems.length === 0" class="empty-copy">No saved words yet.</p>
      <p v-else-if="activeItems.length === 0" class="empty-copy">All saved words are marked known.</p>

      <div v-if="knownItems.length > 0" class="known-collapse">
        <button
          type="button"
          class="known-collapse-toggle"
          :aria-expanded="showKnown"
          @click="showKnown = !showKnown"
        >
          <span class="known-collapse-label">
            <ChevronDown v-if="showKnown" :size="15" />
            <ChevronRight v-else :size="15" />
            <span>Known</span>
          </span>
          <span class="known-collapse-count">{{ knownItems.length }}</span>
        </button>

        <div v-if="showKnown" class="known-collapse-list">
          <button
            v-for="item in knownItems"
            :key="item.id"
            type="button"
            class="word-row is-known"
            :class="{ active: item.id === selectedId }"
            @click="$emit('select', item.id)"
          >
            <span>{{ item.text }}</span>
            <span class="familiarity-pill known">Known</span>
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronDown, ChevronRight } from 'lucide-vue-next';
import type { VocabularyEntry } from '@/types/models';

const props = defineProps<{
  items: VocabularyEntry[];
  selectedId: string;
}>();

defineEmits<{
  select: [id: string];
}>();

const showKnown = ref(false);
const activeItems = computed(() => props.items.filter((item) => !item.known));
const knownItems = computed(() => props.items.filter((item) => Boolean(item.known)));
</script>
