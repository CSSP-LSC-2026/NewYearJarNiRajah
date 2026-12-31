/* ------------------------------------------------------------------ */
/*  Cloudflare Pages Function — the keeper passcode gate                */
/*                                                                     */
/*  GET  /api/admin/auth                  -> { configured, mode }       */
/*       configured: a passcode has been set (once, in Neon — or the    */
/*       legacy ADMIN_PASSCODE env value). The hash never leaves here.  */
/*  POST /api/admin/auth { action:'setup',  passcode }                  */
/*       Sets the passcode — only when none exists yet. A second        */
/*       device can never re-set it (409).                              */
/*  POST /api/admin/auth { action:'verify', passcode }                  */
/*       Unlock check for a returning device.                           */
/*  POST /api/admin/auth { action:'change', current, passcode }         */
/*       Change requires knowing the current passcode.                  */
/*                                                                     */
/*  mode 'local' means no database is configured (plain local dev) —    */
/*  the page then falls back to its old per-browser passcode.           */
/* ------------------------------------------------------------------ */

import { isPasscodeConfigured, checkPasscode, setPasscode } from '../../_lib/adminAuth.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

const MIN_LEN = 4

export async function onRequestGet({ env }) {
  try {
    const configured = await isPasscodeConfigured(env)
    return json({ configured, mode: 'server' })
  } catch {
    return json({ configured: false, mode: 'local' })
  }
}

export async function onRequestPost({ env, request }) {
  let payload
  try {
    payload = await request.json()
  } catch {
    return json({ error: 'invalid JSON' }, 400)
  }
  const action = payload?.action
  const passcode = String(payload?.passcode || '')

  try {
    if (action === 'setup') {
      if (await isPasscodeConfigured(env)) {
        return json({ ok: false, error: 'already set' }, 409)
      }
      if (passcode.length < MIN_LEN) return json({ ok: false, error: 'too short' }, 400)
      await setPasscode(env, passcode)
      return json({ ok: true })
    }

    if (action === 'verify') {
      const ok = await checkPasscode(env, passcode)
      return json({ ok }, ok ? 200 : 401)
    }

    if (action === 'change') {
      const current = String(payload?.current || '')
      if (!(await checkPasscode(env, current))) return json({ ok: false, error: 'wrong current passcode' }, 401)
      if (passcode.length < MIN_LEN) return json({ ok: false, error: 'too short' }, 400)
      await setPasscode(env, passcode)
      return json({ ok: true })
    }

    return json({ ok: false, error: 'unknown action' }, 400)
  } catch (err) {
    return json({ ok: false, error: 'database unavailable', detail: String(err?.message || err), mode: 'local' }, 503)
  }
}
