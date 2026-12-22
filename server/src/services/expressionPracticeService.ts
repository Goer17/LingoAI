import { EXPRESSION_MAX_FAMILIARITY } from '../config/familiarity.js';
import { expressionRoundRepository } from '../db/repositories.js';
import { createExpressionQuestionsPrompt } from '../prompts/expressionQuestionsPrompt.js';
import type { ExpressionRound, QuizQuestion, QuizSession, WritingTopic, WritingTopicKind } from '../types/models.js';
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
  const slots = notes
    .map((note, index) => ({
      note,
      count: Math.floor(count / notes.length) + (index < count % notes.length ? 1 : 0),
    }))
    .filter((slot) => slot.count > 0);

  const batches = await Promise.all(slots.map(async ({ note, count: noteCount }) => {
    const generated = await generateExpressionQuestions(createExpressionQuestionsPrompt({
      notes: [{ title: note.title, kind: note.kind, note: note.note }],
      history: recentRounds([note.id]),
      count: noteCount,
    }));
    return generated.questions.slice(0, noteCount).map((item) => ({
      id: createId('expr-q'),
      topicId: note.id,
      chinese: item.chinese.trim(),
      reference: item.reference.trim(),
    }));
  }));

  const questions = batches.flat();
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
        ...(question.topicId ? { topicId: question.topicId } : {}),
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
  let topics: WritingTopic[];
  if (options.topicId) {
    const topic = getWritingTopicById(options.topicId);
    if (!topic) {
      throw new AppError('Note not found.', 404);
    }
    if (!topic.note.trim()) {
      throw new AppError('This note is empty. Write something first.');
    }
    topics = [topic];
  } else {
    topics = pickDailyPracticeTopics();
    if (topics.length === 0) {
      throw new AppError('Every note is already marked familiar.');
    }
  }

  const task = createLearningTask('expression', {
    ...options.meta,
    tags: topics.map((topic) => topic.title),
  });
  void runPracticeTask(task.id, topics.map((topic) => topic.id), options.topicId ? 'manual' : 'daily');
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
 * Move Expression note familiarity on each answered question:
 * +1 when correct, -1 when wrong, clamped to [0, EXPRESSION_MAX_FAMILIARITY].
 * Reaching EXPRESSION_MAX_FAMILIARITY marks the note known.
 */
export function applyExpressionAnswer(session: QuizSession, question: QuizQuestion, isCorrect: boolean) {
  const topicIds = question.topicId ? [question.topicId] : (session.expressionTopicIds ?? []);
  const delta = isCorrect ? 1 : -1;
  for (const id of topicIds) {
    const topic = getWritingTopicById(id);
    if (!topic) {
      continue;
    }

    const next = Math.max(0, Math.min(EXPRESSION_MAX_FAMILIARITY, topic.familiarity + delta));
    updateWritingTopicFamiliarity(id, next, next >= EXPRESSION_MAX_FAMILIARITY);
  }
}

/** Finished session: record the round's verdicts so later rounds can re-drill mistakes. */
export function completeExpressionSession(session: QuizSession) {
  recordRoundResults(session);
}
