<template>
  <span class="fam-badge" :title="badgeTitle">
    <span>familiarity </span>
    <span class="fam-slot">
      <span
        v-if="floatingDelta"
        :key="deltaKey"
        class="fam-delta"
        :class="floatingDelta > 0 ? 'fam-delta-up' : 'fam-delta-down'"
      >
        {{ floatingDelta > 0 ? `+${floatingDelta}` : floatingDelta }}
      </span>
      <span
        v-if="displayedKnown"
        :key="`known-${valueTick}`"
        class="fam-known"
        :class="{ 'fam-known-pop': ticking }"
      >
        known
      </span>
      <span
        v-else
        :key="`num-${valueTick}`"
        class="fam-value"
        :class="{ 'fam-value-tick': ticking }"
      >
        {{ displayedValue }}
      </span>
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { FamiliarityChange } from '@/types/models';

const props = defineProps<{
  familiarity: number;
  known?: boolean;
  change?: FamiliarityChange | null;
}>();

const displayedValue = ref(props.familiarity);
const displayedKnown = ref(Boolean(props.known));
const floatingDelta = ref(0);
const deltaKey = ref('');
const valueTick = ref(0);
const ticking = ref(false);

let swapTimer: ReturnType<typeof setTimeout> | null = null;
let clearTimer: ReturnType<typeof setTimeout> | null = null;

function clearTimers() {
  if (swapTimer) {
    clearTimeout(swapTimer);
    swapTimer = null;
  }
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
}

const badgeTitle = computed(() => (
  props.known ? `familiarity ${props.familiarity} · known` : `familiarity ${props.familiarity}`
));

function syncStatic() {
  clearTimers();
  displayedValue.value = props.familiarity;
  displayedKnown.value = Boolean(props.known);
  floatingDelta.value = 0;
  ticking.value = false;
}

function playChange(change: FamiliarityChange) {
  clearTimers();
  displayedValue.value = change.before;
  displayedKnown.value = false;
  floatingDelta.value = change.delta;
  deltaKey.value = change.key ?? `${change.id}:${change.before}:${change.after}:${change.delta}:${Date.now()}`;
  ticking.value = false;

  swapTimer = setTimeout(() => {
    displayedValue.value = change.after;
    displayedKnown.value = change.becameKnown || Boolean(props.known);
    valueTick.value += 1;
    ticking.value = true;
    swapTimer = null;
  }, 320);

  clearTimer = setTimeout(() => {
    floatingDelta.value = 0;
    ticking.value = false;
    clearTimer = null;
  }, 1350);
}

watch(
  () => [props.change?.key, props.change?.id, props.change?.delta, props.change?.becameKnown] as const,
  () => {
    const change = props.change;
    if (change && (change.delta !== 0 || change.becameKnown)) {
      playChange(change);
      return;
    }
    syncStatic();
  },
  { immediate: true },
);

watch(
  () => [props.familiarity, props.known] as const,
  () => {
    // Only sync directly when no change animation is currently in flight.
    if (!swapTimer && !clearTimer) {
      displayedValue.value = props.familiarity;
      displayedKnown.value = Boolean(props.known);
    }
  },
);

onBeforeUnmount(clearTimers);
</script>
