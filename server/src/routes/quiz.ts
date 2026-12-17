import { Router } from 'express';
import { z } from 'zod';
import { appealAnswer, answerQuestion, regenerateQuestionImage, streamQuestionChat } from '../services/quizGradingService.js';
import { getQuizSession } from '../services/quizService.js';
import { found, handle, parseBody } from '../utils/http.js';
import { deltaSender, streamSse } from '../utils/sse.js';

const answerSchema = z.object({
  questionId: z.string().min(1),
  response: z.string(),
  blankAnswers: z.array(z.string()).optional(),
});
const appealSchema = z.object({ questionId: z.string().min(1) });
const chatSchema = z.object({
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string() })).default([]),
  message: z.string().trim().min(1),
});

export const quizRouter = Router();

quizRouter.get('/:id', handle((req) => found(getQuizSession(req.params.id), 'Quiz session not found.')));

/** Grade one answer. A finished session also returns the refreshed notebooks. */
quizRouter.post('/:id/answer', handle((req) => {
  const { questionId, response, blankAnswers } = parseBody(answerSchema, req.body, 'Invalid answer payload.');
  return answerQuestion(req.params.id, questionId, response, blankAnswers);
}));

/** Ask the model to re-judge a submitted answer. */
quizRouter.post('/:id/appeal', handle((req) => {
  const { questionId } = parseBody(appealSchema, req.body, 'Invalid appeal payload.');
  return appealAnswer(req.params.id, questionId);
}));

quizRouter.post('/:id/questions/:questionId/regenerate-image', handle((req) => (
  regenerateQuestionImage(req.params.id, req.params.questionId)
)));

/** Tutor chat about an answered question. */
quizRouter.post('/:id/questions/:questionId/chat/stream', handle(async (req, res) => {
  const { history, message } = parseBody(chatSchema, req.body, 'Invalid chat payload.');
  const { id, questionId } = req.params;
  await streamSse(res, async (send) => {
    await streamQuestionChat(id, questionId, history, message, deltaSender(send));
  }, 'Chat failed.');
}));
