import { Router } from 'express';
import { z } from 'zod';
import { createChatWordPrompt } from '../prompts/chatWordPrompt.js';
import { createSearchWordPrompt } from '../prompts/searchWordPrompt.js';
import { searchWord, streamChat } from '../services/ai/llm.js';
import { deleteAudioFile, ensureAudioFile, getMediaUrl, hasAudioFile } from '../services/audioService.js';
import { enqueueAutoImageGeneration } from '../services/autoImageService.js';
import { getCommonAudioUrl, resolvePronunciation, suggestWords } from '../services/dictionaryService.js';
import {
  addWord,
  appendWordChat,
  clearWordChat,
  getWordById,
  listVocabulary,
  removeWord,
  setWordAudioFile,
  updateWordNote,
} from '../services/vocabularyService.js';
import { found, handle, parseBody } from '../utils/http.js';
import { deltaSender, streamSse } from '../utils/sse.js';

const meaningSchema = z.object({
  partOfSpeech: z.string().min(1),
  englishMeaning: z.string().min(1),
  chineseMeaning: z.string().min(1),
  example: z.string().min(1),
  exampleTranslation: z.string().min(1),
});

const saveSchema = z.object({
  result: z.object({
    text: z.string().min(1),
    type: z.enum(['word', 'phrase']),
    found: z.literal(true),
    pronunciation: z.string().min(1),
    meanings: z.array(meaningSchema).min(1),
    derivatives: z.array(z.string()),
    ttsText: z.string().min(1),
  }),
});

const searchSchema = z.object({ query: z.string().trim().min(1) });
const noteSchema = z.object({ note: z.string() });
const chatSchema = z.object({ message: z.string().trim().min(1) });
const audioSchema = z.object({ force: z.boolean().optional() });

const WORD_NOT_FOUND = 'Word not found.';

export const vocabularyRouter = Router();

vocabularyRouter.get('/', handle(() => listVocabulary()));

vocabularyRouter.post('/', handle((req) => {
  const { result } = parseBody(saveSchema, req.body, 'Invalid vocabulary payload.');
  const saved = addWord(result);
  // With Auto Generation on, example images are queued in the background and
  // reported back so the client can show them as "Generating...".
  return { ...saved, pendingImages: saved.created ? enqueueAutoImageGeneration(saved.entry) : [] };
}));

vocabularyRouter.get('/suggest', handle((req) => {
  const query = typeof req.query.query === 'string' ? req.query.query : '';
  const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 20);
  return { query, suggestions: suggestWords(query, limit) };
}));

/** Bundled recording for a word, or null (the client then uses TTS). */
vocabularyRouter.get('/common-audio', handle((req) => ({
  audioUrl: getCommonAudioUrl(typeof req.query.word === 'string' ? req.query.word : ''),
})));

vocabularyRouter.post('/search', handle(async (req) => {
  const { query } = parseBody(searchSchema, req.body, 'Query is required.');
  const result = await searchWord(createSearchWordPrompt(query));
  // Prefer the bundled IPA over the model's transcription.
  return { ...result, pronunciation: resolvePronunciation(result.text) ?? result.pronunciation };
}));

vocabularyRouter.get('/:id', handle((req) => found(getWordById(req.params.id), WORD_NOT_FOUND)));

vocabularyRouter.post('/:id/note', handle((req) => {
  const { note } = parseBody(noteSchema, req.body, 'Invalid note.');
  return found(updateWordNote(req.params.id, note), WORD_NOT_FOUND);
}));

vocabularyRouter.post('/:id/delete', handle((req) => {
  found(removeWord(req.params.id) || null, WORD_NOT_FOUND);
  return { removed: true };
}));

/**
 * Pronunciation, never TTS-first: the stored clip, else the bundled common
 * recording, else TTS (saved for next time). `force` drops the stored clip.
 */
vocabularyRouter.post('/:id/audio', handle(async (req) => {
  const { force } = parseBody(audioSchema, req.body);
  const entry = found(getWordById(req.params.id), WORD_NOT_FOUND);

  if (entry.audioFile && !force && hasAudioFile(entry.audioFile)) {
    return { audioUrl: getMediaUrl(entry.audioFile), audioFile: entry.audioFile };
  }
  if (force) {
    deleteAudioFile(entry.audioFile);
  }

  const common = getCommonAudioUrl(entry.ttsText);
  if (common) {
    return { audioUrl: common, audioFile: null };
  }

  const fileName = entry.audioFile ?? `word-${entry.id}.mp3`;
  const audioUrl = await ensureAudioFile(fileName, entry.ttsText);
  setWordAudioFile(entry.id, fileName);
  return { audioUrl, audioFile: fileName };
}));

vocabularyRouter.post('/:id/chat/stream', handle(async (req, res) => {
  const { message } = parseBody(chatSchema, req.body, 'Message is required.');
  const entry = found(appendWordChat(req.params.id, 'user', message), WORD_NOT_FOUND);

  await streamSse(res, async (send) => {
    const reply = await streamChat(createChatWordPrompt(entry, entry.chatHistory, message), deltaSender(send));
    appendWordChat(entry.id, 'assistant', reply);
  }, 'Chat failed.');
}));

vocabularyRouter.post('/:id/chat/clear', handle((req) => found(clearWordChat(req.params.id), WORD_NOT_FOUND)));
