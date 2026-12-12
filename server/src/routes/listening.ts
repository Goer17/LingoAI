import { Router } from 'express';
import { z } from 'zod';
import { createChatListeningSentencePrompt } from '../prompts/chatListeningSentencePrompt.js';
import { streamChat } from '../services/ai/llm.js';
import { ensureAudioFile } from '../services/audioService.js';
import {
  addListeningSentence,
  appendListeningChat,
  clearListeningChat,
  createListeningGroup,
  deleteListeningGroup,
  getListeningEntryById,
  listListeningEntries,
  listListeningGroups,
  removeListeningSentence,
  setListeningAudioFile,
  updateListeningNote,
  updateListeningSentenceText,
} from '../services/listeningService.js';
import { found, handle, parseBody } from '../utils/http.js';
import { deltaSender, streamSse } from '../utils/sse.js';

const groupSchema = z.object({ name: z.string().trim().min(1).max(100) });
const sentenceSchema = z.object({ sentence: z.string().trim().min(1).max(2000), groupId: z.string().optional() });
const editSchema = z.object({ sentence: z.string().trim().min(1).max(2000) });
const noteSchema = z.object({ note: z.string() });
const chatSchema = z.object({ message: z.string().trim().min(1) });
const audioSchema = z.object({ force: z.boolean().optional() });

const SENTENCE_NOT_FOUND = 'Listening sentence not found.';

export const listeningRouter = Router();

listeningRouter.get('/groups', handle(() => listListeningGroups()));

listeningRouter.post('/groups', handle((req) => {
  const { name } = parseBody(groupSchema, req.body, 'Group name is required.');
  return createListeningGroup(name);
}));

listeningRouter.post('/groups/:id/delete', handle((req) => {
  found(deleteListeningGroup(req.params.id) || null, 'Group not found or cannot be deleted.');
  return { removed: true };
}));

listeningRouter.get('/', handle((req) => (
  listListeningEntries(typeof req.query.groupId === 'string' ? req.query.groupId : undefined)
)));

listeningRouter.post('/', handle((req) => {
  const { sentence, groupId } = parseBody(sentenceSchema, req.body, 'Sentence is required.');
  return addListeningSentence(sentence, groupId);
}));

listeningRouter.post('/:id/delete', handle((req) => {
  found(removeListeningSentence(req.params.id) || null, SENTENCE_NOT_FOUND);
  return { removed: true };
}));

listeningRouter.post('/:id/audio', handle(async (req) => {
  const { force } = parseBody(audioSchema, req.body);
  const entry = found(getListeningEntryById(req.params.id), SENTENCE_NOT_FOUND);
  const fileName = entry.audioFile ?? `listening-${entry.id}.mp3`;
  const audioUrl = await ensureAudioFile(fileName, entry.sentence, force);
  if (entry.audioFile !== fileName) {
    setListeningAudioFile(entry.id, fileName);
  }
  return { audioUrl, audioFile: fileName };
}));

listeningRouter.post('/:id/note', handle((req) => {
  const { note } = parseBody(noteSchema, req.body, 'Invalid note.');
  return found(updateListeningNote(req.params.id, note), SENTENCE_NOT_FOUND);
}));

listeningRouter.post('/:id/sentence', handle((req) => {
  const { sentence } = parseBody(editSchema, req.body, 'Sentence must be between 1 and 2000 characters.');
  return found(updateListeningSentenceText(req.params.id, sentence), SENTENCE_NOT_FOUND);
}));

listeningRouter.post('/:id/chat/stream', handle(async (req, res) => {
  const { message } = parseBody(chatSchema, req.body, 'Message is required.');
  const entry = found(appendListeningChat(req.params.id, 'user', message), SENTENCE_NOT_FOUND);

  await streamSse(res, async (send) => {
    const prompt = createChatListeningSentencePrompt(entry, entry.chatHistory, message);
    const reply = await streamChat(prompt, deltaSender(send));
    appendListeningChat(entry.id, 'assistant', reply);
  }, 'Chat failed.');
}));

listeningRouter.post('/:id/chat/clear', handle((req) => found(clearListeningChat(req.params.id), SENTENCE_NOT_FOUND)));
