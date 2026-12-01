import { expressionRoundRepository } from '../db/expressionRounds.js';
import { createExpressionQuestionsPrompt } from '../prompts/expressionQuestionsPrompt.js';
import { createTranslationJudgePrompt } from '../prompts/expressionJudgePrompt.js';
import { askWordChat, generateExpressionQuestions, judgeTranslation } from './openaiService.js';
import { getSettings } from './settingsService.js';
import {
  getWritingTopicById,
  listWritingTopics,
  updateWritingTopicFamiliarity,
} from './writingService.js';
import type { ExpressionQuestion, ExpressionRound, WritingTopic, WritingTopicKind } from '../types/models.js';
import {
  attachRoundToTask,
  clearTranslationMistake,
  listTranslationMistakes,
  markLearningTaskFailed,
  markLearningTaskReady,
  recordTranslationMistake,
  removeLearningTaskByRoundId,
} from './taskService.js';
import { createExpressionChatPrompt } from '../prompts/expressionChatPrompt.js';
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

export function getRound(id: string) {
  return expressionRoundRepository.getById(id);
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
 * Review round built straight from the translation mistakes already in the
 * notebook: same Chinese prompt, same reference, no model call.
 */
export function createMistakeReviewRound(limit = 20): ExpressionRound | null {
  const mistakes = listTranslationMistakes().slice(-limit);
  if (mistakes.length === 0) {
    return null;
  }

  const round: ExpressionRound = {
    id: createId('expr-round'),
    topicIds: [],
    topicTitles: ['Mistakes'],
    topicKinds: [],
    source: 'mistake_review',
    createdAt: new Date().toISOString(),
    questions: mistakes.map((item) => ({
      id: createId('expr-q'),
      chinese: item.sentence,
      reference: item.answer,
    })),
  };

  expressionRoundRepository.save(round);
  return round;
}

export async function judgeRoundAnswer(roundId: string, questionId: string, answer: string) {
  const round = expressionRoundRepository.getById(roundId);
  if (!round) {
    return null;
  }

  const question = round.questions.find((item) => item.id === questionId);
  if (!question) {
    return null;
  }

  const trimmed = answer.trim();
  if (!trimmed) {
    throw new Error('Write a translation first.');
  }

  const verdict = await judgeTranslation(createTranslationJudgePrompt({
    chinese: question.chinese,
    reference: question.reference,
    answer: trimmed,
    noteTitle: round.topicTitles[0] ?? 'Notes',
  }));

  question.answer = trimmed;
  question.isCorrect = verdict.isCorrect;
  question.reason = verdict.reason;
  question.corrected = verdict.corrected;
  expressionRoundRepository.save(round);

  if (!verdict.isCorrect) {
    recordTranslationMistake({
      chinese: question.chinese,
      reference: question.reference,
      learnerAnswer: trimmed,
      corrected: verdict.corrected,
      reason: verdict.reason,
    });
  } else if (round.source === 'mistake_review') {
    clearTranslationMistake(question.chinese, question.reference);
  }

  return { round, question };
}

/**
 * Close the round and bump familiarity.
 *
 * 90% correct earns a point at low familiarity; once a note is above 8 the bar
 * is a perfect round. Passing 16 marks the note as known, so it stops being
 * picked for practice.
 */
export function finishRound(roundId: string) {
  const round = expressionRoundRepository.getById(roundId);
  if (!round) {
    return null;
  }

  if (round.completedAt) {
    return round;
  }

  const total = round.questions.length;
  const correct = round.questions.filter((question) => question.isCorrect === true).length;
  const accuracy = total > 0 ? correct / total : 0;

  round.completedAt = new Date().toISOString();
  round.accuracy = accuracy;

  const before = round.topicIds
    .map((id) => getWritingTopicById(id))
    .map((topic) => (topic ? normalizeTopic(topic) : null))
    .filter((topic): topic is WritingTopic => Boolean(topic));

  round.familiarityBefore = before.length
    ? Math.min(...before.map((topic) => topic.familiarity))
    : undefined;

  let anyKnown = false;
  for (const topic of before) {
    const required = topic.familiarity > HARD_PASS_FROM ? 1 : EASY_PASS_RATIO;
    const passed = accuracy + 1e-9 >= required;
    const nextFamiliarity = passed ? topic.familiarity + 1 : topic.familiarity;
    const nextKnown = nextFamiliarity > EXPRESSION_MAX_FAMILIARITY;
    updateWritingTopicFamiliarity(topic.id, Math.min(nextFamiliarity, EXPRESSION_MAX_FAMILIARITY + 1), nextKnown);
    anyKnown = anyKnown || nextKnown;
  }

  const after = round.topicIds
    .map((id) => getWritingTopicById(id))
    .map((topic) => (topic ? normalizeTopic(topic) : null))
    .filter((topic): topic is WritingTopic => Boolean(topic));

  round.familiarityAfter = after.length ? Math.min(...after.map((topic) => topic.familiarity)) : undefined;
  round.knownAfter = anyKnown;

  expressionRoundRepository.save(round);
  removeLearningTaskByRoundId(round.id);
  return round;
}

/** Tutor follow-up about one item, kept in page state by the client. */
export async function askExpressionTutor(
  roundId: string,
  questionId: string,
  message: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
) {
  const round = expressionRoundRepository.getById(roundId);
  if (!round) {
    return null;
  }

  const question = round.questions.find((item) => item.id === questionId);
  if (!question) {
    return null;
  }

  const prompt = createExpressionChatPrompt({
    chinese: question.chinese,
    reference: question.reference,
    learnerAnswer: question.answer,
    corrected: question.corrected,
    reason: question.reason,
    noteTitle: round.topicTitles[0] ?? 'Notes',
    history,
    message,
  });

  return askWordChat(prompt, 'You are a concise, encouraging English tutor. Use short paragraphs and at most one bullet list.');
}

/**
 * Background job behind POST /api/expression/practice and the daily scheduler:
 * generate the round, attach it to the task and flip the task to ready.
 */
export async function runPracticeTask(taskId: string, topicIds: string[], source: 'manual' | 'daily') {
  try {
    const round = await generateRound({ topicIds, source });
    attachRoundToTask(taskId, round.id, round.questions.length);
    markLearningTaskReady(taskId, { questionCount: round.questions.length, quizSessionId: null });
  } catch (error) {
    markLearningTaskFailed(taskId, error instanceof Error ? error.message : 'Question generation failed.');
  }
}
