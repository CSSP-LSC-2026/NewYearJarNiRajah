/* ------------------------------------------------------------------ */
/*  The keeper's passcode — set ONCE, stored in Neon, valid everywhere  */
/*                                                                     */
/*  The passcode lives server-side (admin_settings table, PBKDF2       */
/*  hashed), so the first Admin visit on ANY device sets it and every  */
/*  other device/browser/phone simply unlocks with the same one.       */
/*  It can never be "set again" from a second device — setup refuses   */
/*  once a passcode exists, and changing it requires the current one.  */
/*                                                                     */
/*  Legacy fallback: if ADMIN_PASSCODE is set in the Cloudflare env    */
/*  and no passcode has been set in Neon yet, that env value works as  */
/*  the passcode (and setup stays locked). Once a passcode is set in   */
/*  Neon it becomes the single source of truth.                        */
/* ------------------------------------------------------------------ */

import { neon } from '@neondatabase/serverless'

export function getSql(env) {
  const url = env.DATABASE_URL || env.NEON_DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not configured')
  return neon(url)
}

export async function ensureAdminTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS admin_settings (
      id         INT PRIMARY KEY,
      pass_hash  TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`
}

/* ------------------------- hashing (PBKDF2) ------------------------- */

function toHex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function deriveBits(pin, saltHex, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const salt = Uint8Array.from(saltHex.match(/.{2}/g).map((h) => parseInt(h, 16)))
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  )
  return toHex(bits)
}

/** 'pbkdf2$<iterations>$<saltHex>$<hashHex>' */
export async function hashPasscode(pin) {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)))
  const hash = await deriveBits(pin, salt, 100000)
  return `pbkdf2$100000$${salt}$${hash}`
}

export async function verifyPasscode(pin, stored) {
  try {
    const [scheme, iterStr, salt, expected] = String(stored).split('$')
    if (scheme !== 'pbkdf2' || !salt || !expected) return false
    const actual = await deriveBits(pin, salt, Number(iterStr) || 100000)
    if (actual.length !== expected.length) return false
    let diff = 0
    for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i)
    return diff === 0
  } catch {
    return false
  }
}

/* --------------------------- stored passcode --------------------------- */

export async function getStoredHash(env) {
  const sql = getSql(env)
  await ensureAdminTable(sql)
  const rows = await sql`SELECT pass_hash FROM admin_settings WHERE id = 1`
  return rows[0]?.pass_hash || null
}

export function envPasscode(env) {
  return String(env.ADMIN_PASSCODE || '')
}

/** True once a passcode exists anywhere (Neon row, or legacy env value). */
export async function isPasscodeConfigured(env) {
  if (envPasscode(env)) return true
  return (await getStoredHash(env)) !== null
}

/** Does this pin unlock the jar? Neon hash wins; env value is the fallback. */
export async function checkPasscode(env, pin) {
  const candidate = String(pin || '')
  if (!candidate) return false
  const stored = await getStoredHash(env)
  if (stored) return verifyPasscode(candidate, stored)
  const expected = envPasscode(env)
  return expected.length > 0 && candidate === expected
}

/** Store (or replace) the one true passcode in Neon. */
export async function setPasscode(env, pin) {
  const sql = getSql(env)
  await ensureAdminTable(sql)
  const hash = await hashPasscode(pin)
  await sql`
    INSERT INTO admin_settings (id, pass_hash, updated_at)
    VALUES (1, ${hash}, now())
    ON CONFLICT (id) DO UPDATE SET pass_hash = EXCLUDED.pass_hash, updated_at = now()`
}
