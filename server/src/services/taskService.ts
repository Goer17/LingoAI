import { quizRepository, taskRepository } from '../db/repositories.js';
import type { LearningTask } from '../types/models.js';
import { createId } from '../utils/id.js';
import { normalizeKey, nowIso } from '../utils/text.js';

/**
 * Background generation progress for pending tasks. In-memory by design:
 * generation runs in this process, and entries are dropped when a task leaves
 * `pending`. After a restart a pending task simply has no live progress.
 */
export interface TaskProgress {
  /** Number of planned steps; 0 while still unknown. */
  total: number;
  /** Finished steps (may advance in half steps). */
  done: number;
  /** What the generator is doing, e.g. "Adding audio for question 3 of 10". */
  label: string;
  /** The word/sentence being processed; the client truncates it. */
  detail?: string;
}

const progressRegistry = new Map<string, TaskProgress>();

export function setTaskProgress(taskId: string, progress: TaskProgress) {
  progressRegistry.set(taskId, progress);
}

export type TaskMeta = Pick<LearningTask, 'groupId' | 'groupIds' | 'groupName' | 'dailyDate'>;

/** Tasks newest first; pending ones carry their live progress. */
export function listLearningTasks() {
  return taskRepository.list().map((task) => (
    task.status === 'pending' ? { ...task, progress: progressRegistry.get(task.id) ?? null } : task
  ));
}

export function getLearningTask(id: string) {
  return taskRepository.getById(id);
}

export function createLearningTask(type: LearningTask['type'], meta: TaskMeta = {}) {
  const now = nowIso();
  const task: LearningTask = {
    id: createId('task'),
    type,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    quizSessionId: null,
    questionCount: 0,
    error: null,
    ...Object.fromEntries(Object.entries(meta).filter(([, value]) => value)),
  };

  taskRepository.save(task);
  return task;
}

function updateTask(id: string, patch: Partial<LearningTask>) {
  const current = taskRepository.getById(id);
  if (!current) {
    return null;
  }

  const updated: LearningTask = { ...current, ...patch, updatedAt: nowIso() };
  taskRepository.save(updated);
  if (updated.status !== 'pending') {
    progressRegistry.delete(id);
  }
  return updated;
}

export function markLearningTaskReady(id: string, payload: { quizSessionId: string; questionCount: number }) {
  return updateTask(id, { ...payload, status: 'ready', error: null });
}

/**
 * Mark a task failed. When `quizSessionId` is given, the partially generated
 * session is kept so Retry only back-fills the missing question assets.
 */
export function markLearningTaskFailed(id: string, error: string, quizSessionId?: string) {
  return updateTask(id, { status: 'failed', error, ...(quizSessionId ? { quizSessionId } : {}) });
}

export function markLearningTaskPending(id: string) {
  return updateTask(id, { status: 'pending', error: null });
}

export function attachRoundToTask(id: string, roundId: string) {
  return updateTask(id, { roundId });
}

export function removeLearningTask(id: string) {
  taskRepository.remove(id);
  progressRegistry.delete(id);
}

/** A finished quiz consumes the task that produced it. */
export function removeLearningTaskBySessionId(quizSessionId: string) {
  taskRepository.removeBy('quiz_session_id', quizSessionId);
}

/**
 * After a listening sentence is edited, generated-but-unfinished listening
 * tasks still carry the old wording: drop them instead of practising stale text.
 */
export function dropListeningTasksWithSentence(sentence: string) {
  const target = normalizeKey(sentence);
  for (const task of taskRepository.list()) {
    if (task.type !== 'listening' || !task.quizSessionId) {
      continue;
    }

    const session = quizRepository.getById(task.quizSessionId);
    const stale = session?.questions.some(
      (question) => question.type === 'listening' && normalizeKey(question.sentence) === target,
    );
    if (stale) {
      removeLearningTask(task.id);
    }
  }
}
