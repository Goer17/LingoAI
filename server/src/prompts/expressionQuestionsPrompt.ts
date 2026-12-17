import type { ExpressionRound, WritingTopic } from '../types/models.js';

interface ExpressionQuestionsInput {
  notes: Array<Pick<WritingTopic, 'title' | 'kind' | 'note'>>;
  history: ExpressionRound[];
  count: number;
}

function describeHistory(rounds: ExpressionRound[]) {
  const lines = rounds.flatMap((round) => round.questions.map((question) => {
    const verdict = question.isCorrect === true ? 'correct' : question.isCorrect === false ? 'wrong' : 'unanswered';
    return `- [${verdict}] ${question.chinese} -> ${question.reference}`;
  }));

  return lines.length ? lines.join('\n') : '- (no previous drills yet)';
}

/**
 * Chinese → English translation drills built from the learner's own notes.
 * The recent-round log lets the model avoid repeats and re-drill what the
 * learner got wrong before.
 */
export function createExpressionQuestionsPrompt({ notes, history, count }: ExpressionQuestionsInput) {
  const noteBlocks = notes
    .map((note) => {
      const cleaned = note.note.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim();
      return `### ${note.title} (${note.kind})\n${cleaned || '(empty note)'}`;
    })
    .join('\n\n');

  const hasGrammar = notes.some((note) => note.kind === 'grammar');
  const sourceRule = hasGrammar
    ? '- You may draw directly from examples in the notes, modify or adapt them, or invent fresh everyday example sentences of your own to practice the grammar points in the notes. Keep any extra vocabulary simple and everyday — do not introduce difficult, rare, or advanced words outside the notes.'
    : '- You may draw directly from sentences or expressions in the notes, modify or adapt them into new contexts, or write natural new sentences centered on the expressions and collocations in the notes. Keep any supporting vocabulary simple and everyday — do not introduce difficult, rare, or advanced words outside the notes.';

  // Two notes (the daily grammar + topic pick) get half the questions each; the
  // items stay single-note so nothing has to combine both subjects at once.
  const split = notes.length > 1
    ? Math.ceil(count / notes.length)
    : count;
  const splitRule = notes.length > 1
    ? [
        `- Split the set across the notes: about ${split} items from "${notes[0].title}" and about ${count - split} from "${notes[1].title}". Fill any shortfall from the other note.`,
        '- Each item must come from ONE note only. Never write a sentence that needs two different notes at the same time, and do not blend topics inside one sentence.',
      ]
    : [];

  return [
    'You write Chinese → English translation drills for one English learner, based on the learner\'s own notes.',
    '',
    '## Task',
    `Produce exactly ${count} items.`,
    'Each item is one concise Chinese sentence the learner must translate into English, plus one reference English translation.',
    ...(notes.length > 1 ? ['', '## Split', ...splitRule] : []),
    '',
    '## Rules',
    sourceRule,
    '- Keep each Chinese sentence concise and natural (roughly 8-22 Chinese characters, one clear idea — do not write long, winding, multi-clause sentences). It must read like natural everyday Chinese, not a word-for-word calque of the English.',
    '- Every sentence must be logical, coherent, and make real-world sense. Never write awkward, nonsensical, or forced sentences just to fit an expression or grammar rule.',
    '- The reference translation must be grammatically correct, concise, and idiomatic everyday English.',
    '- Prefer material the learner has not been drilled on recently. Do not repeat items in the recent-drill log.',
    '- Items marked wrong in the log are the learner\'s weak spots: re-test the same expression or grammar point with a fresh, logical sentence.',
    '- Never output duplicates within the set.',
    '',
    '## Output',
    'Return JSON only, no prose:',
    '{"questions":[{"chinese":"中文句子","reference":"Reference English translation."}]}',
    '',
    '## The learner\'s notes',
    noteBlocks,
    '',
    '## Recent drills for these notes (most recent last)',
    describeHistory(history),
  ].join('\n');
}
