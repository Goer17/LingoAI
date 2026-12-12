import { vocabularyRepository } from '../db/repositories.js';
import type { VocabularyEntry } from '../types/models.js';
import { findSentenceImageUrl, formatMeaningText, getOrCreateSentenceImage } from './imageService.js';
import { getSettings } from './settingsService.js';

/**
 * Auto image generation ("Auto Generation" setting): example sentences of new
 * words are illustrated in the background. In-memory, best-effort FIFO with a
 * single worker; a failed sentence never blocks the rest, and the sentence
 * image cache dedupes work. A restart drops the queue — `healMissingImages`
 * re-queues what is still missing.
 */

interface QueuedItem {
  sentence: string;
  word: string;
  /** Gloss of the meaning this sentence is an example of. */
  meaning: string;
}

const MAX_QUEUE_SIZE = 500;
const queue: QueuedItem[] = [];
const pendingKeys = new Set<string>();
let draining = false;

/** Queue the entry's example sentences; returns the sentences actually queued. */
function enqueueExamples(entry: VocabularyEntry, skipCached: boolean): string[] {
  const queued: string[] = [];
  for (const meaning of entry.meanings) {
    const sentence = meaning.example?.trim();
    const key = sentence?.toLowerCase();
    if (!sentence || !key || pendingKeys.has(key) || queue.length >= MAX_QUEUE_SIZE) {
      continue;
    }
    if (skipCached && findSentenceImageUrl(sentence)) {
      continue;
    }
    pendingKeys.add(key);
    queue.push({ sentence, word: entry.text, meaning: formatMeaningText(meaning) });
    queued.push(sentence);
  }

  if (queued.length > 0) {
    void drainQueue();
  }
  return queued;
}

async function drainQueue() {
  if (draining) {
    return;
  }
  draining = true;
  try {
    for (let item = queue.shift(); item; item = queue.shift()) {
      pendingKeys.delete(item.sentence.toLowerCase());
      try {
        await getOrCreateSentenceImage(item.sentence, { word: item.word, meaning: item.meaning });
      } catch {
        // Best-effort: a failed generation must not stall the queue.
      }
    }
  } finally {
    draining = false;
  }
}

/**
 * Illustrate a freshly saved word's examples when Auto Generation is on.
 * Returns the queued sentences so the client can show "Generating...".
 */
export function enqueueAutoImageGeneration(entry: VocabularyEntry): string[] {
  return getSettings().autoImageGeneration ? enqueueExamples(entry, false) : [];
}

/** Re-queue missing example images of the newest `limit` words (startup healing pass). */
export function healMissingImages(limit = 50): number {
  if (!getSettings().autoImageGeneration) {
    return 0;
  }

  return vocabularyRepository
    .list()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
    .reduce((count, entry) => count + enqueueExamples(entry, true).length, 0);
}
