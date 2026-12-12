import { Router } from 'express';
import { z } from 'zod';
import {
  createTutorSession,
  deleteTutorSession,
  getTutorSessionDetail,
  listTutorSessions,
  streamTutorReply,
} from '../services/tutorService.js';
import { found, handle, parseBody } from '../utils/http.js';
import { streamSse } from '../utils/sse.js';

const createSessionSchema = z.object({ title: z.string().trim().max(120).optional() });
const chatSchema = z.object({ message: z.string().trim().min(1) });

const SESSION_NOT_FOUND = 'Tutor session not found.';

export const tutorRouter = Router();

tutorRouter.get('/sessions', handle(() => listTutorSessions()));

tutorRouter.post('/sessions', handle((req) => {
  const { title } = parseBody(createSessionSchema, req.body, 'Invalid session title.');
  return createTutorSession(title);
}));

tutorRouter.get('/sessions/:id', handle((req) => found(getTutorSessionDetail(req.params.id), SESSION_NOT_FOUND)));

tutorRouter.post('/sessions/:id/delete', handle((req) => {
  found(deleteTutorSession(req.params.id) || null, SESSION_NOT_FOUND);
  return { removed: true };
}));

/** Agent turn: `delta`, `thinking` and `tool` frames, then `done` with the stored reply. */
tutorRouter.post('/sessions/:id/chat/stream', handle(async (req, res) => {
  const { message } = parseBody(chatSchema, req.body, 'Message is required.');
  found(getTutorSessionDetail(req.params.id), SESSION_NOT_FOUND);
  await streamSse(res, (send) => streamTutorReply(req.params.id, message, send), 'Tutor chat failed.');
}));
