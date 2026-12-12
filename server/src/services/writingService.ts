import { writingTopicRepository } from '../db/repositories.js';
import type { WritingTopic, WritingTopicKind } from '../types/models.js';
import { AppError } from '../utils/http.js';
import { createId } from '../utils/id.js';
import { collapseSpaces, nowIso } from '../utils/text.js';

/** Grammar / topic notes of the Expression page: one Markdown note per title. */

export function listWritingTopics() {
  return writingTopicRepository.list();
}

export function getWritingTopicById(id: string) {
  return writingTopicRepository.getById(id);
}

export function addWritingTopic(title: string, kind: WritingTopicKind = 'topic') {
  const normalized = collapseSpaces(title);
  if (!normalized) {
    throw new AppError('Title is required.');
  }

  const existing = writingTopicRepository.getByTitle(normalized);
  if (existing) {
    return { created: false as const, topic: existing };
  }

  const now = nowIso();
  const topic: WritingTopic = {
    id: createId('writing-topic'),
    title: normalized,
    kind,
    note: '',
    createdAt: now,
    updatedAt: now,
    familiarity: 0,
    known: false,
  };
  writingTopicRepository.save(topic);
  return { created: true as const, topic };
}

function updateTopic(id: string, patch: Partial<WritingTopic>) {
  const topic = getWritingTopicById(id);
  if (!topic) {
    return null;
  }

  const updated: WritingTopic = { ...topic, ...patch, updatedAt: nowIso() };
  writingTopicRepository.save(updated);
  return updated;
}

export function updateWritingTopicTitle(id: string, title: string) {
  const normalized = collapseSpaces(title);
  if (!normalized) {
    throw new AppError('Title is required.');
  }

  const duplicate = writingTopicRepository.getByTitle(normalized);
  if (duplicate && duplicate.id !== id) {
    throw new AppError('That title already exists.');
  }
  return updateTopic(id, { title: normalized });
}

export function updateWritingTopicNote(id: string, note: string) {
  return updateTopic(id, { note });
}

/** Store a new practice level (and the known flag) for one note. */
export function updateWritingTopicFamiliarity(id: string, familiarity: number, known: boolean) {
  return updateTopic(id, { familiarity, known });
}

export function removeWritingTopic(id: string) {
  if (!writingTopicRepository.getById(id)) {
    return false;
  }
  writingTopicRepository.remove(id);
  return true;
}
