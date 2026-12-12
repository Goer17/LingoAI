import { Router } from 'express';
import { z } from 'zod';
import { getSpeechUrl } from '../services/audioService.js';
import { findSentenceImageUrl, getOrCreateSentenceImage } from '../services/imageService.js';
import { handle, parseBody } from '../utils/http.js';

const speechSchema = z.object({ text: z.string().trim().min(1), force: z.boolean().optional() });
const imageSchema = z.object({ sentence: z.string().trim().min(1), word: z.string().optional(), force: z.boolean().optional() });

/** Generated speech and sentence illustrations (files are served from /api/media). */
export const mediaRouter = Router();

/** TTS for arbitrary text, cached on disk by content. */
mediaRouter.post('/speech', handle(async (req) => {
  const { text, force } = parseBody(speechSchema, req.body, 'Text is required.');
  return { audioUrl: await getSpeechUrl(text, force) };
}));

/** Cached illustration for a sentence, without generating one. */
mediaRouter.post('/images/lookup', handle((req) => {
  const { sentence } = parseBody(imageSchema, req.body, 'Sentence is required.');
  return { imageUrl: findSentenceImageUrl(sentence) };
}));

mediaRouter.post('/images', handle((req) => {
  const { sentence, word, force } = parseBody(imageSchema, req.body, 'Sentence is required.');
  return getOrCreateSentenceImage(sentence, { word, force });
}));
