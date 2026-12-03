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
    .map((note) => `### ${note.title} (${note.kind})\n${note.note.trim() || '(empty note)'}`)
    .join('\n\n');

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
    'You write Chinese → English translation drills for one English learner, using only the learner\'s own notes.',
    '',
    '## Task',
    `Produce exactly ${count} items.`,
    'Each item is one Chinese sentence the learner must translate into English, plus one reference English translation.',
    ...(notes.length > 1 ? ['', '## Split', ...splitRule] : []),
    '',
    '## Rules',
    '- Every sentence must be answerable with the vocabulary, collocations and grammar found in the notes below. Do not introduce unrelated topics.',
    '- The Chinese side must read like natural Chinese, not a word-for-word calque of the English.',
    '- The reference translation must be grammatically correct and idiomatic everyday English. Vary sentence length and structure.',
    '- Prefer material the learner has not been drilled on. Do not repeat or lightly reword any item in the recent-drill log.',
    '- Items marked wrong in the log are the learner\'s weak spots: re-test the same construction with a genuinely new sentence.',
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