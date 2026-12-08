import { Router } from 'express';
import { z } from 'zod';
import { createChatWordPrompt } from '../prompts/chatWordPrompt.js';
import { createTranslationJudgePrompt } from '../prompts/expressionJudgePrompt.js';
import { createChatListeningSentencePrompt } from '../prompts/chatListeningSentencePrompt.js';
import { createGenerateQuizPrompt } from '../prompts/generateQuizPrompt.js';
import { createExampleFillBlankPrompt } from '../prompts/exampleFillBlankPrompt.js';
import { createQuizQuestionChatPrompt } from '../prompts/quizQuestionChatPrompt.js';
import { createQuizAppealPrompt } from '../prompts/quizAppealPrompt.js';
import { createSearchWordPrompt } from '../prompts/searchWordPrompt.js';
import { suggestWords } from '../services/suggestionService.js';
import { audioFileExists, createAudioDataUrl, createOrUpdateAudioFile, createQuizAudioUrl, deleteAudioFile, getMediaUrl } from '../services/audioService.js';
import { getCommonAudioUrl, hasCommonAudio } from '../services/commonAudioService.js';
import { askWordChat, generateExampleFillBlank, generateQuiz, generateQuizStreamed, judgeQuizAppeal, judgeTranslation, searchWord, streamWordChat } from '../services/openaiService.js';
import { ensureFillBlankMaskedSentence, ensureListeningMaskedSentence } from '../services/fillBlankService.js';
import { addListeningSentence, appendListeningChatHistory, applyListeningQuizResults, clearListeningChatHistory, createListeningGroup, createListeningQuizDraft, deleteListeningGroup, getListeningEntryById, getListeningGroupById, listListeningEntries, listListeningGroups, pickListeningEntries, pickListeningEntriesByGroup, removeListeningSentence, rewardListeningFamiliarity, setListeningAudioFile, updateListeningNote, updateListeningSentenceText } from '../services/listeningService.js';
import { addWord, applyQuizResults, appendChatHistory, clearChatHistory, getWordById, listVocabulary, removeWord, rewardVocabularyFamiliarity, setWordAudioFile, updateWordNote } from '../services/vocabularyService.js';
import { checkSentenceImage, formatMeaningText, getImageDataUrl, getOrCreateSentenceImage } from '../services/imageService.js';
import { resolvePronunciation } from '../services/commonPronunciationService.js';
import { enqueueAutoImageGeneration } from '../services/autoImageService.js';
import { getSettings } from '../services/settingsService.js';
import { getTaskProgress, setTaskProgress } from '../services/taskProgressService.js';
import { completeExpressionSession } from '../services/expressionPracticeService.js';
import type { TaskProgress } from '../services/taskProgressService.js';
import { addQuizAnswerVariant, createQuizSession, getQuizSession, pickQuizEntries, rememberAcceptedQuizAnswer, setQuizAnswerCorrectness, setQuizQuestionImage, submitQuizAnswer, updateQuizSession } from '../services/quizService.js';
import {
  createLearningTask,
  createMistakeReviewSession,
  clearFailedLearningTask,
  getLearningTask,
  listLearningTasks,
  listMistakeEntries,
  markLearningTaskFailed,
  markLearningTaskPending,
  markLearningTaskReady,
  removeLearningTaskByQuizSessionId,
  removeMistakeForQuestion,
  reconcileMistakesForCompletedSession,
  upsertMistakesFromSession,
} from '../services/taskService.js';
import { createId } from '../utils/id.js';
import { fail, ok } from '../utils/http.js';
import type { Meaning, QuizBlank, QuizDraftQuestion, QuizQuestion, QuizSession, VocabularyEntry } from '../types/models.js';

const searchSchema = z.object({
  query: z.string().min(1),
});

const saveSchema = z.object({
  result: z.object({
    text: z.string().min(1),
    type: z.enum(['word', 'phrase']),
    found: z.literal(true),
    pronunciation: z.string().min(1),
    meanings: z.array(z.object({
      partOfSpeech: z.string().min(1),
      englishMeaning: z.string().min(1),
      chineseMeaning: z.string().min(1),
      example: z.string().min(1),
      exampleTranslation: z.string().min(1),
    })).min(1),
    derivatives: z.array(z.string()),
    ttsText: z.string().min(1),
    notFoundMessage: z.string().optional(),
  }),
});

const noteSchema = z.object({
  note: z.string(),
});

const updateListeningSentenceSchema = z.object({
  sentence: z.string().trim().min(1).max(2000),
});

const chatSchema = z.object({
  message: z.string().min(1),
});

const audioSchema = z.object({
  input: z.string().min(1),
});

const sentenceImageSchema = z.object({
  sentence: z.string().min(1),
  word: z.string().optional(),
  force: z.boolean().optional(),
});

const answerSchema = z.object({
  questionId: z.string().min(1),
  response: z.string(),
});

const listeningSentenceSchema = z.object({
  sentence: z.string().min(1),
  groupId: z.string().optional(),
});

const listeningGroupSchema = z.object({
  name: z.string().min(1).max(100),
});

export const vocabularyRouter = Router();

type QuestionLike = {
  id?: string;
  type: 'fill_blank' | 'listening' | 'translation';
  word: string;
  sentence: string;
  maskedSentence?: string;
  answer: string;
  answerVariants?: string[];
  candidates?: string[];
  ttsText?: string;
  audioUrl?: string;
  imageUrl?: string;
  blanks?: QuizBlank[];
};

/**
 * Generate the per-question assets (listening TTS audio / fill-blank image)
 * without letting one failing question sink the whole task. Returns the
 * enriched question plus a success flag; failures keep the question's data
 * (word/sentence/answer) so Retry can back-fill just the missing asset.
 */
async function enrichQuestion(question: QuestionLike): Promise<{ question: QuestionLike; ok: boolean; error?: string }> {
  try {
    if (question.type === 'listening') {
      const normalized = await ensureListeningMaskedSentence(question);
      const audioUrl = normalized.ttsText
        ? await createQuizAudioUrl(normalized.ttsText)
        : undefined;
      if (!audioUrl) {
        return { question, ok: false };
      }
      return { question: { ...normalized, audioUrl }, ok: true };
    }

    const normalized = await ensureFillBlankMaskedSentence(question);
    let imageUrl: string | undefined = question.imageUrl;
    if (!imageUrl) {
      try {
        const image = await getOrCreateSentenceImage(normalized.sentence, { word: normalized.word });
        imageUrl = image.imageUrl;
      } catch {
        // Image generation is best-effort; the question stays usable without it.
        imageUrl = undefined;
      }
    }
    return { question: { ...normalized, imageUrl }, ok: true };
  } catch (error) {
    return {
      question,
      ok: false,
      error: error instanceof Error ? error.message : 'Generation failed.',
    };
  }
}

// Questions are drafted by the AI in small chunks instead of one giant call:
// a 40-question batch can sit silent for a minute while the model "thinks",
// which made the progress bar look stuck. Chunked + streamed generation keeps
// per-question progress and copy flowing from the start.
const AUTHORING_CHUNK = 5;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface PickedExample {
  meaning: Meaning;
  /** The example sentence of the picked meaning, whitespace-collapsed. */
  sentence: string;
}

/**
 * Randomly pick ONE meaning that has an example sentence. The quiz reuses the
 * word's own examples (and therefore the images the system already generated
 * for them) instead of letting the AI invent new sentences — a new sentence
 * would force a brand-new illustration every time.
 */
function pickRandomMeaningWithExample(entry: VocabularyEntry): PickedExample | null {
  const withExample = (entry.meanings ?? []).filter((meaning) => meaning.example?.trim());
  if (withExample.length === 0) {
    return null;
  }
  const meaning = withExample[Math.floor(Math.random() * withExample.length)];
  return { meaning, sentence: meaning.example.trim().replace(/\s+/g, ' ') };
}

/**
 * Deterministic fallback: find the target word/phrase as it literally appears
 * in the sentence (whole-word match) and return its surface form. Only covers
 * the lemma-present-verbatim case — inflected forms fall through to the
 * repair chain inside `ensureFillBlankMaskedSentence`.
 */
function matchLemmaInSentence(sentence: string, text: string): string | null {
  if (!text.trim()) {
    return null;
  }
  const pattern = new RegExp(`\\b${escapeRegExp(text.trim())}\\b`, 'i');
  const matched = sentence.match(pattern);
  return matched?.[0] ?? null;
}

async function generateVocabularyQuizSession(limit = 10, onProgress?: (progress: TaskProgress) => void) {
  const entries = pickQuizEntries(listVocabulary(), limit);
  if (entries.length === 0) {
    throw new Error('No vocabulary available for learning.');
  }

  const planned = entries.length;
  // Each question earns one full progress point: 0.5 when the AI has written
  // it (granted as its object starts streaming back) and 0.5 once its
  // audio/image asset is ready. Half-point steps keep the bar monotonic even
  // though a chunk's questions stream back before their assets are prepared.
  const total = planned;
  let credits = 0;
  const report = (label: string, detail?: string) => {
    onProgress?.({ total, done: Math.min(total, credits), label, detail });
  };

  report('Writing quiz questions with AI');

  let failedCount = 0;
  const questions: QuizQuestion[] = [];
  for (let base = 0; base < planned; base += AUTHORING_CHUNK) {
    const chunk = entries.slice(base, base + AUTHORING_CHUNK);
    const end = Math.min(planned, base + chunk.length);
    const range = `${base + 1}–${end} of ${planned}`;

    report(`Drafting questions ${range} with AI`);
    const prompt = createGenerateQuizPrompt(chunk);

    let drafts: QuizDraftQuestion[];
    let streamedCount = 0;
    try {
      drafts = (await generateQuizStreamed(prompt, (index) => {
        const questionNumber = base + index + 1;
        streamedCount += 1;
        credits += 0.5;
        report(
          `Writing question ${questionNumber} of ${planned} with AI`,
          chunk[index]?.text ?? '',
        );
      })).questions;
    } catch {
      // Some providers reject streaming JSON — fall back to the one-shot call
      // for this chunk and grant its write points afterwards.
      drafts = (await generateQuiz(prompt)).questions;
      credits += drafts.length * 0.5;
    }
    // Rarely the start-pattern misses an object; keep credits in sync so the
    // bar always lands exactly on the number of questions actually written.
    if (streamedCount < drafts.length) {
      credits += (drafts.length - streamedCount) * 0.5;
    }

    // fill_blank questions never reuse AI-invented sentences: for every one of
    // them the server picks a random meaning, uses its example sentence VERBATIM
    // as the question, and resolves the image from the sentence-image cache
    // (exact → fuzzy → generate). Invented sentences would otherwise force a
    // brand-new illustration on every quiz. Entries without any example go
    // through the AI's draft untouched (no cached image exists anyway).
    const rebuilt = new Map<number, QuestionLike>();
    const rebuildTargets: Array<{ index: number; entry: VocabularyEntry; picked: PickedExample }> = [];
    drafts.forEach((draft, index) => {
      if (draft.type !== 'fill_blank') {
        return;
      }
      const entry = chunk[index];
      const picked = entry ? pickRandomMeaningWithExample(entry) : null;
      if (picked) {
        rebuildTargets.push({ index, entry, picked });
      }
    });

    if (rebuildTargets.length > 0) {
      let extracted: Array<{ answer: string; maskedSentence?: string }> = [];
      try {
        const prompt = createExampleFillBlankPrompt(rebuildTargets.map(({ entry, picked }) => ({
          word: entry.text,
          sentence: picked.sentence,
          meaningText: formatMeaningText(picked.meaning),
        })));
        extracted = (await generateExampleFillBlank(prompt)).questions;
      } catch {
        // Extraction is best-effort — fall back to the lemma match below.
      }

      rebuildTargets.forEach(({ index, entry, picked }, position) => {
        const payload = extracted[position];
        let answer = entry.text.trim();
        let maskedSentence: string | undefined;
        if (payload?.answer?.trim()) {
          answer = payload.answer.trim();
          maskedSentence = payload.maskedSentence?.trim() || undefined;
        } else {
          const matched = matchLemmaInSentence(picked.sentence, entry.text);
          if (matched) {
            answer = matched;
          }
        }
        rebuilt.set(index, {
          type: 'fill_blank',
          word: entry.text,
          sentence: picked.sentence,
          answer,
          maskedSentence,
        });
      });
    }

    for (let index = 0; index < drafts.length; index += 1) {
      const existing = rebuilt.get(index) ?? drafts[index];
      // The AI occasionally rewrites `word` (or drops it for listening
      // questions); pin it to the vocabulary item so the answer reveal can
      // always resolve the matching word card.
      const entry = chunk[index];
      const draft = entry ? { ...existing, word: entry.text } : existing;
      const kind = draft.type === 'listening' ? 'audio' : 'image';
      const questionNumber = base + index + 1;
      report(
        `Adding ${kind} for question ${questionNumber} of ${planned}`,
        draft.sentence || draft.word,
      );
      const { question, ok } = await enrichQuestion(draft);
      credits += 0.5;
      report(
        `Adding ${kind} for question ${questionNumber} of ${planned}`,
        draft.sentence || draft.word,
      );
      if (!ok) {
        failedCount += 1;
      }
      questions.push({ ...question, id: createId('question') });
    }
  }
  report('Finalizing quiz');

  return { session: createQuizSession(questions, 'vocabulary_task'), failedCount };
}

export async function processVocabularyTask(taskId: string, limit = 10) {
  const report = (progress: TaskProgress) => {
    if (process.env.DEBUG_TASK_PROGRESS) {
      console.log(`[task-progress ${taskId}] ${progress.done}/${progress.total} ${progress.label}${progress.detail ? ` :: ${progress.detail}` : ''}`);
    }
    setTaskProgress(taskId, progress);
  };
  try {
    const { session, failedCount } = await generateVocabularyQuizSession(limit, report);
    if (failedCount > 0) {
      // Stash the partially generated session — successful questions are reused
      // on Retry, which only back-fills the ones that are still missing assets.
      markLearningTaskFailed(
        taskId,
        `${session.questions.length - failedCount}/${session.questions.length} questions ready — ${failedCount} still missing assets. Click Retry to finish them.`,
        { quizSessionId: session.id },
      );
      return;
    }

    markLearningTaskReady(taskId, {
      quizSessionId: session.id,
      questionCount: session.questions.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Quiz generation failed.';
    markLearningTaskFailed(taskId, message);
  }
}

async function generateListeningQuizSession(groupId?: string, limit = 10, onProgress?: (progress: TaskProgress) => void) {
  const entries = groupId
    ? pickListeningEntriesByGroup(groupId, limit)
    : pickListeningEntries(listListeningEntries(), limit);
  if (entries.length === 0) {
    throw new Error('No listening sentences available for learning.');
  }

  let failedCount = 0;
  const questions: QuizQuestion[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    onProgress?.({
      total: entries.length,
      done: index,
      label: `Adding audio for question ${index + 1} of ${entries.length}`,
      detail: entry.sentence,
    });
    try {
      const draft = createListeningQuizDraft(entry);
      const audioUrl = draft.ttsText ? await createQuizAudioUrl(draft.ttsText) : undefined;
      if (!audioUrl) {
        failedCount += 1;
      }
      questions.push({ ...draft, id: createId('question'), audioUrl });
    } catch {
      failedCount += 1;
      const draft = createListeningQuizDraft(entry);
      questions.push({ ...draft, id: createId('question') });
    }
  }
  onProgress?.({ total: entries.length, done: entries.length, label: 'Finalizing quiz' });

  return { session: createQuizSession(questions, 'listening_task'), failedCount };
}

export async function processListeningTask(taskId: string, groupId?: string, limit = 10) {
  const report = (progress: TaskProgress) => setTaskProgress(taskId, progress);
  try {
    const { session, failedCount } = await generateListeningQuizSession(groupId, limit, report);
    if (failedCount > 0) {
      markLearningTaskFailed(
        taskId,
        `${session.questions.length - failedCount}/${session.questions.length} sentences ready — ${failedCount} still missing assets. Click Retry to finish them.`,
        { quizSessionId: session.id },
      );
      return;
    }

    markLearningTaskReady(taskId, {
      quizSessionId: session.id,
      questionCount: session.questions.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Listening quiz generation failed.';
    markLearningTaskFailed(taskId, message);
  }
}

/**
 * Back-fill the assets for questions that failed earlier, reusing the ones
 * that are already ready. Runs in the background after the user clicks Retry.
 */
async function processTaskRetry(taskId: string) {
  const task = getLearningTask(taskId);
  if (!task?.quizSessionId) {
    markLearningTaskFailed(taskId, 'No stashed session found. Delete this task and create a new one.');
    return;
  }

  const session = getQuizSession(task.quizSessionId);
  if (!session) {
    markLearningTaskFailed(taskId, 'Stashed quiz session is gone. Delete this task and create a new one.');
    return;
  }

  // Only the questions that are still missing an asset need work; the rest is
  // carried over untouched.
  const regen: Array<{ index: number; question: QuizQuestion }> = [];
  session.questions.forEach((question, index) => {
    const needsAudio = question.type === 'listening' && !question.audioUrl;
    const needsImage = question.type === 'fill_blank' && !question.imageUrl;
    if (needsAudio || needsImage) {
      regen.push({ index, question });
    }
  });

  if (regen.length === 0) {
    markLearningTaskReady(taskId, {
      quizSessionId: session.id,
      questionCount: session.questions.length,
    });
    return;
  }

  let failedCount = 0;
  const questions = session.questions.slice();
  for (let position = 0; position < regen.length; position += 1) {
    const { index, question } = regen[position];
    const kind = question.type === 'listening' ? 'audio' : 'image';
    setTaskProgress(taskId, {
      total: regen.length,
      done: position,
      label: `Adding ${kind} for question ${position + 1} of ${regen.length}`,
      detail: question.sentence || question.word,
    });
    const { question: enriched, ok } = await enrichQuestion(question);
    if (!ok && enriched.type === 'listening') {
      failedCount += 1;
    }
    questions[index] = { ...enriched, id: question.id };
  }
  updateQuizSession({ ...session, questions });

  if (failedCount === 0) {
    markLearningTaskReady(taskId, {
      quizSessionId: session.id,
      questionCount: questions.length,
    });
    return;
  }

  markLearningTaskFailed(
    taskId,
    `${questions.length - failedCount}/${questions.length} questions ready — ${failedCount} still missing assets. Click Retry to try again.`,
    { quizSessionId: session.id },
  );
}

vocabularyRouter.get('/', (_req, res) => ok(res, listVocabulary()));

vocabularyRouter.get('/quiz/:id', (req, res) => {
  const session = getQuizSession(req.params.id);
  if (!session) {
    return fail(res, 404, 'Quiz session not found.');
  }

  return ok(res, session);
});

vocabularyRouter.get('/tasks', (_req, res) => ok(res, {
  tasks: listLearningTasks().map((task) => (
    task.status === 'pending'
      ? { ...task, progress: getTaskProgress(task.id) ?? null }
      : task
  )),
  mistakes: listMistakeEntries(),
}));

vocabularyRouter.get('/listening/groups', (_req, res) => ok(res, listListeningGroups()));

vocabularyRouter.post('/listening/groups', (req, res) => {
  const parsed = listeningGroupSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Group name is required.');
  }

  try {
    const data = createListeningGroup(parsed.data.name);
    return ok(res, data);
  } catch (error) {
    return fail(res, 400, error instanceof Error ? error.message : 'Failed to create group.');
  }
});

vocabularyRouter.post('/listening/groups/:id/delete', (req, res) => {
  const removed = deleteListeningGroup(req.params.id);
  if (!removed) {
    return fail(res, 404, 'Group not found or cannot be deleted.');
  }

  return ok(res, { removed: true });
});

vocabularyRouter.get('/listening', (req, res) => {
  const groupId = typeof req.query.groupId === 'string' ? req.query.groupId : undefined;
  return ok(res, listListeningEntries(groupId));
});

vocabularyRouter.post('/listening', (req, res) => {
  const parsed = listeningSentenceSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Sentence is required.');
  }

  const data = addListeningSentence(parsed.data.sentence, parsed.data.groupId);
  return ok(res, data);
});

vocabularyRouter.post('/listening/:id/delete', (req, res) => {
  const removed = removeListeningSentence(req.params.id);
  if (!removed) {
    return fail(res, 404, 'Listening sentence not found.');
  }

  return ok(res, { removed: true });
});

vocabularyRouter.post('/listening/:id/audio', async (req, res) => {
  const entry = getListeningEntryById(req.params.id);
  if (!entry) {
    return fail(res, 404, 'Listening sentence not found.');
  }

  const force = req.body?.force === true;
  const fileName = entry.audioFile ?? `listening-${entry.id}.mp3`;
  try {
    if (force || !entry.audioFile || !audioFileExists(entry.audioFile)) {
      if (force && entry.audioFile && audioFileExists(entry.audioFile)) {
        deleteAudioFile(entry.audioFile);
      }
      await createOrUpdateAudioFile(fileName, entry.sentence);
      setListeningAudioFile(entry.id, fileName);
    }

    return ok(res, { audioUrl: getMediaUrl(fileName), audioFile: fileName });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Audio generation failed.');
  }
});

vocabularyRouter.post('/listening/:id/note', (req, res) => {
  const parsed = noteSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Invalid note.');
  }

  const updated = updateListeningNote(req.params.id, parsed.data.note);
  if (!updated) {
    return fail(res, 404, 'Listening sentence not found.');
  }

  return ok(res, updated);
});

vocabularyRouter.post('/listening/:id/sentence', (req, res) => {
  const parsed = updateListeningSentenceSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Sentence must be between 1 and 2000 characters.');
  }

  try {
    const updated = updateListeningSentenceText(req.params.id, parsed.data.sentence);
    if (!updated) {
      return fail(res, 404, 'Listening sentence not found.');
    }

    return ok(res, updated);
  } catch (error) {
    return fail(res, 400, error instanceof Error ? error.message : 'Unable to update the sentence.');
  }
});

vocabularyRouter.post('/listening/:id/chat-word', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Message is required.');
  }

  const entry = getListeningEntryById(req.params.id);
  if (!entry) {
    return fail(res, 404, 'Listening sentence not found.');
  }

  appendListeningChatHistory(entry.id, 'user', parsed.data.message);

  try {
    const refreshedEntry = getListeningEntryById(entry.id);
    if (!refreshedEntry) {
      return fail(res, 404, 'Listening sentence not found.');
    }

    const prompt = createChatListeningSentencePrompt(refreshedEntry, refreshedEntry.chatHistory, parsed.data.message);
    const reply = await askWordChat(prompt);
    const updated = appendListeningChatHistory(entry.id, 'assistant', reply);
    return ok(res, { reply, entry: updated });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Chat failed.');
  }
});

vocabularyRouter.post('/listening/:id/chat-word/stream', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Message is required.');
  }

  const entry = getListeningEntryById(req.params.id);
  if (!entry) {
    return fail(res, 404, 'Listening sentence not found.');
  }

  appendListeningChatHistory(entry.id, 'user', parsed.data.message);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const refreshedEntry = getListeningEntryById(entry.id);
    if (!refreshedEntry) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'Listening sentence not found.' })}\n\n`);
      res.end();
      return;
    }

    const prompt = createChatListeningSentencePrompt(refreshedEntry, refreshedEntry.chatHistory, parsed.data.message);
    const reply = await streamWordChat(prompt, (chunk) => {
      if (res.writableEnded) {
        return;
      }

      res.write(`data: ${JSON.stringify({ type: 'delta', content: chunk })}\n\n`);
    });

    appendListeningChatHistory(entry.id, 'assistant', reply);
    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Chat failed.';
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

vocabularyRouter.post('/listening/:id/chat-word/clear', (req, res) => {
  const updated = clearListeningChatHistory(req.params.id);
  if (!updated) {
    return fail(res, 404, 'Listening sentence not found.');
  }

  return ok(res, updated);
});

vocabularyRouter.post('/tasks/vocabulary', (_req, res) => {
  const entries = pickQuizEntries(listVocabulary());
  if (entries.length === 0) {
    return fail(res, 400, 'No vocabulary available for learning.');
  }

  const task = createLearningTask('vocabulary');
  void processVocabularyTask(task.id, getSettings().quizMaxQuestions?.vocabulary ?? 10);
  return ok(res, task);
});

vocabularyRouter.post('/tasks/listening', (_req, res) => {
  const entries = pickListeningEntries(listListeningEntries());
  if (entries.length === 0) {
    return fail(res, 400, 'No listening sentences available for learning.');
  }

  const task = createLearningTask('listening');
  void processListeningTask(task.id, undefined, getSettings().quizMaxQuestions?.listening ?? 10);
  return ok(res, task);
});

vocabularyRouter.post('/tasks/listening/:groupId', (req, res) => {
  const group = getListeningGroupById(req.params.groupId);
  if (!group) {
    return fail(res, 404, 'Listening topic not found.');
  }

  const entries = pickListeningEntriesByGroup(group.id);
  if (entries.length === 0) {
    return fail(res, 400, 'No listening sentences available in this topic for learning.');
  }

  const task = createLearningTask('listening', { groupId: group.id, groupName: group.name });
  void processListeningTask(task.id, group.id, getSettings().quizMaxQuestions?.listening ?? 10);
  return ok(res, task);
});

vocabularyRouter.post('/tasks/mistakes/start', async (_req, res) => {
  const session = await createMistakeReviewSession();
  if (!session) {
    return fail(res, 400, 'No quiz mistakes to review. Translation mistakes are practised from the Expression page.');
  }

  return ok(res, { sessionId: session.id });
});

vocabularyRouter.post('/tasks/:id/start', (req, res) => {
  const task = getLearningTask(req.params.id);
  if (!task) {
    return fail(res, 404, 'Task not found.');
  }

  if (task.status !== 'ready' || !task.quizSessionId) {
    return fail(res, 400, 'Task is not ready yet.');
  }

  return ok(res, { sessionId: task.quizSessionId });
});

vocabularyRouter.post('/tasks/:id/clear', (req, res) => {
  const result = clearFailedLearningTask(req.params.id);
  if (!result.ok) {
    return fail(res, 404, 'Task not found.');
  }

  return ok(res, { removed: true });
});

vocabularyRouter.post('/tasks/:id/retry', (req, res) => {
  const task = getLearningTask(req.params.id);
  if (!task) {
    return fail(res, 404, 'Task not found.');
  }

  if (task.status !== 'failed') {
    return fail(res, 400, 'Only failed tasks can be retried.');
  }

  markLearningTaskPending(task.id);

  if (task.quizSessionId) {
    // Earlier failure happened while generating per-question assets: the
    // questions that succeeded are kept, only the missing ones are back-filled.
    void processTaskRetry(task.id);
    return ok(res, getLearningTask(task.id));
  }

  // Generation failed before any question was produced (e.g. the LLM step) —
  // regenerate the whole task from scratch.
  if (task.type === 'vocabulary') {
    void processVocabularyTask(task.id);
    return ok(res, getLearningTask(task.id));
  }

  if (task.type === 'listening') {
    void processListeningTask(task.id);
    return ok(res, getLearningTask(task.id));
  }

  markLearningTaskFailed(task.id, 'This task type cannot be retried.');
  return fail(res, 400, 'This task type cannot be retried.');
});

vocabularyRouter.get('/common-audio', (req, res) => {
  const word = typeof req.query.word === 'string' ? req.query.word : '';
  if (!word.trim()) {
    return ok(res, { hasCommon: false, audioUrl: null });
  }

  // Exact common clip, or nothing → TTS generated at play time.
  if (hasCommonAudio(word)) {
    return ok(res, { hasCommon: true, audioUrl: getCommonAudioUrl(word) });
  }

  return ok(res, { hasCommon: false, audioUrl: null });
});

vocabularyRouter.get('/suggest', (req, res) => {
  const prefix = typeof req.query.query === 'string' ? req.query.query : '';
  const limitParam = Number(req.query.limit);
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 20) : 8;
  return ok(res, { suggestions: suggestWords(prefix, limit), query: prefix });
});

vocabularyRouter.post('/search-word', async (req, res) => {
  const parsed = searchSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Query is required.');
  }

  try {
    const prompt = createSearchWordPrompt(parsed.data.query.trim());
    const result = await searchWord(prompt);
    // Prefer the crawled Youdao IPA over the LLM transcription (audio logic is
    // untouched — this only swaps the displayed transcription). Keep the LLM
    // value (or "N/A") when no local transcription exists.
    result.pronunciation = resolvePronunciation(result.text) ?? result.pronunciation;
    return ok(res, result);
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Search failed.');
  }
});

vocabularyRouter.post('/', (req, res) => {
  const parsed = saveSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Invalid vocabulary payload.');
  }

  const response = addWord(parsed.data.result);
  if (response.created) {
    // Auto Generation setting: queue example-sentence images in background and
    // tell the client which ones are pending so it can show "Generating...".
    const pendingImages = enqueueAutoImageGeneration(response.entry);
    return ok(res, { ...response, pendingImages });
  }
  return ok(res, { ...response, pendingImages: [] });
});

vocabularyRouter.get('/:id', (req, res) => {
  const entry = getWordById(req.params.id);
  if (!entry) {
    return fail(res, 404, 'Word not found.');
  }

  return ok(res, entry);
});

vocabularyRouter.post('/:id/note', (req, res) => {
  const parsed = noteSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Invalid note.');
  }

  const updated = updateWordNote(req.params.id, parsed.data.note);
  if (!updated) {
    return fail(res, 404, 'Word not found.');
  }

  return ok(res, updated);
});

vocabularyRouter.post('/:id/delete', (req, res) => {
  const removed = removeWord(req.params.id);
  if (!removed) {
    return fail(res, 404, 'Word not found.');
  }

  return ok(res, { removed: true });
});

vocabularyRouter.post('/:id/audio', async (req, res) => {
  const entry = getWordById(req.params.id);
  if (!entry) {
    return fail(res, 404, 'Word not found.');
  }

  const force = req.body?.force === true;
  const fileName = entry.audioFile ?? `word-${entry.id}.mp3`;
  try {
    if (force && entry.audioFile && audioFileExists(entry.audioFile)) {
      deleteAudioFile(entry.audioFile);
    }

    if (!force && entry.audioFile && audioFileExists(entry.audioFile)) {
      return ok(res, { audioUrl: getMediaUrl(fileName), audioFile: fileName });
    }

    // Prefer offline audio: exact common clip; otherwise TTS (common → tts chain).
    if (hasCommonAudio(entry.ttsText)) {
      return ok(res, { audioUrl: getCommonAudioUrl(entry.ttsText), audioFile: null });
    }

    await createOrUpdateAudioFile(fileName, entry.ttsText);
    setWordAudioFile(entry.id, fileName);
    return ok(res, { audioUrl: getMediaUrl(fileName), audioFile: fileName });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Audio generation failed.');
  }
});

vocabularyRouter.post('/:id/chat-word', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Message is required.');
  }

  const entry = getWordById(req.params.id);
  if (!entry) {
    return fail(res, 404, 'Word not found.');
  }

  appendChatHistory(entry.id, 'user', parsed.data.message);

  try {
    const refreshedEntry = getWordById(entry.id);
    if (!refreshedEntry) {
      return fail(res, 404, 'Word not found.');
    }

    const prompt = createChatWordPrompt(refreshedEntry, refreshedEntry.chatHistory, parsed.data.message);
    const reply = await askWordChat(prompt);
    const updated = appendChatHistory(entry.id, 'assistant', reply);
    return ok(res, { reply, entry: updated });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Chat failed.');
  }
});

vocabularyRouter.post('/:id/chat-word/stream', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Message is required.');
  }

  const entry = getWordById(req.params.id);
  if (!entry) {
    return fail(res, 404, 'Word not found.');
  }

  appendChatHistory(entry.id, 'user', parsed.data.message);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const refreshedEntry = getWordById(entry.id);
    if (!refreshedEntry) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'Word not found.' })}\n\n`);
      res.end();
      return;
    }

    const prompt = createChatWordPrompt(refreshedEntry, refreshedEntry.chatHistory, parsed.data.message);
    const reply = await streamWordChat(prompt, (chunk) => {
      if (res.writableEnded) {
        return;
      }

      res.write(`data: ${JSON.stringify({ type: 'delta', content: chunk })}\n\n`);
    });

    appendChatHistory(entry.id, 'assistant', reply);
    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Chat failed.';
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

vocabularyRouter.post('/:id/chat-word/clear', (req, res) => {
  const updated = clearChatHistory(req.params.id);
  if (!updated) {
    return fail(res, 404, 'Word not found.');
  }

  return ok(res, updated);
});

vocabularyRouter.post('/generate-audio', async (req, res) => {
  const parsed = audioSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Input is required.');
  }

  const force = req.body?.force === true;
  try {
    const audioUrl = await createAudioDataUrl(parsed.data.input, force);
    return ok(res, { audioUrl });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Audio generation failed.');
  }
});

vocabularyRouter.post('/check-image', (req, res) => {
  const parsed = sentenceImageSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Sentence is required.');
  }

  const result = checkSentenceImage(parsed.data.sentence);
  return ok(res, { imageUrl: result?.imageUrl ?? null });
});

vocabularyRouter.post('/generate-image', async (req, res) => {
  const parsed = sentenceImageSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Sentence is required.');
  }

  try {
    const result = await getOrCreateSentenceImage(parsed.data.sentence, {
      word: parsed.data.word,
      force: parsed.data.force,
    });
    return ok(res, result);
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Image generation failed.');
  }
});

vocabularyRouter.post('/generate-quiz', async (_req, res) => {
  try {
    const { session, failedCount } = await generateVocabularyQuizSession();
    if (failedCount > 0) {
      return fail(res, 500, `${failedCount} question(s) failed to generate audio.`);
    }

    return ok(res, session);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Quiz generation failed.';
    if (message === 'No vocabulary available for learning.') {
      return fail(res, 400, message);
    }

    return fail(res, 500, message);
  }
});

vocabularyRouter.post('/quiz/:id/answer', async (req, res) => {
  const parsed = answerSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Invalid answer payload.');
  }

  // Translation questions cannot be graded by string comparison: ask the model.
  let judged: boolean | undefined;
  let feedback: { reason: string; corrected: string } | undefined;
  const session = getQuizSession(req.params.id);
  const question = session?.questions.find((item) => item.id === parsed.data.questionId);
  if (question?.type === 'translation') {
    try {
      const verdict = await judgeTranslation(createTranslationJudgePrompt({
        chinese: question.sentence,
        reference: question.answer,
        answer: parsed.data.response,
        noteTitle: 'Translation',
      }));
      judged = verdict.isCorrect;
      feedback = { reason: verdict.reason, corrected: verdict.corrected };
    } catch (error) {
      return fail(res, 500, error instanceof Error ? error.message : 'Unable to grade the translation.');
    }
  }

  const updated = submitQuizAnswer(
    req.params.id,
    parsed.data,
    judged === undefined ? undefined : { isCorrect: judged, ...feedback },
  );
  if (!updated) {
    return fail(res, 404, 'Quiz session not found.');
  }

  if (updated.completed) {
    if (
      updated.sourceType === 'vocabulary_task'
      || updated.sourceType === 'listening_task'
      || updated.sourceType === 'expression_task'
    ) {
      removeLearningTaskByQuizSessionId(updated.id);
    }
    upsertMistakesFromSession(updated);
    reconcileMistakesForCompletedSession(updated);
    if (updated.sourceType === 'vocabulary_task') {
      const answerMap = new Map(updated.questions.map((question) => [question.id, question.word]));
      const vocabulary = applyQuizResults(updated.answers.map((item) => ({
        word: answerMap.get(item.questionId) ?? '',
        isCorrect: item.isCorrect,
      })));
      return ok(res, { session: updated, vocabulary });
    }

    if (updated.sourceType === 'listening_task') {
      const answerMap = new Map(updated.questions.map((question) => [question.id, question.sentence]));
      const listening = applyListeningQuizResults(updated.answers.map((item) => ({
        sentence: answerMap.get(item.questionId) ?? '',
        isCorrect: item.isCorrect,
      })));
      return ok(res, { session: updated, listening });
    }

    if (updated.sourceType === 'expression_task') {
      completeExpressionSession(updated);
      return ok(res, { session: updated });
    }

    if (updated.sourceType === 'mistake_review') {
      const solvedQuestions = updated.answers
        .filter((item) => item.isCorrect)
        .map((item) => updated.questions.find((question) => question.id === item.questionId))
        .filter((question): question is (typeof updated.questions)[number] => Boolean(question));

      const vocabulary = rewardVocabularyFamiliarity(
        solvedQuestions
          .filter((question) => question.type === 'fill_blank')
          .map((question) => question.word),
      );
      const listening = rewardListeningFamiliarity(
        solvedQuestions
          .filter((question) => question.type === 'listening')
          .map((question) => question.sentence),
      );

      return ok(res, { session: updated, vocabulary, listening });
    }

    return ok(res, { session: updated });
  }

  return ok(res, { session: updated });
});

const quizAppealRequestSchema = z.object({
  questionId: z.string().min(1),
});

/**
 * Learner appeal: let the language model re-judge one submitted answer.
 * When the model accepts the answer, the stored grade is flipped to correct
 * so the quiz page immediately shows the "correct" state.
 */
vocabularyRouter.post('/quiz/:id/appeal', async (req, res) => {
  const parsed = quizAppealRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Invalid appeal payload.');
  }

  const session = getQuizSession(req.params.id);
  if (!session) {
    return fail(res, 404, 'Quiz session not found.');
  }

  const question = session.questions.find((item) => item.id === parsed.data.questionId);
  const answer = session.answers.find((item) => item.questionId === parsed.data.questionId);
  if (!question || !answer) {
    return fail(res, 404, 'Answered question not found.');
  }

  try {
    const verdict = await judgeQuizAppeal(
      createQuizAppealPrompt({
        word: question.word,
        sentence: question.sentence,
        type: question.type,
        answer: question.answer,
        answerVariants: question.answerVariants,
        userResponse: answer.response,
        hasImage: Boolean(question.imageUrl),
      }),
      // Send the illustration itself so the re-judge can weigh it.
      getImageDataUrl(question.imageUrl),
    );

    let updated: QuizSession = session;
    if (verdict.acceptable) {
      // Learn this answer so auto-grading accepts it next time without an appeal.
      rememberAcceptedQuizAnswer(question, answer.response);
      updated = addQuizAnswerVariant(session.id, question.id, answer.response) ?? session;
      if (!answer.isCorrect) {
        updated = setQuizAnswerCorrectness(updated.id, question.id, true) ?? updated;
      }
      if (updated.completed) {
        removeMistakeForQuestion(updated, question.id);
        reconcileMistakesForCompletedSession(updated);
      }
    }

    return ok(res, {
      accepted: verdict.acceptable,
      reason: verdict.reason,
      session: updated,
    });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Appeal failed.');
  }
});

/** Regenerate the illustration for a single quiz question. */
vocabularyRouter.post('/quiz/:id/questions/:questionId/regenerate-image', async (req, res) => {
  const session = getQuizSession(req.params.id);
  if (!session) {
    return fail(res, 404, 'Quiz session not found.');
  }

  const question = session.questions.find((item) => item.id === req.params.questionId);
  if (!question) {
    return fail(res, 404, 'Question not found.');
  }

  if (question.type !== 'fill_blank') {
    return fail(res, 400, 'Only fill-in-the-blank questions have images.');
  }

  try {
    const image = await getOrCreateSentenceImage(question.sentence, {
      word: question.word,
      force: true,
    });
    const updated = setQuizQuestionImage(session.id, question.id, image.imageUrl) ?? session;
    return ok(res, { imageUrl: image.imageUrl, session: updated });
  } catch (error) {
    return fail(res, 500, error instanceof Error ? error.message : 'Image generation failed.');
  }
});

const quizQuestionChatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string(),
  })),
  word: z.string().min(1),
  sentence: z.string().min(1),
  type: z.enum(['fill_blank', 'listening', 'translation']),
  answer: z.string().min(1),
  userResponse: z.string(),
  isCorrect: z.boolean(),
  newMessage: z.string().min(1),
});

vocabularyRouter.post('/quiz/question-chat/stream', async (req, res) => {
  const parsed = quizQuestionChatSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(res, 400, 'Invalid chat payload.');
  }

  const { messages, word, sentence, type, answer, userResponse, isCorrect, newMessage } = parsed.data;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const prompt = createQuizQuestionChatPrompt(
      { word, sentence, type, answer, userResponse, isCorrect },
      messages,
      newMessage,
    );

    const reply = await streamWordChat(prompt, (chunk) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ type: 'delta', content: chunk })}\n\n`);
      }
    });

    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      res.end();
    }
  } catch (error) {
    if (!res.writableEnded) {
      const message = error instanceof Error ? error.message : 'Chat failed.';
      res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
      res.end();
    }
  }
});
