import { expressionRoundRepository } from '../db/expressionRounds.js';
import { createExpressionQuestionsPrompt } from '../prompts/expressionQuestionsPrompt.js';
import { generateExpressionQuestions } from './openaiService.js';
import { createQuizSession } from './quizService.js';
import { getSettings } from './settingsService.js';
import {
  getWritingTopicById,
  listWritingTopics,
  updateWritingTopicFamiliarity,
} from './writingService.js';
import type { ExpressionQuestion, ExpressionRound, WritingTopic, WritingTopicKind } from '../types/models.js';
import {
  attachRoundToTask,
  markLearningTaskFailed,
  markLearningTaskReady,
  recordTranslationMistake,
  removeLearningTaskByRoundId,
} from './taskService.js';

import { createId } from '../utils/id.js';

/** Rounds fed back to the model so it can avoid repeats and target weak spots. */
const HISTORY_ROUNDS = 5;
/** One familiarity point is worth this many correct answers, see bumpFamiliarity. */
const EASY_PASS_RATIO = 0.9;
const HARD_PASS_FROM = 8;
export const EXPRESSION_MAX_FAMILIARITY = 16;

export const DEFAULT_EXPRESSION_QUESTIONS = 20;

function questionCount() {
  const configured = getSettings().expressionMaxQuestions;
  if (typeof configured !== 'number' || !Number.isFinite(configured)) {
    return DEFAULT_EXPRESSION_QUESTIONS;
  }
  return Math.min(50, Math.max(1, Math.round(configured)));
}

function normalizeTopic(topic: WritingTopic): WritingTopic {
  return {
    ...topic,
    familiarity: typeof topic.familiarity === 'number' ? topic.familiarity : 0,
    known: Boolean(topic.known),
  };
}

/** Active (not yet known) notes of one kind, lowest familiarity first. */
export function listPracticeTopics(kind: WritingTopicKind) {
  return listWritingTopics()
    .map(normalizeTopic)
    .filter((topic) => (topic.kind ?? 'topic') === kind && !topic.known)
    .sort((a, b) => (
      a.familiarity - b.familiarity
      || b.createdAt.localeCompare(a.createdAt)
    ));
}

/** Lowest familiarity, ties broken by the newest note. Null when none left. */
export function pickPracticeTopic(kind: WritingTopicKind): WritingTopic | null {
  return listPracticeTopics(kind)[0] ?? null;
}

function historyFor(topicIds: string[]) {
  return expressionRoundRepository
    .listRecent(200)
    .filter((round) => round.completedAt && round.topicIds.some((id) => topicIds.includes(id)))
    .slice(0, HISTORY_ROUNDS);
}

/**
 * Generate a round for the given notes. The model sees each note plus the last
 * few rounds on those notes, so repeats are avoided and weak spots resurface.
 */
export async function generateRound(options: {
  topicIds: string[];
  source: 'manual' | 'daily';
}): Promise<ExpressionRound> {
  const notes = options.topicIds
    .map((id) => getWritingTopicById(id))
    .map((topic) => (topic ? normalizeTopic(topic) : null))
    .filter((topic): topic is WritingTopic => Boolean(topic && topic.note.trim()));

  if (notes.length === 0) {
    throw new Error('The selected note is empty. Write something first.');
  }

  const count = questionCount();
  const prompt = createExpressionQuestionsPrompt({
    notes: notes.map((note) => ({ title: note.title, kind: note.kind, note: note.note })),
    history: historyFor(notes.map((note) => note.id)),
    count,
  });

  const generated = await generateExpressionQuestions(prompt);
  const questions: ExpressionQuestion[] = generated.questions.slice(0, count).map((item) => ({
    id: createId('expr-q'),
    chinese: item.chinese.trim(),
    reference: item.reference.trim(),
  }));

  if (questions.length === 0) {
    throw new Error('The model returned no questions.');
  }

  const round: ExpressionRound = {
    id: createId('expr-round'),
    topicIds: notes.map((note) => note.id),
    topicTitles: notes.map((note) => note.title),
    topicKinds: notes.map((note) => note.kind),
    source: options.source,
    createdAt: new Date().toISOString(),
    questions,
  };

  expressionRoundRepository.save(round);
  return round;
}

/**
 * Older practice tasks stored a round but no quiz session (the UI used to render
 * the round directly). Rebuild the session on demand so those tasks stay usable.
 */
export async function ensurePracticeSession(taskId: string) {
  const { getLearningTask, attachRoundToTask, markLearningTaskReady } = await import('./taskService.js');
  const task = getLearningTask(taskId);
  if (!task || task.type !== 'expression') {
    return null;
  }

  if (task.quizSessionId) {
    return task;
  }

  const roundId = task.roundId;
  const round = roundId ? expressionRoundRepository.getById(roundId) : null;
  if (!round) {
    return task;
  }

  const session = createQuizSession(
    round.questions.map((question) => ({
      id: question.id,
      type: 'translation' as const,
      word: question.reference,
      sentence: question.chinese,
      answer: question.reference,
    })),
    'expression_task',
  );
  session.expressionTopicIds = round.topicIds;
  const { quizRepository } = await import('../db/repositories.js');
  quizRepository.save(session);

  attachRoundToTask(taskId, round.id, round.questions.length);
  return markLearningTaskReady(taskId, {
    questionCount: round.questions.length,
    quizSessionId: session.id,
  });
}

export async function runPracticeTask(taskId: string, topicIds: string[], source: 'manual' | 'daily') {
  try {
    const round = await generateRound({ topicIds, source });
    attachRoundToTask(taskId, round.id, round.questions.length);

    // The practice runs through the same quiz session the rest of the app uses,
    // so the card, judging, tutor chat and mistake handling are shared.
    const session = createQuizSession(
      round.questions.map((question) => ({
        id: question.id,
        type: 'translation' as const,
        word: question.reference,
        sentence: question.chinese,
        answer: question.reference,
      })),
      'expression_task',
    );
    session.expressionTopicIds = round.topicIds;
    // createQuizSession already persisted the session; add the topic ids.
    const { quizRepository } = await import('../db/repositories.js');
    quizRepository.save(session);

    markLearningTaskReady(taskId, { questionCount: round.questions.length, quizSessionId: session.id });
  } catch (error) {
    markLearningTaskFailed(taskId, error instanceof Error ? error.message : 'Question generation failed.');
  }
}

/**
 * Finished expression session: bump familiarity for the drilled notes using the
 * same rules as before (90% below 8, perfect above 8, >16 marks the note known).
 */
export function completeExpressionSession(session: {
  expressionTopicIds?: string[];
  answers: Array<{ isCorrect: boolean }>;
}) {
  const topicIds = session.expressionTopicIds ?? [];
  if (topicIds.length === 0) {
    return;
  }

  const total = session.answers.length;
  const correct = session.answers.filter((answer) => answer.isCorrect).length;
  const accuracy = total > 0 ? correct / total : 0;

  for (const id of topicIds) {
    const raw = getWritingTopicById(id);
    if (!raw) {
      continue;
    }

    const topic = normalizeTopic(raw);
    const required = topic.familiarity > HARD_PASS_FROM ? 1 : EASY_PASS_RATIO;
    if (accuracy + 1e-9 < required) {
      continue;
    }

    const next = topic.familiarity + 1;
    updateWritingTopicFamiliarity(id, Math.min(next, EXPRESSION_MAX_FAMILIARITY + 1), next > EXPRESSION_MAX_FAMILIARITY);
  }
}
