// Database access. Uses Postgres when DATABASE_URL is set (production, e.g. Neon),
// otherwise an embedded Postgres (PGlite) stored in ./data so local dev needs no install.
import fs from 'node:fs';
import path from 'node:path';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS presentations (
  id TEXT PRIMARY KEY,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  slides JSONB NOT NULL DEFAULT '[]'::jsonb,
  theme JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  presentation_id TEXT REFERENCES presentations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  join_code TEXT NOT NULL,
  slides JSONB NOT NULL,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS sessions_code_idx ON sessions(join_code) WHERE ended_at IS NULL;
CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL,
  token TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  kicked BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS responses (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  slide_id TEXT NOT NULL,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  value JSONB NOT NULL,
  is_correct BOOLEAN,
  points INTEGER NOT NULL DEFAULT 0,
  answered_ms INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (slide_id, participant_id, session_id)
);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS theme JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE presentations ADD COLUMN IF NOT EXISTS join_code TEXT;
ALTER TABLE presentations ADD COLUMN IF NOT EXISTS join_expires_at TIMESTAMPTZ;
ALTER TABLE participants ADD COLUMN IF NOT EXISTS avatar INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS qa_questions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  hidden BOOLEAN NOT NULL DEFAULT false,
  answered BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qa_votes (
  question_id TEXT NOT NULL REFERENCES qa_questions(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  PRIMARY KEY (question_id, participant_id)
);
ALTER TABLE presentations ADD COLUMN IF NOT EXISTS public_id TEXT;
ALTER TABLE presentations ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS presentations_public_idx ON presentations(public_id);
CREATE TABLE IF NOT EXISTS public_plays (
  id TEXT PRIMARY KEY,
  presentation_id TEXT NOT NULL REFERENCES presentations(id) ON DELETE CASCADE,
  player TEXT NOT NULL,
  try_no INTEGER NOT NULL,
  counted BOOLEAN NOT NULL,
  slide_ids JSONB NOT NULL,
  total INTEGER NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS public_plays_deck_idx ON public_plays(presentation_id, player);
CREATE TABLE IF NOT EXISTS public_answers (
  play_id TEXT NOT NULL REFERENCES public_plays(id) ON DELETE CASCADE,
  slide_id TEXT NOT NULL,
  qkey TEXT NOT NULL,
  value JSONB NOT NULL,
  is_correct BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (play_id, slide_id)
);
CREATE INDEX IF NOT EXISTS public_answers_slide_idx ON public_answers(slide_id, qkey);
CREATE TABLE IF NOT EXISTS certificates (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  play_id TEXT UNIQUE,
  participant_id TEXT UNIQUE,
  session_id TEXT,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  correct INTEGER NOT NULL,
  total INTEGER NOT NULL,
  hits JSONB,
  try_no INTEGER,
  pass_mark INTEGER,
  teacher TEXT,
  day TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS certificates_session_idx ON certificates(session_id);
`;

export async function openDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({
      connectionString: url,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false },
      max: 5,
      // Some hosts (e.g. Netlify) drop idle outbound connections after 60 s.
      idleTimeoutMillis: 30_000,
    });
    db = {
      async query(sql, params) {
        const r = await pool.query(sql, params as unknown[]);
        return r.rows;
      },
      close: () => pool.end(),
    };
    console.log('[db] Using Postgres from DATABASE_URL');
  } else {
    // Non-literal specifier so server bundlers don't try to pack PGlite's WASM files.
    const pgliteModule = '@electric-sql/pglite';
    const { PGlite } = (await import(pgliteModule)) as typeof import('@electric-sql/pglite');
    const dir = process.env.PGLITE_DIR ?? path.resolve('data/pglite');
    if (dir !== 'memory://') fs.mkdirSync(dir, { recursive: true });
    const lite = new PGlite(dir);
    db = {
      async query(sql, params) {
        const r = await lite.query(sql, params as unknown[]);
        return r.rows as never[];
      },
      close: () => lite.close(),
    };
    console.log(`[db] Using embedded PGlite at ${dir}`);
  }
  for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) {
    await db.query(stmt);
  }
  return db;
}
