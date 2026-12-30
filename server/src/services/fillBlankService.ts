import { createRepairFillBlankPrompt } from '../prompts/repairFillBlankPrompt.js';
import { generateFillBlankRepair } from './ai/llm.js';
import type { QuizBlank, QuizDraftQuestion } from '../types/models.js';
import { collapseSpaces as normalizeSpaces, escapeRegExp } from '../utils/text.js';

/**
 * Blank placement for quiz questions. Fill-in-the-blank questions use a
 * `[BLANK]` marker in `maskedSentence`; listening questions use a run of
 * underscores. Both try cheap deterministic matches first and only then ask
 * the repair model for the exact surface form ("handed out" for "hand out").
 */

const MIN_BLANK_LENGTH = 6;
const MAX_RETRIES = 3;

function maskByExactAnswer(sentence: string, answer: string) {
  const normalizedSentence = sentence;
  const normalizedAnswer = answer.trim();
  if (!normalizedAnswer) {
    return null;
  }

  const pattern = new RegExp(escapeRegExp(normalizedAnswer), 'i');
  const matched = normalizedSentence.match(pattern);
  if (!matched || matched.index == null) {
    return null;
  }

  const mask = '_'.repeat(Math.max(MIN_BLANK_LENGTH, matched[0].length));
  const start = matched.index;
  const end = start + matched[0].length;
  return `${normalizedSentence.slice(0, start)}${mask}${normalizedSentence.slice(end)}`;
}

function buildBracketBlankSentence(sentence: string, answer: string) {
  const normalizedSentence = sentence;
  const normalizedAnswer = answer.trim();
  if (!normalizedAnswer) {
    return null;
  }

  const pattern = new RegExp(escapeRegExp(normalizedAnswer), 'i');
  const matched = normalizedSentence.match(pattern);
  if (!matched || matched.index == null) {
    return null;
  }

  const start = matched.index;
  const end = start + matched[0].length;
  return `${normalizedSentence.slice(0, start)}[BLANK]${normalizedSentence.slice(end)}`;
}

/**
 * When the LLM puts underscores directly into the sentence field (instead of
 * using a separate maskedSentence), extract the blank position from the
 * sentence and build a proper [BLANK]-style maskedSentence.
 */
function buildBracketBlankFromSentenceUnderscores(sentence: string, answer: string) {
  const underscoreMatch = sentence.match(/_{3,}/);
  if (!underscoreMatch || underscoreMatch.index == null) {
    return null;
  }

  // Verify the expected blank length roughly matches the answer length.
  const expectedLen = underscoreMatch[0].length;
  if (expectedLen < Math.max(MIN_BLANK_LENGTH, answer.length) && expectedLen < answer.length) {
    return null;
  }

  const start = underscoreMatch.index;
  const end = start + underscoreMatch[0].length;
  return `${sentence.slice(0, start)}[BLANK]${sentence.slice(end)}`;
}

function countBlankRuns(maskedSentence: string) {
  const matches = maskedSentence.match(/_{3,}/g);
  return matches ? matches.length : 0;
}

function sentenceContainsAnswer(sentence: string, answer: string) {
  const normalizedSentence = normalizeSpaces(sentence).toLowerCase();
  const normalizedAnswer = normalizeSpaces(answer).toLowerCase();
  if (!normalizedAnswer) {
    return false;
  }

  return normalizedSentence.includes(normalizedAnswer);
}

function extractRepairResult(
  sourceSentence: string,
  payload: { maskedSentence: string; answer: string },
): { maskedSentence: string; answer: string } | null {
  const maskedSentence = normalizeSpaces(payload.maskedSentence);
  const answer = normalizeSpaces(payload.answer);

  if (!maskedSentence || !answer || answer.includes('_')) {
    return null;
  }

  if (countBlankRuns(maskedSentence) !== 1) {
    return null;
  }

  if (!sentenceContainsAnswer(sourceSentence, answer)) {
    return null;
  }

  if (maskedSentence.toLowerCase().includes(answer.toLowerCase())) {
    return null;
  }

  return { maskedSentence, answer };
}

function isValidModelMaskedSentence(sentence: string, maskedSentence: string, answer: string) {
  if ((maskedSentence.match(/\[BLANK\]/g) ?? []).length !== 1) {
    return false;
  }

  const rebuilt = normalizeSpaces(maskedSentence.replace('[BLANK]', answer));
  return rebuilt.toLowerCase() === normalizeSpaces(sentence).toLowerCase();
}

function normalizeUnique(values: string[]) {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const item of values) {
    const normalized = normalizeSpaces(item);
    if (!normalized) {
      continue;
    }

    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    output.push(normalized);
  }

  return output;
}

const PLACEHOLDER_PATTERN = /(?:\s*\b(?:someone's|somebody's|one's|someone|somebody|something|sb's|sb|sth)\b\s*)+/i;

function buildMaskFromBlanks(sentence: string, blanks: QuizBlank[]) {
  const sorted = blanks.slice().sort((a, b) => a.start - b.start);
  let cursor = 0;
  let output = '';
  for (const blank of sorted) {
    output += sentence.slice(cursor, blank.start);
    output += '[BLANK]';
    cursor = blank.end;
  }
  output += sentence.slice(cursor);
  return output;
}

/**
 * Resolve a multi-[BLANK] `maskedSentence` + `blankAnswers` into exact
 * character offsets inside `sentence`. Returns null if the segments do not
 * rebuild `sentence` cleanly.
 */
export function extractMultiBlanksFromMask(
  sentence: string,
  maskedSentence: string,
  rawBlankAnswers?: string[],
  fallbackAnswer?: string,
): QuizBlank[] | null {
  const segments = maskedSentence.split('[BLANK]');
  const blankCount = segments.length - 1;
  if (blankCount < 2) {
    return null;
  }

  let answers = rawBlankAnswers?.map(normalizeSpaces).filter(Boolean);
  if (!answers || answers.length !== blankCount) {
    const splitFallback = fallbackAnswer?.split(/\s*\.\.\.\s*/).map(normalizeSpaces).filter(Boolean);
    if (splitFallback && splitFallback.length === blankCount) {
      answers = splitFallback;
    } else {
      return null;
    }
  }

  let rebuilt = segments[0];
  for (let i = 0; i < blankCount; i += 1) {
    rebuilt += answers[i] + segments[i + 1];
  }
  if (normalizeSpaces(rebuilt).toLowerCase() !== normalizeSpaces(sentence).toLowerCase()) {
    return null;
  }

  let pattern = '^';
  for (let i = 0; i < segments.length; i += 1) {
    pattern += escapeRegExp(segments[i]).replace(/\s+/g, '\\s+');
    if (i < blankCount) {
      pattern += `(${escapeRegExp(answers[i]).replace(/\s+/g, '\\s+')})`;
    }
  }
  pattern += '$';

  const match = sentence.match(new RegExp(pattern, 'id'));
  const indices = match?.indices;
  if (!match || !indices || indices.length !== blankCount + 1) {
    return null;
  }

  const blanks: QuizBlank[] = [];
  for (let i = 1; i <= blankCount; i += 1) {
    const range = indices[i];
    if (!range) {
      return null;
    }
    const [start, end] = range;
    blanks.push({ start, end, answer: sentence.slice(start, end) });
  }
  return blanks;
}

function buildPartPattern(part: string, allowInflection: boolean) {
  const words = normalizeSpaces(part).split(/\s+/);
  return words.map((word, idx) => {
    const lower = word.toLowerCase();
    if (idx === 0 && allowInflection) {
      if (lower === 'be') {
        return '(?:am|is|are|was|were|been|being|be)';
      }
      const esc = escapeRegExp(word);
      const variants = [esc, `${esc}s`, `${esc}es`, `${esc}ed`, `${esc}ing`];
      if (lower.endsWith('e') && word.length > 2) {
        const stem = escapeRegExp(word.slice(0, -1));
        variants.push(`${esc}d`, `${stem}ing`);
      } else if (lower.endsWith('y') && word.length > 2) {
        const stem = escapeRegExp(word.slice(0, -1));
        variants.push(`${stem}ies`, `${stem}ied`);
      }
      return `(?:${variants.join('|')})`;
    }
    return escapeRegExp(word);
  }).join('\\s+');
}

/**
 * Deterministic fallback for placeholder phrases like "hold someone accountable"
 * or "further someone's studies" when the LLM returned a single blank swallowing
 * the variable object/possessive words.
 */
export function trySplitPlaceholderPhrase(
  word: string,
  sentence: string,
): { blanks: QuizBlank[]; maskedSentence: string; answer: string } | null {
  if (!PLACEHOLDER_PATTERN.test(word)) {
    return null;
  }

  const parts = word
    .split(PLACEHOLDER_PATTERN)
    .map(normalizeSpaces)
    .filter(Boolean);
  if (parts.length < 2) {
    return null;
  }

  // Match each fixed phrase segment separated by 1..6 visible filler words.
  const pattern = parts
    .map((part, idx) => `\\b(${buildPartPattern(part, idx === 0)})\\b`)
    .join('\\s+\\S+(?:\\s+\\S+){0,5}?\\s+');

  const match = sentence.match(new RegExp(pattern, 'id'));
  const indices = match?.indices;
  if (!match || !indices || indices.length !== parts.length + 1) {
    return null;
  }

  const blanks: QuizBlank[] = [];
  for (let i = 1; i <= parts.length; i += 1) {
    const range = indices[i];
    if (!range) {
      return null;
    }
    const [start, end] = range;
    blanks.push({ start, end, answer: sentence.slice(start, end) });
  }

  return {
    blanks,
    maskedSentence: buildMaskFromBlanks(sentence, blanks),
    answer: blanks.map((blank) => blank.answer).join(' ... '),
  };
}

export async function ensureFillBlankMaskedSentence(question: QuizDraftQuestion): Promise<QuizDraftQuestion> {
  if (question.type !== 'fill_blank') {
    return question;
  }

  const { blankAnswers: draftBlankAnswers, ...baseQuestion } = question;
  const sentence = normalizeSpaces(baseQuestion.sentence);
  const answer = normalizeSpaces(baseQuestion.answer);

  if (baseQuestion.blanks && baseQuestion.blanks.length >= 2) {
    const sorted = baseQuestion.blanks.slice().sort((a, b) => a.start - b.start);
    const joined = sorted.map((blank) => blank.answer).join(' ... ');
    return {
      ...baseQuestion,
      sentence,
      answer: joined,
      maskedSentence: buildMaskFromBlanks(sentence, sorted),
      blanks: sorted,
      answerVariants: normalizeUnique([joined, ...(baseQuestion.answerVariants ?? [])]),
      candidates: normalizeUnique(baseQuestion.candidates ?? [joined]),
    };
  }

  const modelMask = baseQuestion.maskedSentence ? normalizeSpaces(baseQuestion.maskedSentence) : '';
  if (modelMask) {
    const multiBlanks = extractMultiBlanksFromMask(sentence, modelMask, draftBlankAnswers, answer);
    if (multiBlanks) {
      const joined = multiBlanks.map((blank) => blank.answer).join(' ... ');
      return {
        ...baseQuestion,
        sentence,
        answer: joined,
        maskedSentence: modelMask,
        blanks: multiBlanks,
        answerVariants: normalizeUnique([joined]),
        candidates: [joined],
      };
    }
  }

  // If the target phrase has a placeholder (someone / something / one's / ...)
  // and the model returned a single blank swallowing the filler words, split it.
  const deterministicSplit = trySplitPlaceholderPhrase(baseQuestion.word, sentence);
  if (deterministicSplit) {
    return {
      ...baseQuestion,
      sentence,
      answer: deterministicSplit.answer,
      maskedSentence: deterministicSplit.maskedSentence,
      blanks: deterministicSplit.blanks,
      answerVariants: [deterministicSplit.answer],
      candidates: [deterministicSplit.answer],
    };
  }

  const normalizedVariants = normalizeUnique([answer, ...(baseQuestion.answerVariants ?? [])]);
  const normalizedCandidates = normalizeUnique(baseQuestion.candidates ?? normalizedVariants);

  const candidates = normalizedCandidates.length > 0 ? normalizedCandidates : normalizedVariants;
  const withMask = (maskedSentence: string | undefined): QuizDraftQuestion => ({
    ...baseQuestion,
    sentence,
    answer,
    maskedSentence,
    answerVariants: normalizedVariants,
    candidates,
  });

  if (modelMask && isValidModelMaskedSentence(sentence, modelMask, answer)) {
    return withMask(modelMask);
  }

  // The answer appears verbatim, or the model put underscores into the
  // sentence itself, or a plain underscore mask can be built.
  const bracketBlank = buildBracketBlankSentence(sentence, answer);
  const deterministic = bracketBlank
    ?? buildBracketBlankFromSentenceUnderscores(sentence, answer)
    ?? maskByExactAnswer(sentence, answer);
  if (deterministic) {
    return withMask(deterministic);
  }

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const prompt = createRepairFillBlankPrompt({
      word: question.word,
      sentence,
      answer,
      attempt,
      maxRetries: MAX_RETRIES,
    });

    try {
      const payload = await generateFillBlankRepair(prompt);
      const extracted = extractRepairResult(sentence, payload);
      if (extracted) {
        return {
          ...question,
          sentence,
          answer: extracted.answer,
          maskedSentence: extracted.maskedSentence,
          answerVariants: normalizeUnique([extracted.answer, ...(question.answerVariants ?? [])]),
          candidates: normalizeUnique(question.candidates ?? question.answerVariants ?? [extracted.answer]),
        };
      }
    } catch {
      // Retry on model/API/parse errors.
    }
  }

  return withMask(question.maskedSentence);
}

function buildBeInflections(answer: string) {
  const normalized = normalizeSpaces(answer);
  if (!/^be\s+/i.test(normalized)) {
    return [];
  }

  const suffix = normalized.replace(/^be\s+/i, '').trim();
  if (!suffix) {
    return [];
  }

  return [
    `am ${suffix}`,
    `is ${suffix}`,
    `are ${suffix}`,
    `was ${suffix}`,
    `were ${suffix}`,
    `been ${suffix}`,
    `being ${suffix}`,
  ];
}

function ensureSingleBlankRun(maskedSentence: string) {
  const runs = maskedSentence.match(/_{6,}/g) ?? [];
  return runs.length === 1;
}

/** Candidate forms to search verbatim in the sentence: the answer, its
 *  variants, and the inflections of a leading "be" ("am ready" for "be
 *  ready"). Longest first so phrases outrank words. */
function buildListeningMaskCandidates(question: QuizDraftQuestion) {
  const base = normalizeUnique([
    question.answer,
    ...(question.answerVariants ?? []),
    ...buildBeInflections(question.answer),
  ]);
  return base.sort((a, b) => b.length - a.length);
}

/** Cheap last-resort matcher (no LLM): find the sentence word that plausibly
 *  corresponds to the answer's head token — verbatim or a common inflection
 *  (handed/hand, running/run, studies/study). Irregular forms (went/go,
 *  took/take) are the LLM repair's job, not this heuristics'. */
function maskByWordHeuristic(sentence: string, answer: string): { maskedSentence: string; surface: string } | null {
  const head = normalizeSpaces(answer).split(/\s+/)[0]?.toLowerCase();
  if (!head) {
    return null;
  }

  const words: Array<{ text: string; start: number; end: number }> = [];
  for (const match of sentence.matchAll(/[A-Za-z']+/g)) {
    if (match.index == null) {
      continue;
    }
    words.push({ text: match[0], start: match.index, end: match.index + match[0].length });
  }

  for (const word of words) {
    const w = word.text.toLowerCase();
    const matches = w === head
      || (head.length >= 3 && w.startsWith(head))
      || w === `${head}s`
      || w === `${head}es`
      || w === `${head}ed`
      || (head.endsWith('e') && w === `${head}d`)
      || (head.endsWith('y') && w === `${head.slice(0, -1)}ied`)
      || (w.endsWith('ies') && head.endsWith('y') && w.slice(0, -3) === head.slice(0, -1));
    if (!matches) {
      continue;
    }

    const mask = '_'.repeat(Math.max(MIN_BLANK_LENGTH, word.text.length));
    const maskedSentence = `${sentence.slice(0, word.start)}${mask}${sentence.slice(word.end)}`;
    return { maskedSentence, surface: word.text };
  }

  return null;
}

export async function ensureListeningMaskedSentence(question: QuizDraftQuestion): Promise<QuizDraftQuestion> {
  if (question.type !== 'listening') {
    return question;
  }

  const sentence = normalizeSpaces(question.sentence);
  const originalAnswer = normalizeSpaces(question.answer);

  if (!sentence || !originalAnswer) {
    return {
      ...question,
      sentence,
      answer: originalAnswer,
    };
  }

  // The AI occasionally emits maskedSentence for listening questions even
  // though the prompt says not to. Adopt it when its blank lines up with a
  // surface form we can identify; keep it as-is otherwise.
  if (question.maskedSentence && ensureSingleBlankRun(question.maskedSentence)) {
    const provided = normalizeSpaces(question.maskedSentence);
    const heuristic = maskByWordHeuristic(sentence, originalAnswer);
    if (heuristic && provided.replace(/_+/g, '_') === heuristic.maskedSentence.replace(/_+/g, '_')) {
      return {
        ...question,
        sentence,
        answer: heuristic.surface,
        answerVariants: normalizeUnique([originalAnswer, heuristic.surface]),
        maskedSentence: provided,
      };
    }
    return {
      ...question,
      sentence,
      answer: originalAnswer,
      maskedSentence: provided,
    };
  }

  // 1) The target appears verbatim in the sentence — done, no LLM needed.
  for (const candidate of buildListeningMaskCandidates(question)) {
    const masked = maskByExactAnswer(sentence, candidate);
    if (masked) {
      return {
        ...question,
        sentence,
        answer: candidate,
        answerVariants: normalizeUnique([originalAnswer, candidate]),
        maskedSentence: masked,
      };
    }
  }

  // 2) LLM 挖空: the repair model re-blanks the sentence and returns the exact
  //    surface form hidden by the blank ("handed out" for "hand out"). We
  //    adopt that surface form as the answer — this is what makes the graded
  //    answer actually match the sentence.
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const prompt = createRepairFillBlankPrompt({
      word: question.word,
      sentence,
      answer: originalAnswer,
      attempt,
      maxRetries: MAX_RETRIES,
    });

    try {
      const payload = await generateFillBlankRepair(prompt);
      const extracted = extractRepairResult(sentence, payload);
      if (extracted && ensureSingleBlankRun(extracted.maskedSentence)) {
        return {
          ...question,
          sentence,
          answer: extracted.answer,
          answerVariants: normalizeUnique([originalAnswer, extracted.answer]),
          maskedSentence: extracted.maskedSentence,
        };
      }
    } catch {
      // Retry on model/API/parse errors.
    }
  }

  // 3) Deterministic safety net so a flaky/unsuccessful repair never leaves
  //    the learner with a sentence that has no blank at all.
  const heuristic = maskByWordHeuristic(sentence, originalAnswer);
  if (heuristic) {
    return {
      ...question,
      sentence,
      answer: heuristic.surface,
      answerVariants: normalizeUnique([originalAnswer, heuristic.surface]),
      maskedSentence: heuristic.maskedSentence,
    };
  }

  // 4) True last resort: the target word appears nowhere (even inflected) —
  //    keep the draft so audio still works; Retry is the recovery path.
  return {
    ...question,
    sentence,
    answer: originalAnswer,
    maskedSentence: sentence,
  };
}
