/** Vocabulary words stop growing past this familiarity. One more correct
 *  answer beyond it marks the word as "known": it stays in the word list
 *  (sorted last) but is never picked for quizzes again. */
export const VOCABULARY_MAX_FAMILIARITY = 16;

/** Vocabulary words at or above this familiarity lose 1 point on a wrong answer
 *  in regular vocabulary quizzes; below it, wrong answers leave familiarity unchanged. */
export const VOCABULARY_DECAY_THRESHOLD = 12;

/** Listening sentences stop growing past this familiarity; beyond it they
 *  become "known". Sentences at LISTENING_FULL_BLANK_FAMILIARITY and above
 *  are quizzed with the whole sentence blanked. */
export const LISTENING_MAX_FAMILIARITY = 12;

/** At or above this familiarity the entire listening sentence is blanked. */
export const LISTENING_FULL_BLANK_FAMILIARITY = 10;

/** Share of words blanked at familiarity 0; grows to 1 at
 *  LISTENING_FULL_BLANK_FAMILIARITY. */
export const LISTENING_MIN_BLANK_RATIO = 0.4;

/** Expression notes: familiarity cap; reaching it marks the note known. */
export const EXPRESSION_MAX_FAMILIARITY = 100;

interface Trackable {
  familiarity: number;
  known?: boolean;
  updatedAt: string;
}

/**
 * Move familiarity by `delta` (never below 0). Passing `max` marks the item
 * known and pins familiarity at `max` instead of growing further.
 */
export function shiftFamiliarity<T extends Trackable>(item: T, delta: number, max: number): T {
  const familiarity = Math.max(0, item.familiarity + delta);
  return familiarity > max
    ? { ...item, familiarity: max, known: true, updatedAt: new Date().toISOString() }
    : { ...item, familiarity, updatedAt: new Date().toISOString() };
}
