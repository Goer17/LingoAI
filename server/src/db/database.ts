import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { ensureDir } from '../utils/fs.js';

ensureDir(env.databasePath);
if (!fs.existsSync(env.databasePath)) {
  fs.closeSync(fs.openSync(env.databasePath, 'w'));
}

export const db = new DatabaseSync(env.databasePath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    base_url TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL DEFAULT '',
    language_model TEXT NOT NULL DEFAULT '',
    audio_model TEXT NOT NULL DEFAULT '',
    image_model TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vocabulary_entries (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    normalized_text TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    familiarity INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    note TEXT NOT NULL,
    pronunciation TEXT NOT NULL,
    tts_text TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quiz_sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    source_type TEXT NOT NULL,
    current_index INTEGER NOT NULL,
    completed INTEGER NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quiz_answer_aliases (
    id TEXT PRIMARY KEY,
    question_key TEXT NOT NULL,
    response TEXT NOT NULL,
    normalized_response TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(question_key, normalized_response)
  );

  CREATE TABLE IF NOT EXISTS learning_tasks (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    quiz_session_id TEXT,
    question_count INTEGER NOT NULL,
    error TEXT,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS mistake_entries (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    type TEXT NOT NULL,
    word TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS listening_entries (
    id TEXT PRIMARY KEY,
    sentence TEXT NOT NULL,
    normalized_sentence TEXT NOT NULL UNIQUE,
    familiarity INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS writing_topics (
    id TEXT PRIMARY KEY,
    normalized_title TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS listening_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sentence_images (
    id TEXT PRIMARY KEY,
    normalized_sentence TEXT NOT NULL UNIQUE,
    sentence TEXT NOT NULL,
    image_file TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sentence_images_updated
    ON sentence_images (updated_at DESC);

  CREATE INDEX IF NOT EXISTS idx_vocabulary_order
    ON vocabulary_entries (familiarity ASC, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_quiz_answer_aliases_question
    ON quiz_answer_aliases (question_key);

  CREATE INDEX IF NOT EXISTS idx_learning_tasks_created
    ON learning_tasks (created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_mistake_entries_created
    ON mistake_entries (created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_listening_entries_order
    ON listening_entries (familiarity ASC, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_writing_topics_created
    ON writing_topics (created_at DESC);

  CREATE TABLE IF NOT EXISTS expression_rounds (
    id TEXT PRIMARY KEY,
    topic_ids TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    payload_json TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_expression_rounds_created
    ON expression_rounds (created_at DESC);

  CREATE TABLE IF NOT EXISTS tutor_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tutor_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS tutor_memories (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    session_id TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}'
  );

  CREATE INDEX IF NOT EXISTS idx_tutor_sessions_updated
    ON tutor_sessions (updated_at DESC);

  CREATE INDEX IF NOT EXISTS idx_tutor_messages_session
    ON tutor_messages (session_id, created_at ASC);

  CREATE INDEX IF NOT EXISTS idx_tutor_memories_created
    ON tutor_memories (created_at ASC);

  CREATE TABLE IF NOT EXISTS reading_categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS reading_articles (
    id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS reading_marks (
    id TEXT PRIMARY KEY,
    article_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    paragraph_index INTEGER NOT NULL,
    start_offset INTEGER NOT NULL,
    end_offset INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}'
  );

  CREATE INDEX IF NOT EXISTS idx_reading_articles_category
    ON reading_articles (category_id, updated_at DESC);

  CREATE INDEX IF NOT EXISTS idx_reading_marks_article
    ON reading_marks (article_id, paragraph_index ASC, start_offset ASC);
`);

try {
  db.exec(`
    ALTER TABLE quiz_sessions
    ADD COLUMN source_type TEXT NOT NULL DEFAULT 'vocabulary_task';
  `);
} catch {
  // Column already exists.
}

try {
  db.exec(`
    ALTER TABLE reading_categories
    ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}';
  `);
} catch {
  // Column already exists (or the table predates the reading feature).
}

try {
  db.exec(`
    ALTER TABLE settings
    ADD COLUMN image_model TEXT NOT NULL DEFAULT '';
  `);
} catch {
  // Column already exists.
}

try {
  db.exec(`
    ALTER TABLE settings
    ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}';
  `);
} catch {
  // Column already exists.
}
