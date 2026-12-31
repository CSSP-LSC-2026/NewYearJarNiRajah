/* ------------------------------------------------------------------ */
/*  Cloudflare Pages Function — the shared jar's API                    */
/*  GET  /api/wishes  -> visible wishes from Neon                       */
/*  POST /api/wishes  -> add a wish (validated + sanitized here too)    */
/*  Requires DATABASE_URL (Neon connection string) in Pages env vars.   */
/* ------------------------------------------------------------------ */

import { neon } from '@neondatabase/serverless'
import { ensureWishesTable } from '../_lib/ensureWishes.js'

const NAME_MAX = 24
const WISH_MAX = 140

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

function getSql(env) {
  const url = env.DATABASE_URL || env.NEON_DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not configured')
  return neon(url)
}

function sanitize(str, max) {
  return String(str ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

const SPAM_WORDS = [
  'free money', 'crypto', 'bitcoin', 'casino', 'viagra', 'loan offer',
  'click here', 'buy now', 'make money fast', 'lottery winner', 'porn',
]
const URL_LIKE = /(www\.|\.com\b|\.net\b|\.xyz\b|http)/i

function looksLikeSpam(name, wish) {
  const text = `${name} ${wish}`.toLowerCase()
  return URL_LIKE.test(text) || SPAM_WORDS.some((w) => text.includes(w))
}

/* Best-effort per-isolate throttle (swarm-safe enough for a jar). */
const lastByIp = new Map()
function throttled(ip) {
  const now = Date.now()
  const last = lastByIp.get(ip) || 0
  if (now - last < 10000) return true
  lastByIp.set(ip, now)
  return false
}

export async function onRequestGet({ env }) {
  try {
    const sql = getSql(env)
    await ensureWishesTable(sql)
    const rows = await sql`
      SELECT id, name, wish, created_at, status, source, color, spotify_url
      FROM wishes
      WHERE status = 'visible'
        AND source <> 'seed'
        AND id NOT LIKE 'seed-%'
      ORDER BY created_at ASC
      LIMIT 2000`
    return json({
      wishes: rows.map((r) => ({
        id: r.id,
        name: r.name,
        wish: r.wish,
        createdAt: r.created_at,
        status: r.status,
        source: r.source,
        color: r.color,
        spotifyUrl: r.spotify_url,
      })),
    })
  } catch (err) {
    return json({ error: 'database unavailable', detail: String(err?.message || err) }, 503)
  }
}

export async function onRequestPost({ env, request }) {
  let payload
  try {
    payload = await request.json()
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }

  // Honeypot: bots fill the hidden field. Pretend success, store nothing.
  if (payload?.hp) return json({ wish: null }, 201)

  const name = sanitize(payload?.name, NAME_MAX)
  const wish = sanitize(payload?.wish, WISH_MAX)
  if (!name) return json({ error: 'name is required' }, 400)
  if (wish.length < 4) return json({ error: 'wish is too short' }, 400)

  // The firefly's chosen color (#rrggbb) — anything else becomes null.
  const colorRaw = typeof payload?.color === 'string' ? payload.color.trim() : ''
  const color = /^#[0-9a-fA-F]{6}$/.test(colorRaw) ? colorRaw.toLowerCase() : null

  // Optional Spotify link — validated and canonicalized, or rejected.
  let spotifyUrl = null
  const spRaw = typeof payload?.spotifyUrl === 'string' ? payload.spotifyUrl.trim() : ''
  if (spRaw) {
    const m = spRaw.match(/^(?:https?:\/\/)?(?:open\.spotify\.com\/(?:intl-[a-z]{2}\/)?|spotify:)(track|album|playlist|episode|show)[:\\/]([A-Za-z0-9]{10,})/i)
    if (!m) return json({ error: 'invalid spotify url' }, 400)
    spotifyUrl = `https://open.spotify.com/${m[1].toLowerCase()}/${m[2]}`
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  if (throttled(ip)) return json({ error: 'slow down a little' }, 429)

  try {
    const sql = getSql(env)
    await ensureWishesTable(sql)

    const dup = await sql`
      SELECT id FROM wishes
      WHERE lower(name) = lower(${name}) AND lower(wish) = lower(${wish})
      LIMIT 1`
    if (dup.length) return json({ error: 'duplicate', wish: null }, 409)

    const id = typeof payload?.id === 'string' && payload.id.length <= 64
      ? payload.id
      : crypto.randomUUID()
    const status = looksLikeSpam(name, wish) ? 'held' : 'visible'

    const inserted = await sql`
      INSERT INTO wishes (id, name, wish, status, source, color, spotify_url)
      VALUES (${id}, ${name}, ${wish}, ${status}, 'web', ${color}, ${spotifyUrl})
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, wish = EXCLUDED.wish, color = EXCLUDED.color, spotify_url = EXCLUDED.spotify_url
      RETURNING id, name, wish, created_at, status, source, color, spotify_url`

    const r = inserted[0]
    return json({
      wish: {
        id: r.id, name: r.name, wish: r.wish,
        createdAt: r.created_at, status: r.status, source: r.source,
        color: r.color, spotifyUrl: r.spotify_url,
      },
    }, 201)
  } catch (err) {
    return json({ error: 'database unavailable', detail: String(err?.message || err) }, 503)
  }
}
