import { Router } from 'express';
import { z } from 'zod';
import { startExpressionTask } from '../services/expressionPracticeService.js';
import { getListeningGroupById } from '../services/listeningService.js';
import { createMistakeReviewSession, listMistakes } from '../services/mistakeService.js';
import { retryLearningTask, startListeningTask, startVocabularyTask } from '../services/quizGenerationService.js';
import { getLearningTask, listLearningTasks, removeLearningTask } from '../services/taskService.js';
import { AppError, found, handle, parseBody } from '../utils/http.js';

const listeningSchema = z.object({ groupId: z.string().min(1).optional() });
const expressionSchema = z.object({ topicId: z.string().min(1).optional() });

/**
 * Learning tasks: quizzes generated in the background. The client polls
 * `GET /` while a task is pending and opens `/quiz/<quizSessionId>` once it
 * is ready.
 */
export const tasksRouter = Router();

tasksRouter.get('/', handle(() => ({ tasks: listLearningTasks(), mistakes: listMistakes() })));

tasksRouter.post('/vocabulary', handle(() => startVocabularyTask()));

tasksRouter.post('/listening', handle((req) => {
  const { groupId } = parseBody(listeningSchema, req.body);
  const group = groupId ? found(getListeningGroupById(groupId), 'Listening topic not found.') : null;
  return startListeningTask({ group });
}));

/** Expression practice: one note (`topicId`) or the daily weakest-notes pick. */
tasksRouter.post('/expression', handle((req) => {
  const { topicId } = parseBody(expressionSchema, req.body, 'Invalid practice request.');
  return startExpressionTask({ topicId });
}));

tasksRouter.post('/mistakes/review', handle(async () => {
  const session = await createMistakeReviewSession();
  if (!session) {
    throw new AppError('No quiz mistakes to review.');
  }
  return { sessionId: session.id };
}));

tasksRouter.post('/:id/retry', handle((req) => retryLearningTask(req.params.id)));

tasksRouter.post('/:id/delete', handle((req) => {
  found(getLearningTask(req.params.id), 'Task not found.');
  removeLearningTask(req.params.id);
  return { removed: true };
}));
