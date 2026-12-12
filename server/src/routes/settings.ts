import { Router } from 'express';
import { z } from 'zod';
import { testModelEntry } from '../services/ai/modelTest.js';
import { findModelEntry, getRedactedSettings, getSettings, saveSettings } from '../services/settingsService.js';
import { AppError, found, handle, parseBody } from '../utils/http.js';

const extraBodySchema = z
  .string()
  .default('')
  .refine((value) => {
    if (!value.trim()) {
      return true;
    }
    try {
      const parsed = JSON.parse(value) as unknown;
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
    } catch {
      return false;
    }
  }, { message: 'Extra body must be a JSON object or empty.' });

const categorySchema = z.object({
  entries: z.array(z.object({
    id: z.string().min(1),
    baseUrl: z.string().url().or(z.literal('')),
    apiKey: z.string(),
    model: z.string(),
    extraBody: extraBodySchema,
  })),
  activeIds: z.array(z.string().min(1)).default([]),
});

const count = z.number().int().min(1).max(50);

const settingsSchema = z.object({
  models: z.object({ language: categorySchema, audio: categorySchema, image: categorySchema }),
  autoImageGeneration: z.boolean().optional(),
  quizMaxQuestions: z.object({ vocabulary: count, listening: count }).optional(),
  autoDailyQuiz: z.boolean().optional(),
  quizFeedbackSound: z.boolean().optional(),
  expressionMaxQuestions: count.optional(),
});

const testSchema = z.object({
  category: z.enum(['language', 'audio', 'image']),
  entryId: z.string().min(1),
});

export const settingsRouter = Router();

settingsRouter.get('/', handle(() => getRedactedSettings()));

settingsRouter.post('/', handle((req) => {
  const input = parseBody(settingsSchema, req.body);
  // Omitted options keep their stored value.
  const { updatedAt: _ignored, ...current } = getSettings();
  return saveSettings({
    ...current,
    ...Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
  });
}));

/** Smoke-test one saved model entry. Failures come back as `{ ok: false }`. */
settingsRouter.post('/test', handle((req) => {
  const { category, entryId } = parseBody(testSchema, req.body);
  const entry = found(findModelEntry(category, entryId), 'Model entry not found. Save your settings first.');
  if (!entry.baseUrl || !entry.apiKey || !entry.model) {
    throw new AppError('Entry is missing Base URL, API Key, or Model.');
  }
  return testModelEntry(category, entry);
}));
