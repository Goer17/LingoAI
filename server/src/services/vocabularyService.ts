import { vocabularyRepository } from '../db/repositories.js';
import { shiftFamiliarity, VOCABULARY_MAX_FAMILIARITY } from '../config/familiarity.js';
import { createId } from '../utils/id.js';
import { nowIso } from '../utils/text.js';
import { pickByFamiliarity } from '../utils/quizSelection.js';
import type { ChatMessage, SearchResult, VocabularyEntry } from '../types/models.js';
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

/**
 * Apply quiz results by word text: +1 for correct, -1 for wrong. `onlyReward`
 * ignores wrong answers (mistake reviews only ever reward).
 */
export function applyWordResults(results: Array<{ word: string; isCorrect: boolean }>, onlyReward = false) {
  const byText = new Map(results.map((item) => [item.word.trim().toLowerCase(), item.isCorrect]));

  for (const entry of vocabularyRepository.list()) {
    const isCorrect = byText.get(entry.text.trim().toLowerCase());
    if (entry.known || isCorrect === undefined || (onlyReward && !isCorrect)) {
      continue;
    }
    vocabularyRepository.save(shiftFamiliarity(entry, isCorrect ? 1 : -1, VOCABULARY_MAX_FAMILIARITY));
  }

  return vocabularyRepository.list();
}
