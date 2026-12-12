import { createQuizAppealPrompt } from '../prompts/quizAppealPrompt.js';
import { createQuizQuestionChatPrompt } from '../prompts/quizQuestionChatPrompt.js';
import { createTranslationJudgePrompt } from '../prompts/expressionJudgePrompt.js';
import type { QuizQuestion, QuizSession } from '../types/models.js';
import { AppError, found } from '../utils/http.js';
import { judgeQuizAppeal, judgeTranslation, streamChat } from './ai/llm.js';
import { applyExpressionAnswer, completeExpressionSession } from './expressionPracticeService.js';
import { getImageDataUrl, getOrCreateSentenceImage } from './imageService.js';
import { applyListeningResults } from './listeningService.js';
import { clearSolvedMistakes, forgetMistakeFor, recordMistakes } from './mistakeService.js';
import {
  acceptAnswerVariant,
  getQuizSession,
  markAnswerCorrect,
  recordAnswer,
  updateQuizQuestion,
  type AnswerVerdict,
} from './quizService.js';
import { removeLearningTaskBySessionId } from './taskService.js';
import { applyWordResults } from './vocabularyService.js';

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

function answeredQuestions(session: QuizSession, correct: boolean): QuizQuestion[] {
  return session.answers
    .filter((answer) => answer.isCorrect === correct)
    .map((answer) => session.questions.find((question) => question.id === answer.questionId))
    .filter((question): question is QuizQuestion => Boolean(question));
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

  const results = session.answers.flatMap((answer) => {
    const question = session.questions.find((item) => item.id === answer.questionId);
    return question ? [{ question, isCorrect: answer.isCorrect }] : [];
  });

  switch (session.sourceType) {
    case 'vocabulary_task':
      return { vocabulary: applyWordResults(results.map(({ question, isCorrect }) => ({ word: question.word, isCorrect }))) };
    case 'listening_task':
      return { listening: applyListeningResults(results.map(({ question, isCorrect }) => ({ sentence: question.sentence, isCorrect }))) };
    case 'expression_task':
      completeExpressionSession(session);
      return {};
    case 'mistake_review': {
      // Reviews only reward: solved items gain one familiarity point.
      const solved = answeredQuestions(session, true);
      return {
        vocabulary: applyWordResults(solved.filter((q) => q.type === 'fill_blank').map((q) => ({ word: q.word, isCorrect: true })), true),
        listening: applyListeningResults(solved.filter((q) => q.type === 'listening').map((q) => ({ sentence: q.sentence, isCorrect: true })), true),
      };
    }
    default:
      return {};
  }
}

/** Grade and store one answer; translation answers are judged by the model. */
export async function answerQuestion(sessionId: string, questionId: string, response: string) {
  const { session, question } = loadQuestion(sessionId, questionId);

  let verdict: AnswerVerdict | undefined;
  if (question.type === 'translation') {
    const judged = await judgeTranslation(createTranslationJudgePrompt({
      chinese: question.sentence,
      reference: question.answer,
      answer: response,
    }));
    verdict = { isCorrect: judged.isCorrect, reason: judged.reason, corrected: judged.corrected };
  }

  const alreadyAnswered = session.answers.some((item) => item.questionId === question.id);
  const wasCompleted = session.completed;
  const updated = recordAnswer(session, question, response, verdict);
  if (!alreadyAnswered && session.sourceType === 'expression_task') {
    const recorded = updated.answers.find((item) => item.questionId === question.id);
    if (recorded) {
      applyExpressionAnswer(updated, question, recorded.isCorrect);
    }
  }
  const notebook = updated.completed && !wasCompleted ? completeSession(updated) : {};
  return { session: updated, ...notebook };
}

/**
 * Learner appeal: the model re-judges a submitted answer (looking at the
 * illustration when there is one). An accepted answer is remembered for
 * future quizzes and the grade flips to correct.
 */
export async function appealAnswer(sessionId: string, questionId: string) {
  const { session, question, answer } = loadAnswered(sessionId, questionId);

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
    getImageDataUrl(question.imageUrl),
  );

  let updated = session;
  if (verdict.acceptable) {
    updated = acceptAnswerVariant(session, question, answer.response);
    if (!answer.isCorrect) {
      updated = markAnswerCorrect(updated, question.id);
    }
    if (updated.completed) {
      forgetMistakeFor(question);
      clearSolvedMistakes(updated);
    }
  }

  return { accepted: verdict.acceptable, reason: verdict.reason, session: updated };
}

/** Generate a new illustration for one fill-in-the-blank question. */
export async function regenerateQuestionImage(sessionId: string, questionId: string) {
  const { session, question } = loadQuestion(sessionId, questionId);
  if (question.type !== 'fill_blank') {
    throw new AppError('Only fill-in-the-blank questions have images.');
  }

  const { imageUrl } = await getOrCreateSentenceImage(question.sentence, { word: question.word, force: true });
  return { imageUrl, session: updateQuizQuestion(session, question.id, (item) => ({ ...item, imageUrl })) };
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
