import { Router } from 'express';
import { z } from 'zod';
import { fail, ok } from '../utils/http.js';
import {
  askExpressionTutor,
  createMistakeReviewRound,
  finishRound,
  getRound,
  judgeRoundAnswer,
  pickPracticeTopic,
  runPracticeTask,
} from '../services/expressionPracticeService.js';
import {
  attachRoundToTask,
  createLearningTask,
  getLearningTask,
  markLearningTaskReady,
} from '../services/taskService.js';
import { getWritingTopicById } from '../services/writingService.js';
import type { WritingTopicKind } from '../types/models.js';

const practiceSchema = z.object({
  topicId: z.string().min(1).optional(),
});

const chatSchema = z.object({
  questionId: z.string().min(1),
  message: z.string().trim().min(1).max(2000),
  history: z
    .array(z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string(),
    }))
    .max(40)
    .optional()
    .default([]),
});

const answerSchema = z.object({
  questionId: z.string().min(1),
  answer: z.string().trim().min(1).max(2000),
});

export const expressionRouter = Router();

expressionRouter.post('/practice', (req, res) => {
  const parsed = practiceSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return fail(res, 400, 'Invalid practice request.');
  }

  let topicIds: string[] = [];
  if (parsed.data.topicId) {
    const topic = getWritingTopicById(parsed.data.topicId);
    if (!topic) {
      return fail(res, 404, 'Note not found.');
    }
    if (!topic.note.trim()) {
      return fail(res, 400, 'This note is empty. Write something first.');
    }
    topicIds = [topic.id];
  } else {
    // Daily style pick: lowest familiarity grammar and topic, if any.
    const kinds: WritingTopicKind[] = ['grammar', 'topic'];
    topicIds = kinds
      .map((kind) => pickPracticeTopic(kind))
      .filter((topic): topic is NonNullable<typeof topic> => Boolean(topic))
      .map((topic) => topic.id);
    if (topicIds.length === 0) {
      return fail(res, 400, 'Every note is already marked familiar.');
    }
  }

  const task = createLearningTask('expression');
  void runPracticeTask(task.id, topicIds, parsed.data.topicId ? 'manual' : 'daily');
  return ok(res, task);
});

/** Task plus its generated round, for the practice page. */
/** Review the translation mistakes already in the notebook (no model call). */
expressionRouter.post('/mistakes/review', (_req, res) => {
  const round = createMistakeReviewRound();
  if (!round) {
    return fail(res, 400, 'No translation mistakes to review.');
  }

  const task = createLearningTask('expression');
  attachRoundToTask(task.id, round.id, round.questions.length);
  const ready = markLearningTaskReady(task.id, { questionCount: round.questions.length, quizSessionId: null });
  return ok(res, ready ?? task);
});

expressionRouter.get('/tasks/:taskId', (req, res) => {
  const task = getLearningTask(req.params.taskId);
  if (!task || task.type !== 'expression') {
    return fail(res, 404, 'Practice task not found.');
  }

  const round = task.roundId ? getRound(task.roundId) : null;
  return ok(res, { task, round });
});

expressionRouter.get('/rounds/:id', (req, res) => {
  const round = getRound(req.params.id);
  if (!round) {
    return fail(res, 404, 'Round not found.');
  }

  return ok(res, round);
});

expressionRouter.post('/rounds/:id/answer', async (req, res) => {
  const parsed = answerSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Write a translation first.');
  }

  try {
    const result = await judgeRoundAnswer(req.params.id, parsed.data.questionId, parsed.data.answer);
    if (!result) {
      return fail(res, 404, 'Question not found.');
    }

    return ok(res, result);
  } catch (error) {
    return fail(res, 400, error instanceof Error ? error.message : 'Unable to judge the answer.');
  }
});

expressionRouter.post('/rounds/:id/finish', (req, res) => {
  const round = finishRound(req.params.id);
  if (!round) {
    return fail(res, 404, 'Round not found.');
  }

  return ok(res, round);
});
/** Tutor follow-up about one translation item, after it was judged. */
expressionRouter.post('/rounds/:id/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Message is required.');
  }

  try {
    const reply = await askExpressionTutor(
      req.params.id,
      parsed.data.questionId,
      parsed.data.message,
      parsed.data.history,
    );
    if (reply === null) {
      return fail(res, 404, 'Question not found.');
    }

    return ok(res, { reply });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Tutor chat failed.');
  }
});
