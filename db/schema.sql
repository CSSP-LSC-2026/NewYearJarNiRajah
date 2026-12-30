-- A Jar Full of Wishes — Neon (Postgres) schema
-- Run this once in the Neon SQL editor (or via psql) before deploying
-- to Cloudflare Pages. Safe to re-run: seeds use ON CONFLICT DO NOTHING.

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

-- The jar's opening lights (mirrors SEED_WISHES in src/store.js)
INSERT INTO wishes (id, name, wish, created_at, status, source) VALUES
  ('seed-001', 'Rajah',          'That this year, I finally believe my own light is enough — and share it bravely.', '2026-01-03T21:14:00+08:00', 'visible', 'seed'),
  ('seed-002', 'Maria Clara S.', 'For Mama''s health to stay strong, and for our whole family to eat together every Sunday.', '2026-01-19T20:02:00+08:00', 'visible', 'seed'),
  ('seed-003', 'Jose Miguel',    'To pass my boards this year and make my parents proud beyond words.', '2026-02-08T19:40:00+08:00', 'visible', 'seed'),
  ('seed-004', 'Aira',           'One slow trip to the sea, just to hear the waves and remember to breathe.', '2026-03-02T22:11:00+08:00', 'visible', 'seed'),
  ('seed-005', 'Kuya Dan',       'More work, steady pay, and time to watch my daughter grow up.', '2026-03-27T18:25:00+08:00', 'visible', 'seed'),
  ('seed-006', 'Sofia R.',       'To finish my thesis without losing my joy — and to graduate with everyone I love there.', '2026-04-14T23:31:00+08:00', 'visible', 'seed'),
  ('seed-007', 'Lolo Ben',       'That my apos visit more often this year. The house is quiet without their laughter.', '2026-05-06T20:48:00+08:00', 'visible', 'seed'),
  ('seed-008', 'Jen',            'Courage to start over, gently. New city, new work, same heart.', '2026-06-11T21:57:00+08:00', 'visible', 'seed'),
  ('seed-009', 'Marco D.',       'To learn guitar well enough to play one full song for someone special.', '2026-07-23T19:19:00+08:00', 'visible', 'seed'),
  ('seed-010', 'Ate Rica',       'A home of our own by December. Kahit maliit, basta atin.', '2026-08-15T20:36:00+08:00', 'visible', 'seed'),
  ('seed-011', 'Paolo',          'For the courage to say sorry and I love you more often.', '2026-09-09T22:08:00+08:00', 'visible', 'seed'),
  ('seed-012', 'Bea L.',         'To read twelve books, plant a garden, and keep every promise I make to myself.', '2026-09-28T21:44:00+08:00', 'visible', 'seed'),
  ('seed-013', 'Ninong Tony',    'Good harvest this year, and rain exactly when the earth is thirsty.', '2026-10-17T18:52:00+08:00', 'visible', 'seed'),
  ('seed-014', 'Clara W.',       'That my little brother''s scholarship comes through — he deserves the world.', '2026-11-08T20:27:00+08:00', 'visible', 'seed'),
  ('seed-015', 'Jeboy',          'To be kinder to myself. Less self-doubt, more small wins.', '2026-11-29T23:05:00+08:00', 'visible', 'seed'),
  ('seed-016', 'Althea',         'For every student who feels lost this year: may you find one person who believes in you.', '2026-12-24T21:59:00+08:00', 'visible', 'seed')
ON CONFLICT (id) DO NOTHING;

-- Seed colors + songs (mirrors SEED_COLORS / SEED_SONGS in src/store.js)
UPDATE wishes SET color = '#ffd166' WHERE id = 'seed-001';
UPDATE wishes SET color = '#ffb59e' WHERE id = 'seed-002';
UPDATE wishes SET color = '#ffafcc' WHERE id = 'seed-003';
UPDATE wishes SET color = '#a7e8bd' WHERE id = 'seed-004';
UPDATE wishes SET color = '#a5d8ff' WHERE id = 'seed-005';
UPDATE wishes SET color = '#cdb4f6' WHERE id = 'seed-006';
UPDATE wishes SET color = '#ff9770' WHERE id = 'seed-007';
UPDATE wishes SET color = '#ffd166' WHERE id = 'seed-008';
UPDATE wishes SET color = '#ffb59e' WHERE id = 'seed-009';
UPDATE wishes SET color = '#ffafcc' WHERE id = 'seed-010';
UPDATE wishes SET color = '#a7e8bd' WHERE id = 'seed-011';
UPDATE wishes SET color = '#a5d8ff' WHERE id = 'seed-012';
UPDATE wishes SET color = '#cdb4f6' WHERE id = 'seed-013';
UPDATE wishes SET color = '#ff9770' WHERE id = 'seed-014';
UPDATE wishes SET color = '#ffd166' WHERE id = 'seed-015';
UPDATE wishes SET color = '#ffb59e' WHERE id = 'seed-016';

UPDATE wishes SET spotify_url = 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b' WHERE id = 'seed-001';
UPDATE wishes SET spotify_url = 'https://open.spotify.com/track/6UelLqGlWMcVH1E5c4H7lY' WHERE id = 'seed-004';
UPDATE wishes SET spotify_url = 'https://open.spotify.com/track/4cktbXiXOapiLBMprHFErI' WHERE id = 'seed-006';
UPDATE wishes SET spotify_url = 'https://open.spotify.com/track/0RiRZpuVRbi7oqRdSMwhQY' WHERE id = 'seed-009';
UPDATE wishes SET spotify_url = 'https://open.spotify.com/track/3PfIrDoz19wz7qK7tYeu62' WHERE id = 'seed-012';
