import { vocabularyRepository } from '../db/repositories.js';
import {
  shiftFamiliarity,
  VOCABULARY_DECAY_THRESHOLD,
  VOCABULARY_MAX_FAMILIARITY,
} from '../config/familiarity.js';
import { createId } from '../utils/id.js';
import { nowIso } from '../utils/text.js';
import { pickByFamiliarity } from '../utils/quizSelection.js';
import type { ChatMessage, FamiliarityChange, SearchResult, VocabularyEntry } from '../types/models.js';
import { deleteAudioFile } from './audioService.js';
import { resolvePronunciation } from './dictionaryService.js';

export function listVocabulary() {
  return vocabularyRepository.list();
}

export function getWordById(id: string) {
  return vocabularyRepository.getById(id);
}

export function findWordByText(text: string) {
  return vocabularyRepository.getByText(text);
}

/** Quiz picks: not-yet-known words, weakest first plus a random slice. */
export function pickQuizWords(limit = 10) {
  return pickByFamiliarity(listVocabulary().filter((entry) => !entry.known), limit);
}

export function addWord(result: SearchResult) {
  const existing = findWordByText(result.text);
  if (existing) {
    return { created: false as const, entry: existing };
  }

  const now = nowIso();
  const entry: VocabularyEntry = {
    id: createId('word'),
    text: result.text,
    type: result.type,
    familiarity: 0,
    createdAt: now,
    updatedAt: now,
    note: '',
    pronunciation: resolvePronunciation(result.text) ?? result.pronunciation,
    meanings: result.meanings,
    derivatives: result.derivatives,
    ttsText: result.ttsText,
    chatHistory: [],
  };

  vocabularyRepository.save(entry);
  return { created: true as const, entry };
}

function updateWord(id: string, patch: (entry: VocabularyEntry) => Partial<VocabularyEntry>) {
  const current = getWordById(id);
  if (!current) {
    return null;
  }

  const updated: VocabularyEntry = { ...current, ...patch(current), updatedAt: nowIso() };
  vocabularyRepository.save(updated);
  return updated;
}

export function updateWordNote(id: string, note: string) {
  return updateWord(id, () => ({ note }));
}

export function setWordAudioFile(id: string, audioFile: string) {
  return updateWord(id, () => ({ audioFile }));
}

export function appendWordChat(id: string, role: ChatMessage['role'], content: string) {
  return updateWord(id, (entry) => ({
    chatHistory: [...entry.chatHistory, { id: createId('chat'), role, content, createdAt: nowIso() }],
  }));
}

export function clearWordChat(id: string) {
  return updateWord(id, () => ({ chatHistory: [] }));
}

export function removeWord(id: string) {
  const current = getWordById(id);
  if (!current) {
    return false;
  }

  deleteAudioFile(current.audioFile);
  vocabularyRepository.remove(id);
  return true;
}

function wordDelta(entry: VocabularyEntry, isCorrect: boolean) {
  if (entry.known) {
    return 0;
  }
  if (isCorrect) {
    return 1;
  }
  return entry.familiarity >= VOCABULARY_DECAY_THRESHOLD ? -1 : 0;
}

/** Shift one word's familiarity by `delta` and return the updated entry + change summary. */
export function adjustWordFamiliarity(
  word: string,
  delta: number,
): { entry: VocabularyEntry; change: FamiliarityChange } | null {
  const entry = findWordByText(word);
  if (!entry) {
    return null;
  }
  if (entry.known || delta === 0) {
    return {
      entry,
      change: {
        kind: 'word',
        id: entry.id,
        before: entry.familiarity,
        after: entry.familiarity,
        delta: 0,
        becameKnown: false,
      },
    };
  }

  const next = shiftFamiliarity(entry, delta, VOCABULARY_MAX_FAMILIARITY);
  vocabularyRepository.save(next);
  return {
    entry: next,
    change: {
      kind: 'word',
      id: entry.id,
      before: entry.familiarity,
      after: next.familiarity,
      delta,
      becameKnown: Boolean(!entry.known && next.known),
    },
  };
}

/**
 * Apply one vocabulary quiz answer: +1 for correct; for wrong answers, -1 when
 * familiarity >= 12, otherwise unchanged.
 */
export function applyWordResult(word: string, isCorrect: boolean) {
  const entry = findWordByText(word);
  if (!entry) {
    return null;
  }
  return adjustWordFamiliarity(word, wordDelta(entry, isCorrect));
}

/**
 * Batch fallback for legacy quiz answers that were submitted before per-question
 * familiarity updates existed.
 */
export function applyWordResults(results: Array<{ word: string; isCorrect: boolean }>) {
  const byText = new Map(results.map((item) => [item.word.trim().toLowerCase(), item.isCorrect]));

  for (const entry of vocabularyRepository.list()) {
    const isCorrect = byText.get(entry.text.trim().toLowerCase());
    if (entry.known || isCorrect === undefined) {
      continue;
    }
    const delta = wordDelta(entry, isCorrect);
    if (delta === 0) {
      continue;
    }
    vocabularyRepository.save(shiftFamiliarity(entry, delta, VOCABULARY_MAX_FAMILIARITY));
  }

  return vocabularyRepository.list();
}
