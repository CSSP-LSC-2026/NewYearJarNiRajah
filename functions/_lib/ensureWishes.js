/* ------------------------------------------------------------------ */
/*  Make sure the wishes table + columns exist before touching them.    */
/*  This lets the deployed site work even if db/schema.sql was only    */
/*  partly run (e.g. an older schema without color/spotify_url) —      */
/*  instead of the API erroring and every device falling back to its   */
/*  own private local jar. Memoized per isolate.                       */
/* ------------------------------------------------------------------ */

let schemaReady = null

export function ensureWishesTable(sql) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS wishes (
          id         TEXT PRIMARY KEY,
          name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 24),
          wish       TEXT NOT NULL CHECK (char_length(wish) BETWEEN 4 AND 140),
          status     TEXT NOT NULL DEFAULT 'visible'
                     CHECK (status IN ('visible', 'hidden', 'held')),
          source     TEXT NOT NULL DEFAULT 'web',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`
      await sql`ALTER TABLE wishes ADD COLUMN IF NOT EXISTS color TEXT`
      await sql`ALTER TABLE wishes ADD COLUMN IF NOT EXISTS spotify_url TEXT`
      await sql`CREATE INDEX IF NOT EXISTS wishes_status_created_idx ON wishes (status, created_at)`
    })().catch((err) => {
      schemaReady = null // let the next request retry
      throw err
    })
  }
  return schemaReady
}
