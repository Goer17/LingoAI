import { EXPRESSION_MAX_FAMILIARITY } from '../config/familiarity.js';
import { expressionRoundRepository } from '../db/repositories.js';
import { createExpressionQuestionsPrompt } from '../prompts/expressionQuestionsPrompt.js';
import type { ExpressionRound, QuizSession, WritingTopic, WritingTopicKind } from '../types/models.js';
import { AppError, errorMessage } from '../utils/http.js';
import { createId } from '../utils/id.js';
import { generateExpressionQuestions } from './ai/llm.js';
import { createQuizSession } from './quizService.js';
import { getSettings } from './settingsService.js';
import { attachRoundToTask, createLearningTask, markLearningTaskFailed, markLearningTaskReady, type TaskMeta } from './taskService.js';
import { getWritingTopicById, listWritingTopics, updateWritingTopicFamiliarity } from './writingService.js';

/**
 * Expression practice: translation rounds generated from the learner's
 * grammar/topic notes. A round is stored (so later rounds can avoid repeats)
 * and played through a regular `expression_task` quiz session.
 */

/** Earlier rounds on the same notes fed back to the model. */
const HISTORY_ROUNDS = 5;
/** Accuracy needed for +1 familiarity: 90% up to level 8, perfect above. */
const EASY_PASS_RATIO = 0.9;
const HARD_PASS_FROM = 8;

/** Lowest-familiarity active note of a kind with some content (ties: newest), or null. */
function pickPracticeTopic(kind: WritingTopicKind): WritingTopic | null {
  return listWritingTopics()
    .filter((topic) => topic.kind === kind && !topic.known && topic.note.trim())
    .sort((a, b) => a.familiarity - b.familiarity || b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** Daily-style pick: the weakest grammar note plus the weakest topic note. */
export function pickDailyPracticeTopics() {
  return (['grammar', 'topic'] as const)
    .map(pickPracticeTopic)
    .filter((topic): topic is WritingTopic => Boolean(topic));
}

function recentRounds(topicIds: string[]) {
  return expressionRoundRepository
    .list()
    .filter((round) => round.completedAt && round.topicIds.some((id) => topicIds.includes(id)))
    .slice(0, HISTORY_ROUNDS);
}

async function generateRound(topicIds: string[], source: ExpressionRound['source']): Promise<ExpressionRound> {
  const notes = topicIds
    .map((id) => getWritingTopicById(id))
    .filter((topic): topic is WritingTopic => Boolean(topic?.note.trim()));
  if (notes.length === 0) {
    throw new AppError('The selected note is empty. Write something first.');
  }

  const count = getSettings().expressionMaxQuestions;
  const generated = await generateExpressionQuestions(createExpressionQuestionsPrompt({
    notes: notes.map((note) => ({ title: note.title, kind: note.kind, note: note.note })),
    history: recentRounds(notes.map((note) => note.id)),
    count,
  }));

  const questions = generated.questions.slice(0, count).map((item) => ({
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
    source,
    createdAt: new Date().toISOString(),
    questions,
  };
  expressionRoundRepository.save(round);
  return round;
}

async function runPracticeTask(taskId: string, topicIds: string[], source: ExpressionRound['source']) {
  try {
    const round = await generateRound(topicIds, source);
    attachRoundToTask(taskId, round.id);
    const session = createQuizSession(
      round.questions.map((question) => ({
        id: question.id,
        type: 'translation' as const,
        word: question.reference,
        sentence: question.chinese,
        answer: question.reference,
      })),
      'expression_task',
      { expressionTopicIds: round.topicIds, expressionRoundId: round.id },
    );
    markLearningTaskReady(taskId, { quizSessionId: session.id, questionCount: session.questions.length });
  } catch (error) {
    markLearningTaskFailed(taskId, errorMessage(error, 'Question generation failed.'));
  }
}

/**
 * Start a practice task: one note when `topicId` is given, otherwise the
 * daily pick (weakest grammar + weakest topic note).
 */
export function startExpressionTask(options: { topicId?: string; meta?: TaskMeta } = {}) {
  let topicIds: string[];
  if (options.topicId) {
    const topic = getWritingTopicById(options.topicId);
    if (!topic) {
      throw new AppError('Note not found.', 404);
    }
    if (!topic.note.trim()) {
      throw new AppError('This note is empty. Write something first.');
    }
    topicIds = [topic.id];
  } else {
    topicIds = pickDailyPracticeTopics().map((topic) => topic.id);
    if (topicIds.length === 0) {
      throw new AppError('Every note is already marked familiar.');
    }
  }

  const task = createLearningTask('expression', options.meta);
  void runPracticeTask(task.id, topicIds, options.topicId ? 'manual' : 'daily');
  return task;
}

/** Store the verdicts on the round so later rounds can re-drill mistakes. */
function recordRoundResults(session: QuizSession) {
  const round = session.expressionRoundId ? expressionRoundRepository.getById(session.expressionRoundId) : null;
  if (!round) {
    return;
  }

  const verdicts = new Map(session.answers.map((answer) => [answer.questionId, answer.isCorrect]));
  expressionRoundRepository.save({
    ...round,
    completedAt: new Date().toISOString(),
    questions: round.questions.map((question) => ({ ...question, isCorrect: verdicts.get(question.id) })),
  });
}

/**
 * Finished session: record the round's results and give +1 familiarity to
 * each drilled note that passed.
 */
export function completeExpressionSession(session: QuizSession) {
  recordRoundResults(session);
  const total = session.answers.length;
  const accuracy = total > 0 ? session.answers.filter((answer) => answer.isCorrect).length / total : 0;

  for (const id of session.expressionTopicIds ?? []) {
    const topic = getWritingTopicById(id);
    if (!topic) {
      continue;
    }

    const required = topic.familiarity > HARD_PASS_FROM ? 1 : EASY_PASS_RATIO;
    if (accuracy + 1e-9 < required) {
      continue;
    }

    const next = topic.familiarity + 1;
    updateWritingTopicFamiliarity(id, Math.min(next, EXPRESSION_MAX_FAMILIARITY + 1), next > EXPRESSION_MAX_FAMILIARITY);
  }
}
