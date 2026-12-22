import { createQuizAppealPrompt } from '../prompts/quizAppealPrompt.js';
import { createQuizQuestionChatPrompt } from '../prompts/quizQuestionChatPrompt.js';
import { createTranslationJudgePrompt } from '../prompts/expressionJudgePrompt.js';
import type { FamiliarityChange, ListeningEntry, QuizSession, VocabularyEntry } from '../types/models.js';
import { AppError, found } from '../utils/http.js';
import { judgeQuizAppeal, judgeTranslation, streamChat } from './ai/llm.js';
import { applyExpressionAnswer, completeExpressionSession } from './expressionPracticeService.js';
import { getImageDataUrl, getOrCreateSentenceImage } from './imageService.js';
import {
  adjustListeningFamiliarity,
  applyListeningResult,
  applyListeningResults,
} from './listeningService.js';
import { clearSolvedMistakes, forgetMistakeFor, recordMistakes } from './mistakeService.js';
import {
  acceptAnswerVariant,
  getQuizSession,
  markAnswerCorrect,
  recordAnswer,
  setAnswerFamiliarityDelta,
  updateQuizQuestion,
  type AnswerVerdict,
} from './quizService.js';
import { removeLearningTaskBySessionId } from './taskService.js';
import {
  adjustWordFamiliarity,
  applyWordResult,
  applyWordResults,
} from './vocabularyService.js';

function loadQuestion(sessionId: string, questionId: string) {
  const session = found(getQuizSession(sessionId), 'Quiz session not found.');
  const question = found(session.questions.find((item) => item.id === questionId), 'Question not found.');
  return { session, question };
}

function loadAnswered(sessionId: string, questionId: string) {
  const { session, question } = loadQuestion(sessionId, questionId);
  const answer = found(session.answers.find((item) => item.questionId === questionId), 'Answered question not found.');
  return { session, question, answer };
}

/**
 * Side effects of a finished session: the producing task is consumed,
 * mistakes are recorded/cleared and familiarity moves. Returns refreshed
 * notebook lists so the client can update without a refetch.
 */
function completeSession(session: QuizSession) {
  removeLearningTaskBySessionId(session.id);
  recordMistakes(session);
  clearSolvedMistakes(session);

  // Familiarity updates per-question when each answer is submitted; only apply
  // legacy answers that lack `familiarityDelta` (from sessions started earlier).
  const unapplied = session.answers.flatMap((answer) => {
    if (answer.familiarityDelta !== undefined) {
      return [];
    }
    const question = session.questions.find((item) => item.id === answer.questionId);
    return question ? [{ question, isCorrect: answer.isCorrect }] : [];
  });

  switch (session.sourceType) {
    case 'vocabulary_task':
      return { vocabulary: applyWordResults(unapplied.map(({ question, isCorrect }) => ({ word: question.word, isCorrect }))) };
    case 'listening_task':
      return { listening: applyListeningResults(unapplied.map(({ question, isCorrect }) => ({ sentence: question.sentence, isCorrect }))) };
    case 'expression_task':
      completeExpressionSession(session);
      return {};
    case 'mistake_review':
      // Mistake review never changes vocabulary/listening familiarity.
      return {};
    default:
      return {};
  }
}

/** Grade and store one answer; translation answers are judged by the model. */
export async function answerQuestion(
  sessionId: string,
  questionId: string,
  response: string,
  blankAnswers?: string[],
) {
  const initial = loadQuestion(sessionId, questionId);

  let verdict: AnswerVerdict | undefined;
  if (initial.question.type === 'translation') {
    const judged = await judgeTranslation(createTranslationJudgePrompt({
      chinese: initial.question.sentence,
      reference: initial.question.answer,
      answer: response,
    }));
    verdict = { isCorrect: judged.isCorrect, reason: judged.reason, corrected: judged.corrected };
  }

  // Re-load after any async call so concurrent updates (e.g. image regen / appeal)
  // are never overwritten with a stale session snapshot.
  const { session, question } = loadQuestion(sessionId, questionId);
  const alreadyAnswered = session.answers.some((item) => item.questionId === question.id);
  const wasCompleted = session.completed;
  let updated = recordAnswer(session, question, response, verdict, blankAnswers);

  let updatedWord: VocabularyEntry | undefined;
  let updatedListening: ListeningEntry | undefined;
  let familiarityChange: FamiliarityChange | undefined;

  if (!alreadyAnswered) {
    const recorded = updated.answers.find((item) => item.questionId === question.id);
    if (recorded) {
      if (session.sourceType === 'expression_task') {
        applyExpressionAnswer(updated, question, recorded.isCorrect);
      } else if (session.sourceType === 'vocabulary_task') {
        const applied = applyWordResult(question.word, recorded.isCorrect);
        if (applied) {
          updatedWord = applied.entry;
          familiarityChange = applied.change;
          updated = setAnswerFamiliarityDelta(updated, question.id, applied.change.delta);
        }
      } else if (session.sourceType === 'listening_task') {
        const applied = applyListeningResult(question.sentence, recorded.isCorrect);
        if (applied) {
          updatedListening = applied.entry;
          familiarityChange = applied.change;
          updated = setAnswerFamiliarityDelta(updated, question.id, applied.change.delta);
        }
      }
    }
  }

  const notebook = updated.completed && !wasCompleted ? completeSession(updated) : {};
  return {
    session: updated,
    ...(updatedWord ? { updatedWord } : {}),
    ...(updatedListening ? { updatedListening } : {}),
    ...(familiarityChange ? { familiarityChange } : {}),
    ...notebook,
  };
}

/**
 * Learner appeal: the model re-judges a submitted answer (looking at the
 * illustration when there is one). An accepted answer is remembered for
 * future quizzes and the grade flips to correct.
 */
export async function appealAnswer(sessionId: string, questionId: string) {
  const initial = loadAnswered(sessionId, questionId);

  const verdict = await judgeQuizAppeal(
    createQuizAppealPrompt({
      word: initial.question.word,
      sentence: initial.question.sentence,
      type: initial.question.type,
      answer: initial.question.answer,
      answerVariants: initial.question.answerVariants,
      userResponse: initial.answer.response,
      hasImage: Boolean(initial.question.imageUrl),
    }),
    getImageDataUrl(initial.question.imageUrl),
  );

  // Re-load after the AI judge finishes so answers submitted in the meantime
  // are preserved instead of overwritten.
  const { session, question, answer } = loadAnswered(sessionId, questionId);
  const wasIncorrect = !answer.isCorrect;

  let updated = session;
  let updatedWord: VocabularyEntry | undefined;
  let updatedListening: ListeningEntry | undefined;
  let familiarityChange: FamiliarityChange | undefined;

  if (verdict.acceptable) {
    updated = acceptAnswerVariant(session, question, answer.response);
    if (wasIncorrect) {
      updated = markAnswerCorrect(updated, question.id);
      const previousDelta = answer.familiarityDelta ?? 0;
      const correctionDelta = 1 - previousDelta;
      if (updated.sourceType === 'vocabulary_task') {
        const applied = adjustWordFamiliarity(question.word, correctionDelta);
        if (applied) {
          updatedWord = applied.entry;
          familiarityChange = applied.change;
          updated = setAnswerFamiliarityDelta(updated, question.id, 1);
        }
      } else if (updated.sourceType === 'listening_task') {
        const applied = adjustListeningFamiliarity(question.sentence, correctionDelta);
        if (applied) {
          updatedListening = applied.entry;
          familiarityChange = applied.change;
          updated = setAnswerFamiliarityDelta(updated, question.id, 1);
        }
      }
    }
    if (updated.completed) {
      forgetMistakeFor(question);
      clearSolvedMistakes(updated);
    }
  }

  return {
    accepted: verdict.acceptable,
    reason: verdict.reason,
    session: updated,
    ...(updatedWord ? { updatedWord } : {}),
    ...(updatedListening ? { updatedListening } : {}),
    ...(familiarityChange ? { familiarityChange } : {}),
  };
}

/** Generate a new illustration for one fill-in-the-blank question. */
export async function regenerateQuestionImage(sessionId: string, questionId: string) {
  const { question } = loadQuestion(sessionId, questionId);
  if (question.type !== 'fill_blank') {
    throw new AppError('Only fill-in-the-blank questions have images.');
  }

  const { imageUrl } = await getOrCreateSentenceImage(question.sentence, { word: question.word, force: true });
  // Re-load the latest session after image generation so subsequent answers are never wiped out.
  const { session: latest } = loadQuestion(sessionId, questionId);
  return { imageUrl, session: updateQuizQuestion(latest, question.id, (item) => ({ ...item, imageUrl })) };
}

/** Tutor chat about an answered question (history lives in the client). */
export function streamQuestionChat(
  sessionId: string,
  questionId: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  message: string,
  onDelta: (chunk: string) => void,
) {
  const { question, answer } = loadAnswered(sessionId, questionId);
  const prompt = createQuizQuestionChatPrompt(
    {
      word: question.word,
      sentence: question.sentence,
      type: question.type,
      answer: question.answer,
      userResponse: answer.response,
      isCorrect: answer.isCorrect,
    },
    history,
    message,
  );
  return streamChat(prompt, onDelta);
}
