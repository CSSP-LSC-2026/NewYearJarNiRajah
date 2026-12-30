/* ------------------------------------------------------------------ */
/*  Wish store — local persistence + Neon sync via Cloudflare Pages   */
/*  Functions (`/api/wishes`). When deployed on Cloudflare Pages      */
/*  with DATABASE_URL set, wishes live in Neon (Postgres) and are     */
/*  shared by every visitor. Locally / without a database configured, */
/*  the jar gracefully falls back to this browser's storage.          */
/* ------------------------------------------------------------------ */

const LS_WISHES = 'ajar_wishes_v1'
const LS_LAST_SUBMIT = 'ajar_last_submit_v1'

export const NAME_MAX = 24
export const WISH_MAX = 140

/** The opening lights of the jar — also seeded into Neon via db/schema.sql. */
export const SEED_WISHES = [
  { id: 'seed-001', name: 'Rajah', wish: 'That this year, I finally believe my own light is enough — and share it bravely.', createdAt: '2026-01-03T21:14:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-002', name: 'Maria Clara S.', wish: "For Mama's health to stay strong, and for our whole family to eat together every Sunday.", createdAt: '2026-01-19T20:02:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-003', name: 'Jose Miguel', wish: 'To pass my boards this year and make my parents proud beyond words.', createdAt: '2026-02-08T19:40:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-004', name: 'Aira', wish: 'One slow trip to the sea, just to hear the waves and remember to breathe.', createdAt: '2026-03-02T22:11:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-005', name: 'Kuya Dan', wish: 'More work, steady pay, and time to watch my daughter grow up.', createdAt: '2026-03-27T18:25:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-006', name: 'Sofia R.', wish: 'To finish my thesis without losing my joy — and to graduate with everyone I love there.', createdAt: '2026-04-14T23:31:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-007', name: 'Lolo Ben', wish: 'That my apos visit more often this year. The house is quiet without their laughter.', createdAt: '2026-05-06T20:48:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-008', name: 'Jen', wish: 'Courage to start over, gently. New city, new work, same heart.', createdAt: '2026-06-11T21:57:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-009', name: 'Marco D.', wish: 'To learn guitar well enough to play one full song for someone special.', createdAt: '2026-07-23T19:19:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-010', name: 'Ate Rica', wish: 'A home of our own by December. Kahit maliit, basta atin.', createdAt: '2026-08-15T20:36:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-011', name: 'Paolo', wish: 'For the courage to say sorry and I love you more often.', createdAt: '2026-09-09T22:08:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-012', name: 'Bea L.', wish: 'To read twelve books, plant a garden, and keep every promise I make to myself.', createdAt: '2026-09-28T21:44:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-013', name: 'Ninong Tony', wish: 'Good harvest this year, and rain exactly when the earth is thirsty.', createdAt: '2026-10-17T18:52:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-014', name: 'Clara W.', wish: "That my little brother's scholarship comes through — he deserves the world.", createdAt: '2026-11-08T20:27:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-015', name: 'Jeboy', wish: 'To be kinder to myself. Less self-doubt, more small wins.', createdAt: '2026-11-29T23:05:00+08:00', status: 'visible', source: 'seed' },
  { id: 'seed-016', name: 'Althea', wish: 'For every student who feels lost this year: may you find one person who believes in you.', createdAt: '2026-12-24T21:59:00+08:00', status: 'visible', source: 'seed' },
]

/* Each seed light glows in its own color; a few carry a song. */
const SEED_COLORS = ['#ffd166', '#ffb59e', '#ffafcc', '#a7e8bd', '#a5d8ff', '#cdb4f6', '#ff9770']
const SEED_SONGS = {
  'seed-001': 'https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b',
  'seed-004': 'https://open.spotify.com/track/6UelLqGlWMcVH1E5c4H7lY',
  'seed-006': 'https://open.spotify.com/track/4cktbXiXOapiLBMprHFErI',
  'seed-009': 'https://open.spotify.com/track/0RiRZpuVRbi7oqRdSMwhQY',
  'seed-012': 'https://open.spotify.com/track/3PfIrDoz19wz7qK7tYeu62',
}
SEED_WISHES.forEach((w, i) => {
  w.color = SEED_COLORS[i % SEED_COLORS.length]
  w.spotifyUrl = SEED_SONGS[w.id] || null
})

/* ----------------------------- helpers ----------------------------- */

export function sanitize(str, max) {
  return String(str ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]))
}

const SPAM_WORDS = [
  'free money', 'crypto', 'bitcoin', 'casino', 'viagra', 'loan offer',
  'click here', 'buy now', 'make money fast', 'lottery winner', 'porn',
]
const URL_LIKE = /(www\.|\.com\b|\.net\b|\.xyz\b|http)/i

export function looksLikeSpam(name, wish) {
  const text = `${name} ${wish}`.toLowerCase()
  if (URL_LIKE.test(text)) return true
  return SPAM_WORDS.some((w) => text.includes(w))
}

/** Normalize a firefly color to lowercase #rrggbb, or null. */
export function normalizeColor(v) {
  const s = String(v ?? '').trim()
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('').toLowerCase()
  return null
}

/** Parse a Spotify link/URI into { type, id }, or null. */
export function spotifyParts(v) {
  if (!v) return null
  const str = String(v).trim()
  const uri = str.match(/^spotify:(track|album|playlist|episode|show):([A-Za-z0-9]{10,})$/i)
  if (uri) return { type: uri[1].toLowerCase(), id: uri[2] }
  const m = str.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]{10,})/i)
  if (m) return { type: m[1].toLowerCase(), id: m[2] }
  return null
}

/** Canonical https Spotify URL, or null when the input is not a Spotify link. */
export function normalizeSpotify(v) {
  const parts = spotifyParts(v)
  return parts ? `https://open.spotify.com/${parts.type}/${parts.id}` : null
}

function hashKey(name, wish) {
  return `${name.toLowerCase()}|${wish.toLowerCase()}`
}

function uid() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID()
  return 'w-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
}

function mapRow(r) {
  return {
    id: String(r.id),
    name: sanitize(r.name, NAME_MAX) || 'A friend',
    wish: sanitize(r.wish, WISH_MAX),
    createdAt: r.createdAt || r.created_at || new Date().toISOString(),
    status: ['visible', 'hidden', 'held'].includes(r.status) ? r.status : 'visible',
    source: r.source || 'neon',
    color: normalizeColor(r.color),
    spotifyUrl: normalizeSpotify(r.spotifyUrl || r.spotify_url),
  }
}

/* ------------------------------ store ------------------------------ */

class WishStore {
  constructor() {
    this.wishes = this._load()
    this.listeners = new Set()
    /** 'checking' | 'connected' (Neon via Pages Functions) | 'local' */
    this.dbMode = 'checking'
  }

  _load() {
    try {
      const raw = localStorage.getItem(LS_WISHES)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed) && parsed.length) return parsed
      }
    } catch { /* corrupted storage falls back to seeds */ }
    const seeds = SEED_WISHES.map((w) => ({ ...w }))
    this._save(seeds)
    return seeds
  }

  _save(list = this.wishes) {
    try { localStorage.setItem(LS_WISHES, JSON.stringify(list)) } catch { /* quota */ }
  }

  emit() { this.listeners.forEach((fn) => fn(this.wishes)) }

  onChange(fn) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  all() { return this.wishes }
  visible() { return this.wishes.filter((w) => w.status === 'visible') }
  byId(id) { return this.wishes.find((w) => w.id === id) }

  /**
   * Add a wish. Guards: rate limit, exact-duplicate, spam -> held.
   * Persists locally first (instant), then syncs to Neon if connected.
   */
  addWish({ name, wish, color, spotifyUrl }) {
    const cleanName = sanitize(name, NAME_MAX)
    const cleanWish = sanitize(wish, WISH_MAX)
    if (!cleanName) return { ok: false, error: 'Please add your name or a nickname.' }
    if (!cleanWish) return { ok: false, error: 'Your wish seems empty — tell us what you hope for.' }
    if (cleanWish.length < 4) return { ok: false, error: 'Give your wish a few more words to glow with.' }

    const cleanColor = normalizeColor(color)
    let cleanSpotify = null
    if (spotifyUrl && String(spotifyUrl).trim()) {
      cleanSpotify = normalizeSpotify(spotifyUrl)
      if (!cleanSpotify) {
        return { ok: false, error: 'That Spotify link does not look right — paste a song link like open.spotify.com/track/…' }
      }
    }

    const now = Date.now()
    const last = Number(localStorage.getItem(LS_LAST_SUBMIT) || 0)
    if (now - last < 15000) {
      return { ok: false, error: 'Your last light is still traveling — wait a few breaths, then release another.' }
    }

    const key = hashKey(cleanName, cleanWish)
    if (this.wishes.some((w) => hashKey(w.name, w.wish) === key)) {
      return { ok: false, error: 'This exact wish is already glowing in the jar.' }
    }

    const held = looksLikeSpam(cleanName, cleanWish)
    const entry = {
      id: uid(),
      name: cleanName,
      wish: cleanWish,
      createdAt: new Date().toISOString(),
      status: held ? 'held' : 'visible',
      source: 'web',
      color: cleanColor,
      spotifyUrl: cleanSpotify,
    }
    this.wishes.push(entry)
    this._save()
    localStorage.setItem(LS_LAST_SUBMIT, String(now))
    this.emit()
    this.pushToApi(entry)
    return { ok: true, wish: entry, held }
  }

  /** Adopt the server's canonical row (e.g. it may mark a wish held). */
  adoptRemote(row) {
    if (!row?.id) return
    const clean = mapRow(row)
    const i = this.wishes.findIndex((w) => w.id === clean.id)
    if (i >= 0) this.wishes[i] = clean
    else this.wishes.push(clean)
    this._save()
    this.emit()
  }

  setStatus(id, status) {
    const w = this.byId(id)
    if (!w) return
    w.status = status
    this._save()
    this.emit()
    this.adminApi(id, 'PATCH', { status })
  }

  remove(id) {
    this.wishes = this.wishes.filter((w) => w.id !== id)
    this._save()
    this.emit()
    this.adminApi(id, 'DELETE')
  }

  /* ---------------- Neon sync via Pages Functions ---------------- */
  /* GET  /api/wishes          -> visible wishes (shared jar)        */
  /* POST /api/wishes          -> create a wish in Neon              */
  /* PATCH/DELETE /api/admin/wishes/:id (passcode header)            */
  /* Requires DATABASE_URL env var on Cloudflare Pages.              */

  async _fetchJson(path, options = {}, timeoutMs = 6000) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(path, { ...options, signal: ctrl.signal })
      const data = await res.json().catch(() => null)
      return { res, data }
    } finally {
      clearTimeout(timer)
    }
  }

  /** Pull the shared jar from Neon. Returns true when connected. */
  async syncFromApi() {
    try {
      const { res, data } = await this._fetchJson('/api/wishes')
      if (!res.ok || !Array.isArray(data?.wishes)) {
        this.dbMode = 'local'
        return false
      }
      const remote = data.wishes.map(mapRow).filter((w) => w.wish)
      if (remote.length) {
        // Neon is the shared truth; keep only local "web" wishes that
        // have not reached the database yet (e.g. added offline).
        const remoteIds = new Set(remote.map((w) => w.id))
        const pending = this.wishes.filter((w) => w.source === 'web' && !remoteIds.has(w.id))
        this.wishes = [...remote, ...pending]
          .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
        this._save()
        this.emit()
        for (const p of pending) this.pushToApi(p)
      }
      this.dbMode = 'connected'
      return true
    } catch {
      this.dbMode = 'local'
      return false
    }
  }

  async pushToApi(entry) {
    if (this.dbMode === 'local') return false
    try {
      const { res, data } = await this._fetchJson('/api/wishes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: entry.id, name: entry.name, wish: entry.wish, color: entry.color || null, spotifyUrl: entry.spotifyUrl || null }),
      })
      if (res.ok && data?.wish) {
        this.dbMode = 'connected'
        this.adoptRemote(data.wish)
        return true
      }
      if (res.status === 503) this.dbMode = 'local' // DATABASE_URL not set yet
      return false
    } catch {
      return false
    }
  }

  async adminApi(id, method, body) {
    if (this.dbMode !== 'connected') return false
    const passcode = sessionStorage.getItem('ajar_admin_pass') || ''
    try {
      const { res } = await this._fetchJson(`/api/admin/wishes/${encodeURIComponent(id)}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'x-admin-passcode': passcode },
        body: body ? JSON.stringify(body) : undefined,
      })
      return res.ok
    } catch {
      return false
    }
  }

  /* ------------------------- export/import ------------------------ */

  toCSV() {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = [['id', 'name', 'wish', 'created_at', 'status', 'source', 'color', 'spotify_url']]
    for (const w of this.wishes) rows.push([w.id, w.name, w.wish, w.createdAt, w.status, w.source, w.color || '', w.spotifyUrl || ''])
    return rows.map((r) => r.map(esc).join(',')).join('\n')
  }

  importList(list) {
    if (!Array.isArray(list)) return 0
    let added = 0
    for (const r of list) {
      if (!r || !r.wish || this.byId(r.id)) continue
      const entry = {
        id: String(r.id || uid()),
        name: sanitize(r.name, NAME_MAX) || 'A friend',
        wish: sanitize(r.wish, WISH_MAX),
        createdAt: r.createdAt || new Date().toISOString(),
        status: ['visible', 'hidden', 'held'].includes(r.status) ? r.status : 'visible',
        source: 'import',
        color: normalizeColor(r.color),
        spotifyUrl: normalizeSpotify(r.spotifyUrl || r.spotify_url),
      }
      this.wishes.push(entry)
      added++
      this.pushToApi(entry)
    }
    this._save()
    this.emit()
    return added
  }
}

export const store = new WishStore()

export function formatDate(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })
}
