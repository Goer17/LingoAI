import { createExampleFillBlankPrompt } from '../prompts/exampleFillBlankPrompt.js';
import { createGenerateQuizPrompt } from '../prompts/generateQuizPrompt.js';
import type { ListeningGroup, Meaning, QuizDraftQuestion, QuizQuestion, VocabularyEntry } from '../types/models.js';
import { AppError, errorMessage } from '../utils/http.js';
import { createId } from '../utils/id.js';
import { collapseSpaces, escapeRegExp } from '../utils/text.js';
import { generateExampleFillBlank, generateQuiz, generateQuizStreamed } from './ai/llm.js';
import { getSpeechUrl } from './audioService.js';
import { ensureFillBlankMaskedSentence, ensureListeningMaskedSentence } from './fillBlankService.js';
import { formatMeaningText, getOrCreateSentenceImage } from './imageService.js';
import { createListeningQuizDraft, listListeningGroups, pickListeningEntries } from './listeningService.js';
import { createQuizSession, getQuizSession, saveQuizSession } from './quizService.js';
import { getSettings } from './settingsService.js';
import {
  createLearningTask,
  getLearningTask,
  markLearningTaskFailed,
  markLearningTaskPending,
  markLearningTaskReady,
  setLearningTaskTags,
  setTaskProgress,
  type TaskMeta,
  type TaskProgress,
} from './taskService.js';
import { pickQuizWords } from './vocabularyService.js';

/**
 * Background generation of vocabulary and listening quizzes. A task is
 * created immediately; questions and their assets (TTS audio for listening,
 * an illustration for fill-in-the-blank) are produced in the background with
 * live progress. When some assets fail, the partial session is stashed on the
 * failed task and Retry only back-fills the missing ones.
 */

/** Questions are drafted in small streamed chunks so progress keeps moving. */
const AUTHORING_CHUNK = 5;

type Report = (progress: TaskProgress) => void;

interface GeneratedSession {
  questions: QuizQuestion[];
  failedCount: number;
}

/** Add the question's asset. Failures keep the question so Retry can finish it. */
async function enrichQuestion(question: QuizDraftQuestion): Promise<{ question: QuizDraftQuestion; ok: boolean }> {
  try {
    if (question.type === 'listening') {
      const normalized = await ensureListeningMaskedSentence(question);
      if (!normalized.ttsText) {
        return { question, ok: false };
      }
      return { question: { ...normalized, audioUrl: await getSpeechUrl(normalized.ttsText) }, ok: true };
    }

    const normalized = await ensureFillBlankMaskedSentence(question);
    let imageUrl = question.imageUrl;
    if (!imageUrl) {
      // Illustrations are best-effort: the question stays usable without one.
      imageUrl = await getOrCreateSentenceImage(normalized.sentence, { word: normalized.word })
        .then((image) => image.imageUrl)
        .catch(() => undefined);
    }
    return { question: { ...normalized, imageUrl }, ok: true };
  } catch {
    return { question, ok: false };
  }
}

function pickMeaningWithExample(entry: VocabularyEntry): { meaning: Meaning; sentence: string } | null {
  const withExample = entry.meanings.filter((meaning) => meaning.example?.trim());
  if (withExample.length === 0) {
    return null;
  }
  const meaning = withExample[Math.floor(Math.random() * withExample.length)];
  return { meaning, sentence: collapseSpaces(meaning.example) };
}

/** Whole-word, case-insensitive surface form of `text` inside `sentence`. */
function matchLemmaInSentence(sentence: string, text: string): string | null {
  if (!text.trim()) {
    return null;
  }
  return sentence.match(new RegExp(`\\b${escapeRegExp(text.trim())}\\b`, 'i'))?.[0] ?? null;
}

/**
 * Fill-in-the-blank questions never use AI-invented sentences: each one is
 * rebuilt from a random example sentence of the word, so the illustration
 * already generated for that example is reused. Words without examples keep
 * the AI draft.
 */
async function rebuildFromExamples(drafts: QuizDraftQuestion[], chunk: VocabularyEntry[]) {
  const targets = drafts.flatMap((draft, index) => {
    const entry = chunk[index];
    const picked = draft.type === 'fill_blank' && entry ? pickMeaningWithExample(entry) : null;
    return picked && entry ? [{ index, entry, ...picked }] : [];
  });
  if (targets.length === 0) {
    return drafts;
  }

  let extracted: Array<{ answer: string; maskedSentence?: string; blankAnswers?: string[] }> = [];
  try {
    extracted = (await generateExampleFillBlank(createExampleFillBlankPrompt(targets.map((target) => ({
      word: target.entry.text,
      sentence: target.sentence,
      meaningText: formatMeaningText(target.meaning),
    }))))).questions;
  } catch {
    // Extraction is best-effort: fall back to the literal lemma match below.
  }

  const rebuilt = drafts.slice();
  targets.forEach((target, position) => {
    const payload = extracted[position];
    const answer = payload?.answer?.trim()
      || matchLemmaInSentence(target.sentence, target.entry.text)
      || target.entry.text.trim();
    rebuilt[target.index] = {
      type: 'fill_blank',
      word: target.entry.text,
      sentence: target.sentence,
      answer,
      maskedSentence: payload?.answer?.trim() ? payload.maskedSentence?.trim() || undefined : undefined,
      blankAnswers: payload?.blankAnswers?.length ? payload.blankAnswers : undefined,
    };
  });
  return rebuilt;
}

async function generateVocabularyQuestions(entries: VocabularyEntry[], report: Report): Promise<GeneratedSession> {
  if (entries.length === 0) {
    throw new AppError('No vocabulary available for learning.');
  }

  // Each question is worth one progress point: half once the AI has written
  // it, half once its asset is ready, so the bar never moves backwards.
  const total = entries.length;
  let credits = 0;
  const progress = (label: string, detail?: string) => report({ total, done: Math.min(total, credits), label, detail });

  const questions: QuizQuestion[] = [];
  let failedCount = 0;
  progress('Writing quiz questions with AI');

  for (let base = 0; base < total; base += AUTHORING_CHUNK) {
    const chunk = entries.slice(base, base + AUTHORING_CHUNK);
    progress(`Drafting questions ${base + 1}–${base + chunk.length} of ${total} with AI`);
    const prompt = createGenerateQuizPrompt(chunk);

    let streamed = 0;
    let drafts: QuizDraftQuestion[];
    try {
      drafts = (await generateQuizStreamed(prompt, (index) => {
        streamed += 1;
        credits += 0.5;
        progress(`Writing question ${base + index + 1} of ${total} with AI`, chunk[index]?.text ?? '');
      })).questions;
    } catch {
      // Some providers reject streaming JSON: retry this chunk in one shot.
      drafts = (await generateQuiz(prompt)).questions;
    }
    // Keep the credits in line with the questions actually written.
    credits += Math.max(0, drafts.length - streamed) * 0.5;

    drafts = await rebuildFromExamples(drafts, chunk);

    for (const [index, draft] of drafts.entries()) {
      // The AI occasionally rewrites `word`: pin it to the notebook entry so
      // the answer reveal can find the word card.
      const pinned = chunk[index] ? { ...draft, word: chunk[index].text } : draft;
      const label = `Adding ${pinned.type === 'listening' ? 'audio' : 'image'} for question ${base + index + 1} of ${total}`;
      progress(label, pinned.sentence || pinned.word);
      const { question, ok } = await enrichQuestion(pinned);
      credits += 0.5;
      progress(label, pinned.sentence || pinned.word);
      failedCount += ok ? 0 : 1;
      questions.push({ ...question, id: createId('question') });
    }
  }

  progress('Finalizing quiz');
  return { questions, failedCount };
}

function pickEntriesForGroups(groupIds: string[] | undefined, limitPerGroup: number) {
  if (!groupIds || groupIds.length === 0) {
    return pickListeningEntries(undefined, limitPerGroup);
  }

  const seen = new Set<string>();
  const picked = [];
  for (const groupId of groupIds) {
    for (const entry of pickListeningEntries(groupId, limitPerGroup)) {
      if (!seen.has(entry.id)) {
        seen.add(entry.id);
        picked.push(entry);
      }
    }
  }
  return picked;
}

async function generateListeningQuestions(
  groupIds: string[] | undefined,
  limitPerGroup: number,
  report: Report,
): Promise<GeneratedSession> {
  const entries = pickEntriesForGroups(groupIds, limitPerGroup);
  if (entries.length === 0) {
    throw new AppError('No listening sentences available for learning.');
  }

  const questions: QuizQuestion[] = [];
  let failedCount = 0;
  for (const [index, entry] of entries.entries()) {
    report({ total: entries.length, done: index, label: `Adding audio for question ${index + 1} of ${entries.length}`, detail: entry.sentence });
    const draft = createListeningQuizDraft(entry);
    const audioUrl = await getSpeechUrl(entry.sentence).catch(() => undefined);
    failedCount += audioUrl ? 0 : 1;
    questions.push({ ...draft, id: createId('question'), audioUrl });
  }

  report({ total: entries.length, done: entries.length, label: 'Finalizing quiz' });
  return { questions, failedCount };
}

/** Run a generator for a task and settle the task as ready or failed. */
async function runTask(
  taskId: string,
  sourceType: 'vocabulary_task' | 'listening_task',
  generate: (report: Report) => Promise<GeneratedSession>,
) {
  try {
    const { questions, failedCount } = await generate((progress) => setTaskProgress(taskId, progress));
    const session = createQuizSession(questions, sourceType);
    if (failedCount > 0) {
      markLearningTaskFailed(
        taskId,
        `${questions.length - failedCount}/${questions.length} questions ready — ${failedCount} still missing assets. Click Retry to finish them.`,
        session.id,
      );
      return;
    }
    markLearningTaskReady(taskId, { quizSessionId: session.id, questionCount: questions.length });
  } catch (error) {
    markLearningTaskFailed(taskId, errorMessage(error, 'Quiz generation failed.'));
  }
}

function clampCount(value: number | undefined, fallback: number) {
  return Math.min(50, Math.max(1, Math.round(value ?? fallback)));
}

/** Create a vocabulary quiz task and generate it in the background. */
export function startVocabularyTask(options: { questionCount?: number; meta?: TaskMeta } = {}) {
  const limit = clampCount(options.questionCount, getSettings().quizMaxQuestions.vocabulary);
  const entries = pickQuizWords(limit);
  if (entries.length === 0) {
    throw new AppError('No vocabulary available for learning.');
  }

  const task = createLearningTask('vocabulary', {
    ...options.meta,
    tags: entries.slice(0, 5).map((entry) => entry.text),
  });
  void runTask(task.id, 'vocabulary_task', (report) => generateVocabularyQuestions(entries, report));
  return task;
}

/** Create a listening quiz task (whole pool, one topic, or merged topics) in the background. */
export function startListeningTask(options: {
  group?: ListeningGroup | null;
  groups?: ListeningGroup[];
  questionCount?: number;
  meta?: TaskMeta;
} = {}) {
  const groups = options.groups && options.groups.length > 0
    ? options.groups
    : (options.group ? [options.group] : []);
  const groupIds = groups.length > 0 ? groups.map((item) => item.id) : undefined;
  const limit = clampCount(options.questionCount, getSettings().quizMaxQuestions.listening);

  const previewEntries = pickEntriesForGroups(groupIds, groupIds ? 1 : limit);
  if (previewEntries.length === 0) {
    throw new AppError(groups.length === 1
      ? 'No listening sentences available in this topic for learning.'
      : (groups.length > 1
        ? 'No listening sentences available in the selected topics for learning.'
        : 'No listening sentences available for learning.'));
  }

  const groupMeta: Partial<TaskMeta> = groups.length === 1
    ? { groupId: groups[0].id, groupName: groups[0].name, tags: [groups[0].name] }
    : groups.length > 1
      ? {
          groupIds,
          groupName: groups.map((item) => item.name).join(' + '),
          tags: groups.map((item) => item.name),
        }
      : (() => {
          const names = new Map(listListeningGroups().map((item) => [item.id, item.name]));
          const tags = [...new Set(previewEntries.map((entry) => names.get(entry.groupId)).filter((n): n is string => Boolean(n)))];
          return tags.length > 0 ? { tags } : {};
        })();

  const task = createLearningTask('listening', {
    ...options.meta,
    ...groupMeta,
  });
  void runTask(task.id, 'listening_task', (report) => generateListeningQuestions(groupIds, limit, report));
  return task;
}

/** Back-fill the assets of a stashed partial session, keeping finished questions. */
async function backfillSession(taskId: string, sessionId: string) {
  const session = getQuizSession(sessionId);
  if (!session) {
    markLearningTaskFailed(taskId, 'Stashed quiz session is gone. Delete this task and create a new one.');
    return;
  }

  const missing = session.questions
    .map((question, index) => ({ question, index }))
    .filter(({ question }) => (question.type === 'listening' ? !question.audioUrl : question.type === 'fill_blank' && !question.imageUrl));

  let failedCount = 0;
  const questions = session.questions.slice();
  for (const [position, { question, index }] of missing.entries()) {
    setTaskProgress(taskId, {
      total: missing.length,
      done: position,
      label: `Adding ${question.type === 'listening' ? 'audio' : 'image'} for question ${position + 1} of ${missing.length}`,
      detail: question.sentence || question.word,
    });
    const { question: enriched, ok } = await enrichQuestion(question);
    // Only missing audio blocks a quiz; a missing picture is acceptable.
    failedCount += !ok && question.type === 'listening' ? 1 : 0;
    questions[index] = { ...enriched, id: question.id };
  }
  saveQuizSession({ ...session, questions });

  if (failedCount > 0) {
    markLearningTaskFailed(
      taskId,
      `${questions.length - failedCount}/${questions.length} questions ready — ${failedCount} still missing assets. Click Retry to try again.`,
      session.id,
    );
    return;
  }
  markLearningTaskReady(taskId, { quizSessionId: session.id, questionCount: questions.length });
}

/**
 * Retry a failed task: back-fill a stashed partial session, or regenerate a
 * vocabulary/listening task from scratch when nothing was produced.
 */
export function retryLearningTask(taskId: string) {
  const task = getLearningTask(taskId);
  if (!task) {
    throw new AppError('Task not found.', 404);
  }
  if (task.status !== 'failed') {
    throw new AppError('Only failed tasks can be retried.');
  }
  if (!task.quizSessionId && task.type === 'expression') {
    throw new AppError('This task type cannot be retried.');
  }

  markLearningTaskPending(task.id);
  if (task.quizSessionId) {
    void backfillSession(task.id, task.quizSessionId);
  } else if (task.type === 'vocabulary') {
    const limit = getSettings().quizMaxQuestions.vocabulary;
    const entries = pickQuizWords(limit);
    setLearningTaskTags(task.id, entries.slice(0, 5).map((entry) => entry.text));
    void runTask(task.id, 'vocabulary_task', (report) => generateVocabularyQuestions(entries, report));
  } else {
    const limit = getSettings().quizMaxQuestions.listening;
    const groupIds = task.groupIds?.length ? task.groupIds : (task.groupId ? [task.groupId] : undefined);
    void runTask(task.id, 'listening_task', (report) => generateListeningQuestions(groupIds, limit, report));
  }
  return getLearningTask(task.id);
}
