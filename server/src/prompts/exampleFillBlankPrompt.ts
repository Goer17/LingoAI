interface ExampleFillBlankItem {
  word: string;
  sentence: string;
  /** Formatted gloss (part of speech + English/Chinese meaning) of the single
   *  meaning this example sentence belongs to. */
  meaningText?: string;
}

/**
 * Extract the fill-in-the-blank payload from the learner's OWN example
 * sentence — never invent a new sentence. The server has already picked one
 * meaning at random and uses its example VERBATIM as the question sentence;
 * this step only figures out how to blank it out:
 *
 * - Contiguous words/phrases use a single [BLANK].
 * - Split/separable phrases (e.g. "hold someone accountable" in "Voters want to
 *   hold elected officials accountable.") keep the variable filler words visible
 *   and emit multiple [BLANK] tokens + `blankAnswers` in left-to-right order.
 */
export function createExampleFillBlankPrompt(items: ExampleFillBlankItem[]) {
  return [
    'You are preparing fill-in-the-blank questions from the learner\'s own example sentences.',
    'Return only valid JSON with no markdown and no explanation.',
    'For each item below, the example sentence uses the target word or phrase in its surface form (it may be inflected: e.g. "went" for "go", "held" for "hold").',
    'Rules:',
    '1) maskedSentence must be the sentence copied VERBATIM (no other changes, keep punctuation and capitalization) with [BLANK] replacing ONLY the target word/phrase parts.',
    '2) Contiguous word/phrase: use ONE [BLANK]. Set answer to the exact surface form and blankAnswers to [answer].',
    '   Example: Target "resilient", Sentence "She remained resilient under pressure." -> {"answer":"resilient","maskedSentence":"She remained [BLANK] under pressure.","blankAnswers":["resilient"]}',
    '3) Split / separable phrase (for example when the target has placeholders like someone, something, one\'s, someone\'s, sb, sth, or a phrasal verb split by an object):',
    '   - NEVER blank out the intervening object/possessive/filler words (e.g. "elected officials", "his", "the offer") — keep those visible so the learner does not have to guess arbitrary nouns!',
    '   - Replace ONLY the target phrase segments with multiple [BLANK] tokens.',
    '   - Set blankAnswers to the exact hidden surface segments from the sentence in left-to-right order.',
    '   - Set answer to blankAnswers joined by " ... ".',
    '   Example 1: Target "hold someone accountable", Sentence "Voters want to hold elected officials accountable." -> {"answer":"hold ... accountable","maskedSentence":"Voters want to [BLANK] elected officials [BLANK].","blankAnswers":["hold","accountable"]}',
    '   Example 2: Target "further someone\'s studies", Sentence "He moved abroad to further his studies." -> {"answer":"further ... studies","maskedSentence":"He moved abroad to [BLANK] his [BLANK].","blankAnswers":["further","studies"]}',
    '4) Every item in blankAnswers must match the exact text replaced at its corresponding [BLANK], so replacing each [BLANK] in order rebuilds the exact original sentence.',
    'Output exactly one question per item, in the same order as provided.',
    'JSON schema:',
    '{"questions":[{"answer":"...","maskedSentence":"... [BLANK] ...","blankAnswers":["..."]}]}',
    'Items:',
    ...items.map((item) => {
      const lines = [
        `Target word or phrase: "${item.word.trim()}"`,
        ...(item.meaningText?.trim() ? [item.meaningText.trim()] : []),
        `Example sentence (use VERBATIM for maskedSentence): "${item.sentence.trim()}"`,
      ];
      return lines.join('\n');
    }),
  ].join('\n');
}
