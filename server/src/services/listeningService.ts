import { listeningGroupRepository, listeningRepository } from '../db/repositories.js';
import {
  LISTENING_FULL_BLANK_FAMILIARITY,
  LISTENING_MAX_FAMILIARITY,
  LISTENING_MIN_BLANK_RATIO,
  shiftFamiliarity,
} from '../config/familiarity.js';
import type { ChatMessage, FamiliarityChange, ListeningEntry, ListeningGroup, QuizDraftQuestion } from '../types/models.js';
import { AppError } from '../utils/http.js';
import { createId } from '../utils/id.js';
import { collapseSpaces, normalizeKey, nowIso } from '../utils/text.js';
import { pickByFamiliarity } from '../utils/quizSelection.js';
import { deleteAudioFile } from './audioService.js';
import { dropListeningTasksWithSentence } from './taskService.js';

/** Fixed topic that always exists and catches sentences of deleted topics. */
export const DEFAULT_GROUP_NAME = 'Default';

function getDefaultGroup(): ListeningGroup {
  const existing = listeningGroupRepository.list().find((group) => group.name === DEFAULT_GROUP_NAME);
  if (existing) {
    return existing;
  }

  const now = nowIso();
  const group: ListeningGroup = { id: createId('lgroup'), name: DEFAULT_GROUP_NAME, createdAt: now, updatedAt: now };
  listeningGroupRepository.save(group);
  return group;
}

// ---------------------------------------------------------------------------
// Groups (topics)
// ---------------------------------------------------------------------------

export function listListeningGroups() {
  getDefaultGroup();
  return listeningGroupRepository.list();
}

export function getListeningGroupById(id: string) {
  return listeningGroupRepository.getById(id);
}

export function findListeningGroupByName(name: string) {
  const target = normalizeKey(name);
  return listListeningGroups().find((group) => normalizeKey(group.name) === target) ?? null;
}

export function createListeningGroup(name: string) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new AppError('Group name is required.');
  }

  const existing = findListeningGroupByName(trimmed);
  if (existing) {
    return { created: false as const, group: existing };
  }

  const now = nowIso();
  const group: ListeningGroup = { id: createId('lgroup'), name: trimmed, createdAt: now, updatedAt: now };
  listeningGroupRepository.save(group);
  return { created: true as const, group };
}

/** Delete a topic; its sentences move to Default. Default itself is kept. */
export function deleteListeningGroup(id: string) {
  const group = listeningGroupRepository.getById(id);
  if (!group || group.name === DEFAULT_GROUP_NAME) {
    return false;
  }

  const defaultGroupId = getDefaultGroup().id;
  for (const entry of listListeningEntries(id)) {
    listeningRepository.save({ ...entry, groupId: defaultGroupId, updatedAt: nowIso() });
  }
  listeningGroupRepository.remove(id);
  return true;
}

// ---------------------------------------------------------------------------
// Sentences
// ---------------------------------------------------------------------------

export function listListeningEntries(groupId?: string) {
  const all = listeningRepository.list();
  return groupId ? all.filter((entry) => entry.groupId === groupId) : all;
}

export function getListeningEntryById(id: string) {
  return listeningRepository.getById(id);
}

/** Quiz picks among not-yet-known sentences (optionally one topic). */
export function pickListeningEntries(groupId?: string, limit = 10) {
  return pickByFamiliarity(listListeningEntries(groupId).filter((entry) => !entry.known), limit);
}

export function addListeningSentence(sentence: string, groupId?: string) {
  const text = collapseSpaces(sentence);
  const existing = listeningRepository.getBySentence(text);
  if (existing) {
    return { created: false as const, entry: existing };
  }

  const now = nowIso();
  const entry: ListeningEntry = {
    id: createId('listen'),
    sentence: text,
    familiarity: 0,
    createdAt: now,
    updatedAt: now,
    note: '',
    chatHistory: [],
    groupId: groupId || getDefaultGroup().id,
  };

  listeningRepository.save(entry);
  return { created: true as const, entry };
}

export function removeListeningSentence(id: string) {
  const existing = getListeningEntryById(id);
  if (!existing) {
    return false;
  }

  deleteAudioFile(existing.audioFile);
  listeningRepository.remove(id);
  return true;
}

function updateListeningEntry(id: string, patch: (entry: ListeningEntry) => Partial<ListeningEntry>) {
  const current = getListeningEntryById(id);
  if (!current) {
    return null;
  }

  const updated: ListeningEntry = { ...current, ...patch(current), updatedAt: nowIso() };
  listeningRepository.save(updated);
  return updated;
}

export function setListeningAudioFile(id: string, audioFile: string) {
  return updateListeningEntry(id, () => ({ audioFile }));
}

export function updateListeningNote(id: string, note: string) {
  return updateListeningEntry(id, () => ({ note }));
}

export function appendListeningChat(id: string, role: ChatMessage['role'], content: string) {
  return updateListeningEntry(id, (entry) => ({
    chatHistory: [...entry.chatHistory, { id: createId('chat'), role, content, createdAt: nowIso() }],
  }));
}

export function clearListeningChat(id: string) {
  return updateListeningEntry(id, () => ({ chatHistory: [] }));
}

/**
 * Rewrite a practice sentence. Its audio belongs to the old wording, so it is
 * dropped (regenerated on demand); familiarity, note and chat are kept.
 */
export function updateListeningSentenceText(id: string, sentence: string) {
  const current = getListeningEntryById(id);
  if (!current) {
    return null;
  }

  const text = collapseSpaces(sentence);
  if (!text) {
    throw new AppError('Sentence cannot be empty.');
  }
  if (text === current.sentence) {
    return current;
  }

  const duplicate = listeningRepository.getBySentence(text);
  if (duplicate && duplicate.id !== id) {
    throw new AppError('This sentence already exists.');
  }

  const updated = updateListeningEntry(id, () => ({ sentence: text, audioFile: undefined }));
  deleteAudioFile(current.audioFile);
  dropListeningTasksWithSentence(current.sentence);
  return updated;
}

/** Shift one listening sentence's familiarity by `delta` and return entry + change summary. */
export function adjustListeningFamiliarity(
  sentence: string,
  delta: number,
): { entry: ListeningEntry; change: FamiliarityChange } | null {
  const entry = listeningRepository.getBySentence(collapseSpaces(sentence));
  if (!entry) {
    return null;
  }
  if (entry.known || delta === 0) {
    return {
      entry,
      change: {
        kind: 'listening',
        id: entry.id,
        before: entry.familiarity,
        after: entry.familiarity,
        delta: 0,
        becameKnown: false,
      },
    };
  }

  const next = shiftFamiliarity(entry, delta, LISTENING_MAX_FAMILIARITY);
  listeningRepository.save(next);
  return {
    entry: next,
    change: {
      kind: 'listening',
      id: entry.id,
      before: entry.familiarity,
      after: next.familiarity,
      delta,
      becameKnown: Boolean(!entry.known && next.known),
    },
  };
}

/** Apply one listening quiz answer: +1 for correct, unchanged for wrong. */
export function applyListeningResult(sentence: string, isCorrect: boolean) {
  return adjustListeningFamiliarity(sentence, isCorrect ? 1 : 0);
}

/**
 * Batch fallback for legacy quiz answers that were submitted before per-question
 * familiarity updates existed.
 */
export function applyListeningResults(results: Array<{ sentence: string; isCorrect: boolean }>) {
  const solved = new Set(
    results.filter((item) => item.isCorrect).map((item) => normalizeKey(item.sentence)),
  );

  for (const entry of listeningRepository.list()) {
    if (entry.known || !solved.has(normalizeKey(entry.sentence))) {
      continue;
    }
    listeningRepository.save(shiftFamiliarity(entry, 1, LISTENING_MAX_FAMILIARITY));
  }

  return listeningRepository.list();
}

// ---------------------------------------------------------------------------
// Quiz drafts
// ---------------------------------------------------------------------------

function blankRatio(familiarity: number) {
  if (familiarity >= LISTENING_FULL_BLANK_FAMILIARITY) {
    return 1;
  }
  return LISTENING_MIN_BLANK_RATIO + (1 - LISTENING_MIN_BLANK_RATIO) * (familiarity / LISTENING_FULL_BLANK_FAMILIARITY);
}

/**
 * Listening question for a sentence: a share of its words is blanked, growing
 * with familiarity. The longest words go first (harder to catch by ear and
 * carry more meaning); ties are shuffled so repeats stay fresh.
 */
export function createListeningQuizDraft(entry: ListeningEntry): QuizDraftQuestion {
  const sentence = entry.sentence;
  const words = [...sentence.matchAll(/[A-Za-z']+/g)].map((match) => ({
    text: match[0],
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
  }));

  const count = Math.max(1, Math.min(words.length, Math.round(words.length * blankRatio(entry.familiarity))));
  const blanked = words
    .map((word, position) => ({ word, position }))
    .sort((a, b) => b.word.text.length - a.word.text.length || Math.random() - 0.5)
    .slice(0, count)
    .sort((a, b) => a.position - b.position)
    .map((item) => item.word);

  return {
    type: 'listening',
    word: sentence,
    sentence,
    answer: sentence,
    ttsText: sentence,
    blanks: blanked.map((word) => ({ start: word.start, end: word.end, answer: word.text })),
  };
}
