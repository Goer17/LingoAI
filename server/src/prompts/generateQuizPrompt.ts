import type { VocabularyEntry } from '../types/models.js';

export function createGenerateQuizPrompt(entries: VocabularyEntry[]) {
  return [
    'You are generating an English vocabulary quiz.',
    'Return only valid JSON with no markdown and no explanation.',
    'Create exactly one question per vocabulary item in the same order as provided.',
    'Mix question types between fill_blank and listening when possible.',
    'For fill_blank:',
    '1) sentence must naturally use the target word/phrase.',
    '2) For a contiguous word/phrase, maskedSentence replaces it with ONE [BLANK] and answer is the surface form used in the sentence.',
    '3) For a split/separable phrase (e.g. "hold someone accountable" -> "Voters want to hold elected officials accountable."), keep the intervening filler words visible, use multiple [BLANK] tokens ("Voters want to [BLANK] elected officials [BLANK]."), set blankAnswers to the hidden parts in order (["hold","accountable"]), and set answer to them joined by " ... " ("hold ... accountable").',
    '4) answerVariants must be acceptable forms of the SAME target word/phrase only (e.g., tense/number), including answer itself.',
    '5) candidates must be 4-8 options, and every option must still be a form of the SAME target word/phrase only.',
    'For listening: sentence must naturally use the target word in a common way. answer must be the EXACT surface form of the target word as it appears in the sentence (copy it verbatim from the sentence, including any inflection — e.g. "handed out" for the vocabulary word "hand out"). ttsText should match the sentence.',
    'maskedSentence is for fill_blank questions ONLY — listening questions must omit it entirely (never send an empty string).',
    'candidates and answerVariants are for fill_blank ONLY — omit them for listening questions.',
    'Never output a field with an empty string or an empty array. If a field does not apply to a question, omit it.',
    'Output exactly one question per vocabulary item, in the same order as provided.',
    'JSON schema:',
    '{"questions":[{"type":"fill_blank|listening","word":"...","sentence":"...","maskedSentence":"... [BLANK] ...","answer":"...","blankAnswers":["optional for split phrases"],"answerVariants":["..."],"candidates":["..."],"ttsText":"optional"}]}',
    `Vocabulary items: ${JSON.stringify(entries.map((entry) => ({
      text: entry.text,
      type: entry.type,
      familiarity: entry.familiarity,
      meanings: entry.meanings,
    })))} `,
  ].join('\n');
}
