import { mistakeRepository } from '../db/repositories.js';
import { ensureListeningMaskedSentence } from './fillBlankService.js';
import { getOrCreateSentenceImage } from './imageService.js';
import { createQuizSession } from './quizService.js';
import type { MistakeEntry, QuizBlank, QuizQuestion, QuizSession } from '../types/models.js';
import { createId } from '../utils/id.js';
import { escapeRegExp, normalizeKey, nowIso } from '../utils/text.js';

const REVIEW_SIZE = 10;

type MistakeKey = Pick<MistakeEntry, 'type' | 'word' | 'sentence' | 'answer'>;

function sameMistake(a: MistakeKey, b: MistakeKey) {
  return a.type === b.type
    && a.word.toLowerCase() === b.word.toLowerCase()
    && a.answer.toLowerCase() === b.answer.toLowerCase()
    && a.sentence.trim() === b.sentence.trim();
}

export function listMistakes() {
  return mistakeRepository.list();
}

/**
 * Fallback parser when a listening answer was submitted without per-blank
 * inputs: align `response` against the fixed literal segments around `blanks`.
 */
function parseBlankResponsesFromSentence(sentence: string, blanks: QuizBlank[], response: string): string[] | null {
  let cursor = 0;
  let pattern = '^';
  for (const blank of blanks) {
    const literal = sentence.slice(cursor, blank.start);
    pattern += escapeRegExp(literal).replace(/\s+/g, '\\s+');
    pattern += '(.*?)';
    cursor = blank.end;
  }
  const tail = sentence.slice(cursor);
  pattern += `${escapeRegExp(tail).replace(/\s+/g, '\\s+')}$`;

  const match = response.trim().match(new RegExp(pattern, 'i'));
  return match ? match.slice(1) : null;
}

/**
 * For inline listening questions (精听填词), narrow `blanks` to only the words
 * the learner missed in this attempt so the mistake review only blanks those.
 */
function extractMissedBlanks(
  question: QuizQuestion,
  answer: QuizSession['answers'][number],
): QuizBlank[] | undefined {
  if (question.type !== 'listening' || !question.blanks?.length) {
    return question.blanks;
  }

  const sorted = question.blanks.slice().sort((a, b) => a.start - b.start);
  const inputs = answer.blankAnswers && answer.blankAnswers.length === sorted.length
    ? answer.blankAnswers
    : parseBlankResponsesFromSentence(question.sentence, sorted, answer.response);

  if (!inputs) {
    return sorted;
  }

  const missed = sorted.filter((blank, index) => normalizeKey(inputs[index] ?? '') !== normalizeKey(blank.answer));
  return missed.length > 0 ? missed : sorted;
}

/** Record every wrong answer of a finished session (deduplicated by content). */
export function recordMistakes(session: QuizSession) {
  const existing = mistakeRepository.list();

  for (const answer of session.answers) {
    const question = session.questions.find((item) => item.id === answer.questionId);
    if (answer.isCorrect || !question) {
      continue;
    }

    const now = nowIso();
    const blanks = extractMissedBlanks(question, answer);
    const draft = {
      type: question.type,
      word: question.word,
      sentence: question.sentence,
      answer: question.answer,
      ttsText: question.ttsText,
      audioUrl: question.audioUrl,
      imageUrl: question.imageUrl,
      blanks,
    };

    const matchedIndex = existing.findIndex((item) => sameMistake(item, draft));
    if (matchedIndex >= 0) {
      const matched = existing[matchedIndex];
      const updated: MistakeEntry = {
        ...matched,
        ...(blanks ? { blanks } : {}),
        updatedAt: now,
      };
      mistakeRepository.save(updated);
      existing[matchedIndex] = updated;
      continue;
    }

    const entry: MistakeEntry = { id: createId('mistake'), createdAt: now, updatedAt: now, ...draft };
    mistakeRepository.save(entry);
    existing.push(entry);
  }
}

/** Drop the mistake a question produced (an appeal flipped it to correct). */
export function forgetMistakeFor(question: QuizQuestion) {
  for (const item of mistakeRepository.list()) {
    if (sameMistake(item, question)) {
      mistakeRepository.remove(item.id);
    }
  }
}

/** A finished review removes every mistake that was answered correctly. */
export function clearSolvedMistakes(session: QuizSession) {
  if (session.sourceType !== 'mistake_review') {
    return;
  }

  for (const answer of session.answers) {
    const mistakeId = answer.isCorrect
      ? session.questions.find((question) => question.id === answer.questionId)?.mistakeId
      : undefined;
    if (mistakeId) {
      mistakeRepository.remove(mistakeId);
    }
  }
}

async function toReviewQuestion(entry: MistakeEntry): Promise<QuizQuestion> {
  const question: QuizQuestion = {
    id: createId('question'),
    type: entry.type,
    word: entry.word,
    sentence: entry.sentence,
    answer: entry.answer,
    ttsText: entry.ttsText,
    audioUrl: entry.audioUrl,
    imageUrl: entry.imageUrl,
    blanks: entry.blanks,
    mistakeId: entry.id,
  };

  if (entry.type === 'fill_blank' && !entry.audioUrl) {
    try {
      const { imageUrl } = await getOrCreateSentenceImage(entry.sentence, { word: entry.word });
      question.imageUrl = imageUrl;
      if (imageUrl !== entry.imageUrl) {
        mistakeRepository.save({ ...entry, imageUrl, updatedAt: nowIso() });
      }
    } catch {
      // Best-effort: the question stays usable without an illustration.
    }
  }

  // Vocabulary listening mistakes may store the lemma ("hand out") instead of
  // the form the sentence uses ("handed out"): re-blank the sentence so the
  // review has a blank and grades against what the learner hears. Listening-
  // task mistakes keep their inline `blanks`.
  if (entry.type === 'listening' && !entry.blanks?.length) {
    const normalized = await ensureListeningMaskedSentence({ ...question, type: 'listening' });
    if (normalized.maskedSentence !== normalized.sentence) {
      if (normalized.answer !== entry.answer) {
        mistakeRepository.save({ ...entry, answer: normalized.answer, updatedAt: nowIso() });
      }
      return { ...question, ...normalized, id: question.id, mistakeId: entry.id, blanks: undefined };
    }
  }

  return question;
}

/** Quiz session over the most recent mistakes, or null when there are none. */
export async function createMistakeReviewSession() {
  const mistakes = mistakeRepository.list().slice(0, REVIEW_SIZE);
  if (mistakes.length === 0) {
    return null;
  }

  return createQuizSession(await Promise.all(mistakes.map(toReviewQuestion)), 'mistake_review');
}
