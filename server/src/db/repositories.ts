import { createId } from '../utils/id.js';
import { db } from './database.js';
import type {
  ExpressionRound,
  LearningTask,
  ListeningEntry,
  ListeningGroup,
  MistakeEntry,
  QuizSession,
  ReadingArticle,
  ReadingCategory,
  ReadingMark,
  SentenceImage,
  Settings,
  TutorMessage,
  TutorSession,
  VocabularyEntry,
  WritingTopic,
} from '../types/models.js';

type SqlValue = string | number | null;
type PayloadRow = { payload_json: string };

function parseRows<T>(rows: unknown[]): T[] {
  return (rows as PayloadRow[]).map((row) => JSON.parse(row.payload_json) as T);
}

function parseRow<T>(row: unknown): T | null {
  return row ? JSON.parse((row as PayloadRow).payload_json) as T : null;
}

/**
 * Repository for a table that stores the whole object in `payload_json` and
 * mirrors a few fields into indexed columns. `columns` maps column names to
 * the value derived from the object; `orderBy` is the default list order.
 */
function payloadRepository<T extends { id: string }>(
  table: string,
  columns: Record<string, (item: T) => SqlValue>,
  orderBy: string,
) {
  const names = Object.keys(columns);
  const upsert = db.prepare(`
    INSERT INTO ${table} (id, ${names.join(', ')}, payload_json)
    VALUES (?, ${names.map(() => '?').join(', ')}, ?)
    ON CONFLICT(id) DO UPDATE SET
      ${[...names, 'payload_json'].map((name) => `${name} = excluded.${name}`).join(',\n      ')}
  `);
  const selectAll = db.prepare(`SELECT payload_json FROM ${table} ORDER BY ${orderBy}`);
  const selectById = db.prepare(`SELECT payload_json FROM ${table} WHERE id = ?`);
  const deleteById = db.prepare(`DELETE FROM ${table} WHERE id = ?`);

  return {
    list(): T[] {
      return parseRows<T>(selectAll.all());
    },
    getById(id: string): T | null {
      return parseRow<T>(selectById.get(id));
    },
    /** First row whose `column` equals `value` (column must be a known name). */
    findBy(column: string, value: SqlValue): T | null {
      return parseRow<T>(db.prepare(`SELECT payload_json FROM ${table} WHERE ${column} = ?`).get(value));
    },
    listBy(column: string, value: SqlValue): T[] {
      return parseRows<T>(db.prepare(`SELECT payload_json FROM ${table} WHERE ${column} = ? ORDER BY ${orderBy}`).all(value));
    },
    save(item: T) {
      upsert.run(item.id, ...names.map((name) => columns[name](item)), JSON.stringify(item));
    },
    remove(id: string) {
      deleteById.run(id);
    },
    removeBy(column: string, value: SqlValue) {
      db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`).run(value);
    },
  };
}

/** Known entries always sink to the end, then familiarity ascending, newest first. */
function compareFamiliarity<T extends { known?: boolean; familiarity: number; createdAt: string }>(a: T, b: T) {
  return Number(Boolean(a.known)) - Number(Boolean(b.known))
    || a.familiarity - b.familiarity
    || b.createdAt.localeCompare(a.createdAt);
}

// ---------------------------------------------------------------------------
// Settings & metadata
// ---------------------------------------------------------------------------

export const settingsRepository = {
  /** Raw stored settings; `settingsService.getSettings()` fills defaults. */
  get(): Partial<Settings> | null {
    const row = db.prepare('SELECT payload_json FROM settings WHERE id = 1').get() as PayloadRow | undefined;
    if (!row) {
      return null;
    }
    try {
      return JSON.parse(row.payload_json || '{}') as Partial<Settings>;
    } catch {
      return {};
    }
  },

  save(settings: Settings) {
    db.prepare(`
      INSERT INTO settings (id, payload_json, updated_at) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(settings), settings.updatedAt);
  },
};

export const metaRepository = {
  get(key: string): string | null {
    const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  },

  set(key: string, value: string) {
    db.prepare(`
      INSERT INTO app_meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, value);
  },
};

// ---------------------------------------------------------------------------
// Vocabulary & listening
// ---------------------------------------------------------------------------

const vocabularyTable = payloadRepository<VocabularyEntry>('vocabulary_entries', {
  text: (entry) => entry.text,
  normalized_text: (entry) => entry.text.trim().toLowerCase(),
  type: (entry) => entry.type,
  familiarity: (entry) => entry.familiarity,
  created_at: (entry) => entry.createdAt,
  updated_at: (entry) => entry.updatedAt,
  note: (entry) => entry.note,
  pronunciation: (entry) => entry.pronunciation,
  tts_text: (entry) => entry.ttsText,
}, 'familiarity ASC, created_at DESC');

export const vocabularyRepository = {
  ...vocabularyTable,
  list: () => vocabularyTable.list().sort(compareFamiliarity),
  getByText: (text: string) => vocabularyTable.findBy('normalized_text', text.trim().toLowerCase()),
};

export const listeningGroupRepository = {
  list(): ListeningGroup[] {
    const rows = db.prepare(`
      SELECT id, name, created_at AS createdAt, updated_at AS updatedAt
      FROM listening_groups
      ORDER BY created_at ASC
    `).all() as unknown as ListeningGroup[];
    return rows.map((row) => ({ ...row }));
  },

  getById(id: string): ListeningGroup | null {
    const row = db.prepare(`
      SELECT id, name, created_at AS createdAt, updated_at AS updatedAt
      FROM listening_groups
      WHERE id = ?
    `).get(id) as unknown as ListeningGroup | undefined;
    return row ? { ...row } : null;
  },

  save(group: ListeningGroup) {
    db.prepare(`
      INSERT INTO listening_groups (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at
    `).run(group.id, group.name, group.createdAt, group.updatedAt);
  },

  remove(id: string) {
    db.prepare('DELETE FROM listening_groups WHERE id = ?').run(id);
  },
};

const listeningTable = payloadRepository<ListeningEntry>('listening_entries', {
  sentence: (entry) => entry.sentence,
  normalized_sentence: (entry) => entry.sentence.trim().toLowerCase(),
  familiarity: (entry) => entry.familiarity,
  created_at: (entry) => entry.createdAt,
  updated_at: (entry) => entry.updatedAt,
}, 'familiarity ASC, created_at DESC');

export const listeningRepository = {
  ...listeningTable,
  list: () => listeningTable.list().sort(compareFamiliarity),
  getBySentence: (sentence: string) => listeningTable.findBy('normalized_sentence', sentence.trim().toLowerCase()),
};

// ---------------------------------------------------------------------------
// Quizzes, tasks & mistakes
// ---------------------------------------------------------------------------

export const quizRepository = payloadRepository<QuizSession>('quiz_sessions', {
  created_at: (session) => session.createdAt,
  source_type: (session) => session.sourceType,
  current_index: (session) => session.currentIndex,
  completed: (session) => (session.completed ? 1 : 0),
}, 'created_at DESC');

export const quizAliasRepository = {
  listForQuestion(questionKey: string): string[] {
    const rows = db.prepare(`
      SELECT response FROM quiz_answer_aliases WHERE question_key = ? ORDER BY created_at ASC
    `).all(questionKey) as Array<{ response: string }>;
    return rows.map((row) => row.response);
  },

  add(questionKey: string, response: string, normalizedResponse: string) {
    db.prepare(`
      INSERT INTO quiz_answer_aliases (id, question_key, response, normalized_response, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(question_key, normalized_response) DO NOTHING
    `).run(createId('alias'), questionKey, response, normalizedResponse, new Date().toISOString());
  },
};

export const taskRepository = payloadRepository<LearningTask>('learning_tasks', {
  type: (task) => task.type,
  status: (task) => task.status,
  created_at: (task) => task.createdAt,
  updated_at: (task) => task.updatedAt,
  quiz_session_id: (task) => task.quizSessionId,
  question_count: (task) => task.questionCount,
  error: (task) => task.error,
}, 'created_at DESC');

export const mistakeRepository = payloadRepository<MistakeEntry>('mistake_entries', {
  created_at: (entry) => entry.createdAt,
  updated_at: (entry) => entry.updatedAt,
  type: (entry) => entry.type,
  word: (entry) => entry.word,
}, 'created_at DESC');

// ---------------------------------------------------------------------------
// Sentence images
// ---------------------------------------------------------------------------

const SENTENCE_IMAGE_COLUMNS = `
  id, normalized_sentence AS normalizedSentence, sentence, image_file AS imageFile,
  created_at AS createdAt, updated_at AS updatedAt
`;

export const sentenceImageRepository = {
  list(): SentenceImage[] {
    const rows = db.prepare(`SELECT ${SENTENCE_IMAGE_COLUMNS} FROM sentence_images ORDER BY updated_at DESC`).all();
    return (rows as unknown as SentenceImage[]).map((row) => ({ ...row }));
  },

  getBySentence(normalizedSentence: string): SentenceImage | null {
    const row = db.prepare(`SELECT ${SENTENCE_IMAGE_COLUMNS} FROM sentence_images WHERE normalized_sentence = ?`)
      .get(normalizedSentence) as unknown as SentenceImage | undefined;
    return row ? { ...row } : null;
  },

  save(entry: SentenceImage) {
    db.prepare(`
      INSERT INTO sentence_images (id, normalized_sentence, sentence, image_file, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(normalized_sentence) DO UPDATE SET
        sentence = excluded.sentence,
        image_file = excluded.image_file,
        updated_at = excluded.updated_at
    `).run(entry.id, entry.normalizedSentence, entry.sentence, entry.imageFile, entry.createdAt, entry.updatedAt);
  },
};

// ---------------------------------------------------------------------------
// Writing / expression
// ---------------------------------------------------------------------------

const writingTopicTable = payloadRepository<WritingTopic>('writing_topics', {
  normalized_title: (topic) => topic.title.trim().toLowerCase(),
  created_at: (topic) => topic.createdAt,
  updated_at: (topic) => topic.updatedAt,
}, 'created_at DESC');

export const writingTopicRepository = {
  ...writingTopicTable,
  getByTitle: (title: string) => writingTopicTable.findBy('normalized_title', title.trim().toLowerCase()),
};

export const expressionRoundRepository = payloadRepository<ExpressionRound>('expression_rounds', {
  topic_ids: (round) => round.topicIds.join(','),
  source: (round) => round.source,
  created_at: (round) => round.createdAt,
  completed_at: (round) => round.completedAt ?? null,
}, 'created_at DESC');

// ---------------------------------------------------------------------------
// Tutor
// ---------------------------------------------------------------------------

const TUTOR_SESSION_SELECT = `
  SELECT
    s.id,
    s.title,
    s.created_at AS createdAt,
    s.updated_at AS updatedAt,
    (SELECT COUNT(*) FROM tutor_messages m WHERE m.session_id = s.id) AS messageCount,
    COALESCE((
      SELECT m.content FROM tutor_messages m
      WHERE m.session_id = s.id
      ORDER BY m.created_at DESC, m.rowid DESC
      LIMIT 1
    ), '') AS preview
  FROM tutor_sessions s
`;

function toTutorSession(row: unknown): TutorSession {
  const session = row as TutorSession;
  return { ...session, messageCount: Number(session.messageCount) || 0 };
}

export const tutorSessionRepository = {
  list(): TutorSession[] {
    return db.prepare(`${TUTOR_SESSION_SELECT} ORDER BY s.updated_at DESC`).all().map(toTutorSession);
  },

  getById(id: string): TutorSession | null {
    const row = db.prepare(`${TUTOR_SESSION_SELECT} WHERE s.id = ?`).get(id);
    return row ? toTutorSession(row) : null;
  },

  save(session: Pick<TutorSession, 'id' | 'title' | 'createdAt' | 'updatedAt'>) {
    db.prepare(`
      INSERT INTO tutor_sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at
    `).run(session.id, session.title, session.createdAt, session.updatedAt);
  },

  remove(id: string) {
    db.prepare('DELETE FROM tutor_messages WHERE session_id = ?').run(id);
    db.prepare('DELETE FROM tutor_sessions WHERE id = ?').run(id);
  },
};

export const tutorMessageRepository = {
  listBySession(sessionId: string): TutorMessage[] {
    return parseRows<TutorMessage>(db.prepare(`
      SELECT payload_json FROM tutor_messages WHERE session_id = ? ORDER BY created_at ASC, rowid ASC
    `).all(sessionId));
  },

  listRecent(sessionId: string, limit: number): TutorMessage[] {
    return parseRows<TutorMessage>(db.prepare(`
      SELECT payload_json FROM tutor_messages WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
    `).all(sessionId, limit)).reverse();
  },

  save(sessionId: string, message: TutorMessage) {
    db.prepare(`
      INSERT INTO tutor_messages (id, session_id, role, content, created_at, payload_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        role = excluded.role,
        content = excluded.content,
        created_at = excluded.created_at,
        payload_json = excluded.payload_json
    `).run(message.id, sessionId, message.role, message.content, message.createdAt, JSON.stringify(message));
  },
};

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const readingCategoryTable = payloadRepository<ReadingCategory>('reading_categories', {
  name: (category) => category.name,
  position: (category) => category.position,
  created_at: (category) => category.createdAt,
  updated_at: (category) => category.updatedAt,
}, 'position ASC, created_at ASC');

export const readingCategoryRepository = {
  ...readingCategoryTable,
  getByName(name: string): ReadingCategory | null {
    return parseRow<ReadingCategory>(
      db.prepare('SELECT payload_json FROM reading_categories WHERE lower(name) = lower(?)').get(name.trim()),
    );
  },
};

const readingArticleTable = payloadRepository<ReadingArticle>('reading_articles', {
  category_id: (article) => article.categoryId,
  title: (article) => article.title,
  created_at: (article) => article.createdAt,
  updated_at: (article) => article.updatedAt,
}, 'updated_at DESC');

export const readingArticleRepository = {
  ...readingArticleTable,
  listByCategory: (categoryId: string) => readingArticleTable.listBy('category_id', categoryId),
};

const readingMarkTable = payloadRepository<ReadingMark>('reading_marks', {
  article_id: (mark) => mark.articleId,
  kind: (mark) => mark.kind,
  paragraph_index: (mark) => mark.paragraphIndex,
  start_offset: (mark) => mark.startOffset,
  end_offset: (mark) => mark.endOffset,
  created_at: (mark) => mark.createdAt,
  updated_at: (mark) => mark.updatedAt,
}, 'paragraph_index ASC, start_offset ASC, created_at ASC');

export const readingMarkRepository = {
  ...readingMarkTable,
  listByArticle: (articleId: string) => readingMarkTable.listBy('article_id', articleId),
  removeByArticle: (articleId: string) => readingMarkTable.removeBy('article_id', articleId),
  countByArticle(articleId: string): number {
    const row = db.prepare('SELECT COUNT(*) AS count FROM reading_marks WHERE article_id = ?').get(articleId) as
      | { count: number }
      | undefined;
    return Number(row?.count ?? 0);
  },
};
