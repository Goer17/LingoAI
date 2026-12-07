import { mistakeRepository, quizRepository, taskRepository } from '../db/repositories.js';
import { clearTaskProgress } from './taskProgressService.js';
import { ensureListeningMaskedSentence } from './fillBlankService.js';
import type { LearningTask, MistakeEntry, QuizSession } from '../types/models.js';
import { createId } from '../utils/id.js';
import { createQuizSession } from './quizService.js';
import { getOrCreateSentenceImage } from './imageService.js';

function sameMistake(a: MistakeEntry, b: Omit<MistakeEntry, 'id' | 'createdAt' | 'updatedAt'>) {
  return (
    a.type === b.type
    && a.word.toLowerCase() === b.word.toLowerCase()
    && a.answer.toLowerCase() === b.answer.toLowerCase()
    && a.sentence.trim() === b.sentence.trim()
  );
}

export function listLearningTasks() {
  return taskRepository.list();
}

export function getLearningTask(id: string) {
  return taskRepository.getById(id) ?? null;
}

export function createLearningTask(
  type: LearningTask['type'],
  meta?: { groupId?: string; groupName?: string; dailyDate?: string },
) {
  const now = new Date().toISOString();
  const task: LearningTask = {
    id: createId('task'),
    type,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    quizSessionId: null,
    questionCount: 0,
    error: null,
    ...(meta?.groupId ? { groupId: meta.groupId } : {}),
    ...(meta?.groupName ? { groupName: meta.groupName } : {}),
    ...(meta?.dailyDate ? { dailyDate: meta.dailyDate } : {}),
  };

  taskRepository.save(task);
  return task;
}

export function markLearningTaskReady(id: string, payload: { quizSessionId?: string | null; questionCount: number }) {
  const current = getLearningTask(id);
  if (!current) {
    return null;
  }

  const updated: LearningTask = {
    ...current,
    status: 'ready',
    updatedAt: new Date().toISOString(),
    quizSessionId: payload.quizSessionId ?? null,
    questionCount: payload.questionCount,
    error: null,
  };

  taskRepository.save(updated);
  clearTaskProgress(id);
  return updated;
}

/**
 * Mark a task failed. When `quizSessionId` is provided, the partially
 * generated session is preserved so a later Retry can reuse the questions
 * that already have their audio/images ready.
 */
export function markLearningTaskFailed(id: string, error: string, payload?: { quizSessionId?: string | null }) {
  const current = getLearningTask(id);
  if (!current) {
    return null;
  }

  const updated: LearningTask = {
    ...current,
    status: 'failed',
    updatedAt: new Date().toISOString(),
    error,
    quizSessionId: payload && payload.quizSessionId !== undefined
      ? payload.quizSessionId
      : current.quizSessionId,
  };

  taskRepository.save(updated);
  clearTaskProgress(id);
  return updated;
}

/** Put a failed task back into the pending queue (used by Retry). */
export function markLearningTaskPending(id: string) {
  const current = getLearningTask(id);
  if (!current) {
    return null;
  }

  const updated: LearningTask = {
    ...current,
    status: 'pending',
    updatedAt: new Date().toISOString(),
    error: null,
  };

  taskRepository.save(updated);
  return updated;
}

export function removeLearningTaskByQuizSessionId(quizSessionId: string) {
  taskRepository.removeByQuizSessionId(quizSessionId);
}

export function removeLearningTask(id: string) {
  taskRepository.remove(id);
  clearTaskProgress(id);
}

/** Point an expression practice task at the round it generated. */
export function attachRoundToTask(id: string, roundId: string, questionCount: number) {
  const current = getLearningTask(id);
  if (!current) {
    return null;
  }

  const updated: LearningTask = {
    ...current,
    roundId,
    questionCount,
    updatedAt: new Date().toISOString(),
  };

  taskRepository.save(updated);
  return updated;
}

export function clearFailedLearningTask(id: string) {
  const task = getLearningTask(id);
  if (!task) {
    return { ok: false as const, reason: 'not_found' as const };
  }

  taskRepository.remove(id);
  clearTaskProgress(id);
  return { ok: true as const };
}

export function listMistakeEntries() {
  return mistakeRepository.list();
}

export function upsertMistakesFromSession(session: QuizSession) {
  const existing = mistakeRepository.list();

  for (const answer of session.answers) {
    if (answer.isCorrect) {
      continue;
    }

    const question = session.questions.find((item) => item.id === answer.questionId);
    if (!question) {
      continue;
    }

    const now = new Date().toISOString();
    const draft = {
      type: question.type,
      word: question.word,
      sentence: question.sentence,
      answer: question.answer,
      ttsText: question.ttsText,
      audioUrl: question.audioUrl,
      imageUrl: question.imageUrl,
      blanks: question.blanks,
    };

    const matched = existing.find((item) => sameMistake(item, draft));
    if (matched) {
      mistakeRepository.save({
        ...matched,
        updatedAt: now,
      });
      continue;
    }

    const entry: MistakeEntry = {
      id: createId('mistake'),
      createdAt: now,
      updatedAt: now,
      ...draft,
    };

    mistakeRepository.save(entry);
    existing.push(entry);
  }

  return mistakeRepository.list();
}

export function removeMistakeEntries(ids: string[]) {
  for (const id of ids) {
    mistakeRepository.remove(id);
  }

  return mistakeRepository.list();
}

/**
 * Remove the mistake entry produced by a specific quiz question. Used when a
 * learner appeal flips an answer from wrong to right after the session was
 * already graded.
 */
export function removeMistakeForQuestion(session: QuizSession, questionId: string) {
  const question = session.questions.find((item) => item.id === questionId);
  if (!question) {
    return mistakeRepository.list();
  }

  const draft = {
    type: question.type,
    word: question.word,
    sentence: question.sentence,
    answer: question.answer,
  };

  const matched = mistakeRepository.list().filter((item) => sameMistake(item, draft));

  return removeMistakeEntries(matched.map((item) => item.id));
}

/**
 * Record a wrong translation attempt in the mistakes notebook. Stored as a
 * `fill_blank` entry so the existing notebook UI renders it; `source` marks it
 * as a translation drill so quiz review skips it.
 */
export function recordTranslationMistake(input: {
  chinese: string;
  reference: string;
  learnerAnswer: string;
  corrected?: string;
  reason?: string;
}) {
  const existing = mistakeRepository.list();
  const now = new Date().toISOString();
  const draft = {
    type: 'translation' as const,
    word: input.reference,
    sentence: input.chinese,
    answer: input.reference,
    source: 'expression' as const,
    chinese: input.chinese,
    learnerAnswer: input.learnerAnswer,
    ...(input.corrected ? { corrected: input.corrected } : {}),
    ...(input.reason ? { reason: input.reason } : {}),
  };

  const matched = existing.find((item) => (
    item.source === 'expression'
    && item.sentence.trim() === input.chinese.trim()
    && item.answer.trim() === input.reference.trim()
  ));

  if (matched) {
    mistakeRepository.save({
      ...matched,
      ...draft,
      updatedAt: now,
    });
    return matched.id;
  }

  const entry: MistakeEntry = {
    id: createId('mistake'),
    createdAt: now,
    updatedAt: now,
    ...draft,
  };
  mistakeRepository.save(entry);
  return entry.id;
}

/**
 * After a listening sentence is edited, any generated-but-unfinished listening
 * task still carries the old wording. Those tasks are disposable snapshots, so
 * drop them instead of letting the user practise stale text.
 */
export function dropListeningTasksWithSentence(sentence: string) {
  const target = sentence.trim().replace(/\s+/g, ' ');
  let dropped = 0;

  for (const task of taskRepository.list()) {
    if (task.type !== 'listening' || !task.quizSessionId) {
      continue;
    }

    const session = quizRepository.getById(task.quizSessionId);
    const stale = session?.questions.some(
      (question) => question.type === 'listening' && question.sentence.trim().replace(/\s+/g, ' ') === target,
    );
    if (!stale) {
      continue;
    }

    taskRepository.remove(task.id);
    clearTaskProgress(task.id);
    dropped += 1;
  }

  return dropped;
}

/** Drop the practice task once its round is finished. */
export function removeLearningTaskByRoundId(roundId: string) {
  const task = taskRepository.list().find((item) => item.roundId === roundId);
  if (!task) {
    return false;
  }

  taskRepository.remove(task.id);
  clearTaskProgress(task.id);
  return true;
}

/** Translation drills that are waiting in the notebook. */
export function listTranslationMistakes() {
  return mistakeRepository.list().filter((item) => item.source === 'expression');
}

/** Drop a translation mistake once the learner gets it right in a review. */
export function clearTranslationMistake(chinese: string, reference: string) {
  const match = mistakeRepository.list().find((item) => (
    item.source === 'expression'
    && item.sentence.trim() === chinese.trim()
    && item.answer.trim() === reference.trim()
  ));

  if (!match) {
    return false;
  }

  mistakeRepository.remove(match.id);
  return true;
}

export async function createMistakeReviewSession() {
  // Translation drills are reviewed by practising again, not as fill-blanks.
  const mistakes = mistakeRepository.list().slice(0, 10);
  if (mistakes.length === 0) {
    return null;
  }

  const questions = await Promise.all(mistakes.map(async (entry) => {
    let imageUrl = entry.imageUrl;
    if (entry.type === 'fill_blank' && !entry.audioUrl) {
      try {
        const image = await getOrCreateSentenceImage(entry.sentence, { word: entry.word });
        imageUrl = image.imageUrl;
        if (imageUrl !== entry.imageUrl) {
          mistakeRepository.save({
            ...entry,
            imageUrl,
            updatedAt: new Date().toISOString(),
          });
        }
      } catch {
        // Image generation is best-effort: the question stays usable without it.
      }
    }

    // Legacy vocabulary listening mistakes may have stored the target phrase's
    // lemma ("hand out") instead of the surface form the sentence actually
    // uses ("handed out"), leaving the review with no blank to fill. Re-run
    // the same blank normalization as generation (LLM repair + deterministic
    // fallback) so the review still shows a blank AND grades against what the
    // learner hears, and persist the corrected answer so the notebook
    // self-heals. (Listening-task mistakes keep their inline `blanks` render
    // path untouched.)
    if (entry.type === 'listening' && !(Array.isArray(entry.blanks) && entry.blanks.length > 0)) {
      const normalized = await ensureListeningMaskedSentence({
        type: 'listening',
        word: entry.word,
        sentence: entry.sentence,
        answer: entry.answer,
      });
      // Fallback returns the raw sentence as maskedSentence — only swap in the
      // question when we actually produced a blank.
      if (normalized.maskedSentence !== normalized.sentence) {
        if (normalized.answer !== entry.answer) {
          mistakeRepository.save({
            ...entry,
            answer: normalized.answer,
            updatedAt: new Date().toISOString(),
          });
        }
        return {
          id: createId('question'),
          type: entry.type,
          word: entry.word,
          sentence: normalized.sentence,
          answer: normalized.answer,
          answerVariants: normalized.answerVariants,
          maskedSentence: normalized.maskedSentence,
          ttsText: entry.ttsText,
          audioUrl: entry.audioUrl,
          imageUrl,
          mistakeId: entry.id,
        };
      }
    }

    return {
      id: createId('question'),
      type: entry.type,
      word: entry.word,
      sentence: entry.sentence,
      answer: entry.answer,
      ttsText: entry.ttsText,
      audioUrl: entry.audioUrl,
      imageUrl,
      blanks: entry.blanks,
      mistakeId: entry.id,
    };
  }));

  return createQuizSession(questions, 'mistake_review');
}

export function reconcileMistakesForCompletedSession(session: QuizSession) {
  if (session.sourceType !== 'mistake_review') {
    return mistakeRepository.list();
  }

  const solvedIds = session.answers
    .filter((item) => item.isCorrect)
    .map((item) => session.questions.find((question) => question.id === item.questionId)?.mistakeId)
    .filter((id): id is string => Boolean(id));

  return removeMistakeEntries(solvedIds);
}
