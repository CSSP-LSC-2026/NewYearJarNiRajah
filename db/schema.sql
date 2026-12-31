-- A Jar Full of Wishes — Neon (Postgres) schema
-- Run this once in the Neon SQL editor (or via psql) before deploying
-- to Cloudflare Pages. Safe to re-run. The jar starts EMPTY — no sample
-- wishes — and re-running removes any samples left by older builds.

CREATE TABLE IF NOT EXISTS wishes (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 24),
  wish       TEXT NOT NULL CHECK (char_length(wish) BETWEEN 4 AND 140),
  status     TEXT NOT NULL DEFAULT 'visible'
             CHECK (status IN ('visible', 'hidden', 'held')),
  source     TEXT NOT NULL DEFAULT 'web',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wishes_status_created_idx
  ON wishes (status, created_at);

-- Per-wish firefly color + optional Spotify song (safe on existing DBs too)
ALTER TABLE wishes ADD COLUMN IF NOT EXISTS color TEXT;
ALTER TABLE wishes ADD COLUMN IF NOT EXISTS spotify_url TEXT;

-- The keeper's passcode — set ONCE via the Admin page, stored here hashed
-- (PBKDF2), and valid on every device/browser. The Pages Functions also
-- create this table automatically if it is missing.
CREATE TABLE IF NOT EXISTS admin_settings (
  id         INT PRIMARY KEY,
  pass_hash  TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The jar starts empty: only real visitor wishes belong in it.
-- Clean up any sample wishes an older version of this script seeded
-- (also hides rows the app already filters out on its own).
DELETE FROM wishes WHERE source = 'seed' OR id LIKE 'seed-%';
