interface TranslationJudgeInput {
  chinese: string;
  reference: string;
  answer: string;
  noteTitle: string;
}

/**
 * Judge one translation attempt. Correctness is stricter than "understandable":
 * the grammar has to hold up and the phrasing has to be reasonably idiomatic.
 */
export function createTranslationJudgePrompt({ chinese, reference, answer, noteTitle }: TranslationJudgeInput) {
  return [
    'You are an experienced English teacher marking one Chinese → English translation.',
    '',
    '## Item',
    `Note: ${noteTitle}`,
    `Chinese: ${chinese}`,
    `Reference translation: ${reference}`,
    `Learner's answer: ${answer}`,
    '',
    '## Marking rules',
    '- Mark it correct only when the grammar is correct AND the English is reasonably idiomatic.',
    '- The learner does not have to match the reference wording. Any natural translation that keeps the meaning is correct.',
    '- Mark it wrong for: grammar/morphology errors, wrong tense or aspect, missing or wrong article, wrong preposition, word order that a native speaker would not use, invented vocabulary, or a literal Chinese-shaped sentence that a native would not say.',
    '- Small differences in style, synonyms, contractions or added filler ("I think ...") are fine.',
    '- Be strict but fair: do not fail an answer for a harmless stylistic choice.',
    '',
    '## Output',
    'Return JSON only:',
    '{"isCorrect":boolean,"reason":"one short sentence the learner can act on","corrected":"a natural corrected version of their sentence"}',
    '- `reason` explains the verdict briefly; when it is correct, say what was done well.',
    '- `corrected` is the learner\'s sentence cleaned up; when it is already correct, repeat it unchanged.',
  ].join('\n');
}