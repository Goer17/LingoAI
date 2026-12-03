import { Router } from 'express';
import { z } from 'zod';
import { fail, ok } from '../utils/http.js';
import { ensurePracticeSession, pickPracticeTopic, runPracticeTask } from '../services/expressionPracticeService.js';
import { createLearningTask, getLearningTask } from '../services/taskService.js';
import { getWritingTopicById } from '../services/writingService.js';
import type { WritingTopicKind } from '../types/models.js';

const practiceSchema = z.object({
  topicId: z.string().min(1).optional(),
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

/**
 * Poll one practice task. `quizSessionId` is filled once generation finished;
 * the client then opens the normal quiz page.
 */
expressionRouter.get('/tasks/:taskId', (req, res) => {
  const task = getLearningTask(req.params.taskId);
  if (!task || task.type !== 'expression') {
    return fail(res, 404, 'Practice task not found.');
  }

  return ok(res, task);
});

/** Attach a quiz session to a practice task created by an older version. */
expressionRouter.post('/tasks/:taskId/resume', async (req, res) => {
  const task = await ensurePracticeSession(req.params.taskId);
  if (!task) {
    return fail(res, 404, 'Practice task not found.');
  }

  return ok(res, task);
});
