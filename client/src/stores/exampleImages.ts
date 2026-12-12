import { ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '@/services/api';

interface ExampleImageState {
  url: string;
  loading: boolean;
  error: string;
}

const POLL_INTERVAL_MS = 3000;
/** Background generation that takes longer than this is treated as lost. */
const MAX_POLL_MS = 3 * 60 * 1000;

/**
 * Illustrations of example sentences, keyed by sentence text. Survives page
 * navigation: sentences queued by Auto Generation are polled until the
 * background job stores their image.
 */
export const useExampleImagesStore = defineStore('exampleImages', () => {
  const images = ref<Record<string, ExampleImageState>>({});
  const pendingSince = new Map<string, number>();
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  function state(sentence: string) {
    return images.value[sentence] ?? null;
  }

  function set(sentence: string, next: ExampleImageState) {
    images.value[sentence] = next;
  }

  async function generate(sentence: string, word?: string, force = false) {
    const current = state(sentence);
    if (current?.loading) {
      return;
    }

    set(sentence, { url: current?.url ?? '', loading: true, error: '' });
    try {
      const { imageUrl } = await api.generateSentenceImage(sentence, word, force);
      set(sentence, { url: imageUrl, loading: false, error: '' });
    } catch (err) {
      set(sentence, {
        url: current?.url ?? '',
        loading: false,
        error: err instanceof Error ? err.message : 'Image generation failed.',
      });
    }
  }

  /** Adopt an already generated image (used when a word card opens). */
  async function lookup(sentence: string) {
    try {
      const { imageUrl } = await api.lookupSentenceImage(sentence);
      if (imageUrl) {
        set(sentence, { url: imageUrl, loading: false, error: '' });
      }
    } catch {
      // The user can still generate manually.
    }
  }

  /** Mark sentences that the server is generating in the background, and poll for them. */
  function markLoading(sentences: string[]) {
    for (const sentence of sentences) {
      if (!state(sentence)?.url) {
        set(sentence, { url: '', loading: true, error: '' });
        pendingSince.set(sentence, Date.now());
      }
    }
    if (!pollTimer && pendingSince.size > 0) {
      pollTimer = setInterval(() => void poll(), POLL_INTERVAL_MS);
    }
  }

  async function poll() {
    for (const [sentence, since] of pendingSince) {
      if (Date.now() - since > MAX_POLL_MS) {
        // Lost or failed job: fall back to idle so the user can generate manually.
        set(sentence, { url: '', loading: false, error: '' });
        pendingSince.delete(sentence);
        continue;
      }

      await lookup(sentence);
      if (state(sentence)?.url) {
        pendingSince.delete(sentence);
      }
    }

    if (pendingSince.size === 0 && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  return { state, generate, lookup, markLoading };
});
