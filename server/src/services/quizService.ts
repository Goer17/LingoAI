import { quizAliasRepository, quizRepository } from '../db/repositories.js';
import type { QuizQuestion, QuizSession, QuizSourceType } from '../types/models.js';
import { createId } from '../utils/id.js';
import { normalizeKey } from '../utils/text.js';

export function createQuizSession(questions: QuizQuestion[], sourceType: QuizSourceType, extra: Partial<QuizSession> = {}) {
  const session: QuizSession = {
    id: createId('quiz'),
    createdAt: new Date().toISOString(),
    questions,
    currentIndex: 0,
    sourceType,
    answers: [],
    completed: false,
    ...extra,
  };

  quizRepository.save(session);
  return session;
}

export function getQuizSession(id: string) {
  return quizRepository.getById(id);
}

export function saveQuizSession(session: QuizSession) {
  quizRepository.save(session);
  return session;
}

/** Apply `update` to one question of a stored session and persist it. */
export function updateQuizQuestion(session: QuizSession, questionId: string, update: (question: QuizQuestion) => QuizQuestion) {
  return saveQuizSession({
    ...session,
    questions: session.questions.map((question) => (question.id === questionId ? update(question) : question)),
  });
}

/**
 * Content key so an answer accepted in one quiz applies to the same question
 * in later quizzes (question ids change every session).
 */
function answerKey(question: Pick<QuizQuestion, 'type' | 'word' | 'sentence' | 'answer'>) {
  return [question.type, question.word, question.sentence, question.answer].map(normalizeKey).join('\u0000');
}

/**
 * Accept `response` for this question from now on: stored as an alias for
 * future quizzes and added to the current question's variants.
 */
export function acceptAnswerVariant(session: QuizSession, question: QuizQuestion, response: string) {
  const normalized = normalizeKey(response);
  if (!normalized) {
    return session;
  }

  quizAliasRepository.add(answerKey(question), response.trim(), normalized);
  const known = [question.answer, ...(question.answerVariants ?? [])].map(normalizeKey);
  if (known.includes(normalized)) {
    return session;
  }
  return updateQuizQuestion(session, question.id, (item) => ({
    ...item,
    answerVariants: [...(item.answerVariants ?? []), response.trim()],
  }));
}

export interface AnswerVerdict {
  isCorrect: boolean;
  reason?: string;
  corrected?: string;
}

/**
 * Record an answer. Without a `verdict` (translation questions bring the
 * model's) the response is compared with the answer, its variants and the
 * aliases learned from earlier appeals. Re-answering is ignored.
 */
export function recordAnswer(
  session: QuizSession,
  question: QuizQuestion,
  response: string,
  verdict?: AnswerVerdict,
  blankAnswers?: string[],
) {
  if (session.answers.some((item) => item.questionId === question.id)) {
    return session;
  }

  const accepted = new Set([
    question.answer,
    ...(question.answerVariants ?? []),
    ...quizAliasRepository.listForQuestion(answerKey(question)),
  ].map(normalizeKey));
  const isCorrect = verdict?.isCorrect ?? accepted.has(normalizeKey(response));

  const answers = [
    ...session.answers,
    {
      questionId: question.id,
      response,
      isCorrect,
      ...(blankAnswers && blankAnswers.length > 0 ? { blankAnswers } : {}),
      ...(verdict?.reason ? { reason: verdict.reason } : {}),
      ...(verdict?.corrected ? { corrected: verdict.corrected } : {}),
    },
  ];

  return saveQuizSession({
    ...session,
    answers,
    currentIndex: Math.min(Math.max(session.currentIndex + 1, answers.length), session.questions.length),
    completed: answers.length >= session.questions.length,
  });
}

/** Record the familiarity delta already applied for one answer. */
export function setAnswerFamiliarityDelta(session: QuizSession, questionId: string, familiarityDelta: number) {
  return saveQuizSession({
    ...session,
    answers: session.answers.map((item) => (
      item.questionId === questionId ? { ...item, familiarityDelta } : item
    )),
  });
}

/** Flip a submitted answer to correct after a successful appeal. */
export function markAnswerCorrect(session: QuizSession, questionId: string) {
  return saveQuizSession({
    ...session,
    answers: session.answers.map((item) => (item.questionId === questionId ? { ...item, isCorrect: true } : item)),
  });
}
