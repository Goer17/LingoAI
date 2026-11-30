import { db } from './database.js';
import type { ExpressionRound } from '../types/models.js';

function parseRound(payload: string): ExpressionRound {
  return JSON.parse(payload) as ExpressionRound;
}

/**
 * One expression practice round: the generated questions plus the learner's
 * answers and the final verdict. Kept in its own table so the writing topic
 * payload stays small.
 */
export const expressionRoundRepository = {
  save(round: ExpressionRound) {
    db.prepare(`
      INSERT INTO expression_rounds (id, topic_ids, source, created_at, completed_at, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        topic_ids = excluded.topic_ids,
        source = excluded.source,
        completed_at = excluded.completed_at,
        payload_json = excluded.payload_json
    `).run(
      round.id,
      round.topicIds.join(','),
      round.source,
      round.createdAt,
      round.completedAt ?? null,
      JSON.stringify(round),
    );
  },

  getById(id: string): ExpressionRound | null {
    const row = db.prepare('SELECT payload_json FROM expression_rounds WHERE id = ?').get(id) as
      | { payload_json: string }
      | undefined;
    return row ? parseRound(row.payload_json) : null;
  },

  /** Most recent rounds first; used for the prompt's history window. */
  listRecent(limit = 200): ExpressionRound[] {
    const rows = db.prepare(`
      SELECT payload_json FROM expression_rounds
      ORDER BY created_at DESC
      LIMIT ?
    `).all(limit) as Array<{ payload_json: string }>;
    return rows.map((row) => parseRound(row.payload_json));
  },

  remove(id: string) {
    db.prepare('DELETE FROM expression_rounds WHERE id = ?').run(id);
  },
};