/* ------------------------------------------------------------------ */
/*  Cloudflare Pages Function — jar moderation (passcode protected)     */
/*  PATCH  /api/admin/wishes/:id  { status: visible|hidden|held }       */
/*  DELETE /api/admin/wishes/:id                                        */
/*  The passcode is the one set on the Admin page (stored hashed in     */
/*  Neon — see functions/_lib/adminAuth.js); the legacy ADMIN_PASSCODE  */
/*  env value still works until a passcode is set in Neon.              */
/* ------------------------------------------------------------------ */

import { neon } from '@neondatabase/serverless'
import { checkPasscode } from '../../../_lib/adminAuth.js'
import { ensureWishesTable } from '../../../_lib/ensureWishes.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

async function authorized({ env, request }) {
  try {
    return await checkPasscode(env, request.headers.get('x-admin-passcode') || '')
  } catch {
    return false
  }
}

function getSql(env) {
  const url = env.DATABASE_URL || env.NEON_DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not configured')
  return neon(url)
}

export async function onRequestPatch(context) {
  if (!(await authorized(context))) return json({ error: 'unauthorized' }, 401)
  const id = context.params.id
  let payload
  try {
    payload = await context.request.json()
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }
  const status = payload?.status
  if (!['visible', 'hidden', 'held'].includes(status)) {
    return json({ error: 'invalid status' }, 400)
  }
  try {
    const sql = getSql(context.env)
    await ensureWishesTable(sql)
    const rows = await sql`
      UPDATE wishes SET status = ${status} WHERE id = ${id}
      RETURNING id, name, wish, created_at, status, source, color, spotify_url`
    if (!rows.length) return json({ error: 'not found' }, 404)
    const r = rows[0]
    return json({
      wish: {
        id: r.id, name: r.name, wish: r.wish,
        createdAt: r.created_at, status: r.status, source: r.source,
        color: r.color, spotifyUrl: r.spotify_url,
      },
    })
  } catch (err) {
    return json({ error: 'database unavailable', detail: String(err?.message || err) }, 503)
  }
}

export async function onRequestDelete(context) {
  if (!(await authorized(context))) return json({ error: 'unauthorized' }, 401)
  const id = context.params.id
  try {
    const sql = getSql(context.env)
    await ensureWishesTable(sql)
    await sql`DELETE FROM wishes WHERE id = ${id}`
    return json({ ok: true })
  } catch (err) {
    return json({ error: 'database unavailable', detail: String(err?.message || err) }, 503)
  }
}
