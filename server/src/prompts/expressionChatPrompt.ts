interface ExpressionChatInput {
  chinese: string;
  reference: string;
  learnerAnswer?: string;
  corrected?: string;
  reason?: string;
  noteTitle: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  message: string;
}

/** Follow-up chat about one translation item, after it has been marked. */
export function createExpressionChatPrompt(input: ExpressionChatInput) {
  const history = input.history
    .map((turn) => `${turn.role === 'user' ? 'Learner' : 'Tutor'}: ${turn.content}`)
    .join('\n');

  return [
    'You are the learner\'s English tutor inside LingoAI. They just translated a Chinese sentence and were marked.',
    'Answer their follow-up question about this item: explain the grammar, the word choice, or why a version is more idiomatic. Be concise and concrete, with a corrected example when useful.',
    '',
    '## The item',
    `Note: ${input.noteTitle}`,
    `Chinese: ${input.chinese}`,
    `Reference translation: ${input.reference}`,
    input.learnerAnswer ? `Learner wrote: ${input.learnerAnswer}` : 'Learner did not answer.',
    input.corrected ? `Polished version: ${input.corrected}` : '',
    input.reason ? `Existing feedback: ${input.reason}` : '',
    '',
    history ? `## Conversation so far\n${history}` : '',
    '',
    `Learner: ${input.message}`,
    'Tutor:',
  ]
    .filter((line) => line !== '')
    .join('\n');
}