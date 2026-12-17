import express, { Router } from 'express';
import { z } from 'zod';
import { saveNoteImage } from '../services/imageService.js';
import {
  addWritingTopic,
  listWritingTopics,
  removeWritingTopic,
  updateWritingTopicNote,
  updateWritingTopicTitle,
} from '../services/writingService.js';
import { AppError, found, handle, parseBody } from '../utils/http.js';

const topicSchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(['grammar', 'topic']).optional(),
});
const titleSchema = z.object({ title: z.string().trim().min(1).max(200) });
// Markdown can be long; 200k characters is far beyond anything hand-written.
const noteSchema = z.object({ note: z.string().max(200000) });

const TITLE_NOT_FOUND = 'Title not found.';

/** Grammar / topic notes (the Expression page). */
export const writingRouter = Router();

writingRouter.get('/topics', handle(() => listWritingTopics()));

writingRouter.post('/topics', handle((req) => {
  const { title, kind } = parseBody(topicSchema, req.body, 'Title is required.');
  return addWritingTopic(title, kind);
}));

writingRouter.post('/topics/:id/title', handle((req) => {
  const { title } = parseBody(titleSchema, req.body, 'Title is required.');
  return found(updateWritingTopicTitle(req.params.id, title), TITLE_NOT_FOUND);
}));

writingRouter.post('/topics/:id/note', handle((req) => {
  const { note } = parseBody(noteSchema, req.body, 'Invalid note.');
  return found(updateWritingTopicNote(req.params.id, note), TITLE_NOT_FOUND);
}));

writingRouter.post('/topics/:id/delete', handle((req) => {
  found(removeWritingTopic(req.params.id) || null, TITLE_NOT_FOUND);
  return { removed: true };
}));

writingRouter.post(
  '/images',
  express.raw({ type: ['image/*', 'application/octet-stream'], limit: '10mb' }),
  handle((req) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new AppError('Please upload a PNG, JPEG, WebP, or GIF image (max 10 MB).');
    }
    return saveNoteImage(req.body);
  }),
);
