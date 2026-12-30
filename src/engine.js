/* ------------------------------------------------------------------ */
/*  Firefly engine — night sky, jar fireflies, entering-flight,       */
/*  the midnight burst. Soft pastel glows, tiny star sparkles and     */
/*  occasional hearts; one rAF loop, pre-rendered glow sprites.       */
/* ------------------------------------------------------------------ */

const TAU = Math.PI * 2
const rand = (a, b) => a + Math.random() * (b - a)

/* Jar interior, as fractions of the jar box (matches the SVG art). */
const JAR_BOUNDS = { l: 0.225, r: 0.775, t: 0.275, b: 0.875 }
const MOUTH = { x: 0.5, y: 0.19 }

/* Soft pastel palettes — mostly warm gold, with dreamy friends. */
const PALETTES = [
  { core: '255,246,214', mid: '255,214,140', weight: 5 },  // honey gold
  { core: '255,238,224', mid: '255,186,158', weight: 2 },  // peach
  { core: '240,255,240', mid: '178,230,200', weight: 1 },  // mint
  { core: '244,238,255', mid: '208,188,245', weight: 1 },  // lilac
  { core: '255,240,248', mid: '250,190,215', weight: 1 },  // blush pink
]

function pickPalette() {
  const total = PALETTES.reduce((s, p) => s + p.weight, 0)
  let r = Math.random() * total
  for (const p of PALETTES) { r -= p.weight; if (r <= 0) return p }
  return PALETTES[0]
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mixRgb(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')
}

function makeGlowSprite(p) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, `rgba(${p.core},0.95)`)
  grad.addColorStop(0.25, `rgba(${p.mid},0.5)`)
  grad.addColorStop(0.6, `rgba(${p.mid},0.16)`)
  grad.addColorStop(1, `rgba(${p.mid},0)`)
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  return c
}

export class JarEngine {
  constructor({ sky, jarCanvas, jarWrap }) {
    this.sky = sky
    this.skyCtx = sky.getContext('2d')
    this.jarCanvas = jarCanvas
    this.jarCtx = jarCanvas.getContext('2d')
    this.jarWrap = jarWrap
    this.sprites = PALETTES.map(makeGlowSprite)
    this.sprite = this.sprites[0]
    this.colorSprites = new Map()
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.jarFlies = new Map() // wishId -> fly (jar-local coords)
    this.freeFlies = []       // screen-wide flies (after opening)
    this.entering = null
    this.sparkles = []
    this.pointer = { x: -9999, y: -9999 }
    this.hoverId = null
    this.stars = []
    this.dust = []
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    this.onFrame = null // optional hook(t) each frame
    this._lastTrail = 0
    this._trailPos = { x: -9999, y: -9999 }

    this.resize()
    window.addEventListener('resize', () => this.resize())
    new ResizeObserver(() => this.resize()).observe(jarWrap)

    this.last = performance.now()
    const loop = (t) => {
      const dt = Math.min(0.05, (t - this.last) / 1000)
      this.last = t
      if (!document.hidden) this.frame(t, dt)
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }

  _randomSprite() {
    const p = pickPalette()
    return this.sprites[PALETTES.indexOf(p)]
  }

  /** Glow sprite tinted to a wish owner's chosen #rrggbb color. */
  spriteForColor(hex) {
    const rgb = hexToRgb(hex)
    if (!rgb) return this._randomSprite()
    const key = hex.toLowerCase()
    if (!this.colorSprites.has(key)) {
      const white = [255, 250, 235]
      const sprite = makeGlowSprite({
        core: mixRgb(rgb, white, 0.62),
        mid: mixRgb(rgb, white, 0.05),
      })
      this.colorSprites.set(key, sprite)
    }
    return this.colorSprites.get(key)
  }

  /* ---------------------------- sizing ---------------------------- */

  resize() {
    const w = window.innerWidth, h = window.innerHeight
    this.sky.width = w * this.dpr
    this.sky.height = h * this.dpr
    this.sky.style.width = w + 'px'
    this.sky.style.height = h + 'px'
    this.W = w; this.H = h

    const rect = this.jarWrap.getBoundingClientRect()
    this.jarW = Math.max(10, rect.width)
    this.jarH = Math.max(10, rect.height)
    this.jarCanvas.width = this.jarW * this.dpr
    this.jarCanvas.height = this.jarH * this.dpr
    this.jarCanvas.style.width = this.jarW + 'px'
    this.jarCanvas.style.height = this.jarH + 'px'
    this.bounds = {
      l: this.jarW * JAR_BOUNDS.l, r: this.jarW * JAR_BOUNDS.r,
      t: this.jarH * JAR_BOUNDS.t, b: this.jarH * JAR_BOUNDS.b,
    }
    this._seedSky()
    this._clampJarFlies()
  }

  _seedSky() {
    const starCount = Math.min(150, Math.floor((this.W * this.H) / 11500))
    this.stars = Array.from({ length: starCount }, () => ({
      x: Math.random() * this.W,
      y: Math.random() * this.H * 0.92,
      r: rand(0.4, 1.3),
      phase: rand(0, TAU),
      speed: rand(0.3, 1.1),
      warm: Math.random() < 0.3,
    }))
    this.dust = Array.from({ length: 34 }, () => ({
      x: Math.random() * this.W,
      y: Math.random() * this.H,
      r: rand(0.8, 2.4),
      vx: rand(-3, 3),
      vy: rand(-2, 0.6),
      phase: rand(0, TAU),
    }))
  }

  /* ------------------------- fly management ------------------------ */

  _newJarFly(x, y, colorHex) {
    return {
      x, y,
      vx: rand(-6, 6), vy: rand(-5, 5),
      speed: rand(5, 14) * (this.reduced ? 0.35 : 1),
      phase: rand(0, TAU),
      flareSpeed: rand(0.45, 1.25),
      size: rand(8, 15),
      sprite: colorHex ? this.spriteForColor(colorHex) : this._randomSprite(),
      color: colorHex || null,
      curious: Math.random() < 0.38, // a few shy-but-curious souls
      seed: Math.random() * 1000,
    }
  }

  _randomJarPoint() {
    const b = this.bounds
    const pad = 16
    return {
      x: rand(b.l + pad, b.r - pad),
      y: rand(b.t + pad, b.b - pad),
    }
  }

  _clampJarFlies() {
    if (!this.bounds) return
    const b = this.bounds
    for (const f of this.jarFlies.values()) {
      f.x = Math.min(b.r - 8, Math.max(b.l + 8, f.x))
      f.y = Math.min(b.b - 8, Math.max(b.t + 8, f.y))
    }
  }

  /** Make jar fireflies match the visible wish list. */
  syncJarWishes(wishes) {
    const ids = new Set(wishes.map((w) => w.id))
    for (const id of [...this.jarFlies.keys()]) {
      if (!ids.has(id)) this.jarFlies.delete(id)
    }
    for (const w of wishes) {
      if (!this.jarFlies.has(w.id)) {
        const p = this._randomJarPoint()
        this.jarFlies.set(w.id, this._newJarFly(p.x, p.y, w.color))
      }
    }
  }

  jarCount() { return this.jarFlies.size }

  mouthClient() {
    const rect = this.jarWrap.getBoundingClientRect()
    return { x: rect.left + rect.width * MOUTH.x, y: rect.top + rect.height * MOUTH.y }
  }

  jarLocalFromClient(cx, cy) {
    const rect = this.jarCanvas.getBoundingClientRect()
    return { x: cx - rect.left, y: cy - rect.top }
  }

  flyClientPos(wishId) {
    const f = this.jarFlies.get(wishId)
    if (!f) return null
    const rect = this.jarCanvas.getBoundingClientRect()
    return { x: rect.left + f.x, y: rect.top + f.y }
  }

  /** Nearest jar firefly to a client point (generous tap target). */
  pick(cx, cy) {
    const p = this.jarLocalFromClient(cx, cy)
    let best = null, bestD = 36
    for (const [id, f] of this.jarFlies) {
      const d = Math.hypot(f.x - p.x, f.y - p.y)
      if (d < bestD) { bestD = d; best = id }
    }
    return best
  }

  setPointer(clientX, clientY) {
    const p = this.jarLocalFromClient(clientX, clientY)
    this.pointer = p
  }

  clearPointer() { this.pointer = { x: -9999, y: -9999 } }

  /* Tiny star sparkle that trails the visitor's own hand. */
  trailAt(cx, cy) {
    const now = performance.now()
    const moved = Math.hypot(cx - this._trailPos.x, cy - this._trailPos.y)
    if (now - this._lastTrail < 70 || moved < 14) return
    this._lastTrail = now
    this._trailPos = { x: cx, y: cy }
    this.sparkles.push({
      x: cx + rand(-3, 3), y: cy + rand(-3, 3),
      vx: rand(-6, 6), vy: rand(-10, -2),
      life: 0.7, decay: rand(1.1, 1.7), size: rand(2, 4.2),
      kind: Math.random() < 0.75 ? 'star' : 'dot',
    })
  }

  /** A little celebration burst (hearts + stars) at a screen point. */
  celebrateAt(cx, cy, count = 14) {
    for (let i = 0; i < count; i++) {
      const ang = rand(0, TAU), spd = rand(18, 110)
      const r = Math.random()
      this.sparkles.push({
        x: cx, y: cy,
        vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 26,
        life: 1, decay: rand(0.7, 1.3), size: rand(2.2, 5),
        kind: r < 0.4 ? 'heart' : r < 0.8 ? 'star' : 'dot',
      })
    }
  }

  /** Gentle happy swirl from a jar tap — nearby flies dance a loop. */
  scatterAt(cx, cy, radius = 95) {
    const p = this.jarLocalFromClient(cx, cy)
    for (const f of this.jarFlies.values()) {
      const dx = f.x - p.x, dy = f.y - p.y
      const d = Math.hypot(dx, dy) || 1
      if (d < radius) {
        const force = (1 - d / radius) * 95
        // outward nudge + a tangential twirl = a cute little loop-the-loop
        f.vx += (dx / d) * force * 0.55 + (-dy / d) * force
        f.vy += (dy / d) * force * 0.55 + (dx / d) * force
      }
    }
    const rect = this.jarCanvas.getBoundingClientRect()
    this.celebrateAt(rect.left + p.x, rect.top + p.y, 7)
  }

  /* --------------------- entering flight --------------------- */

  /** Animate a newborn firefly from `from` (client px) into the jar. */
  launchWish(wishId, from, onArrive, colorHex) {
    const mouth = this.mouthClient()
    const rect = this.jarCanvas.getBoundingClientRect()
    const local = this._randomJarPoint()
    const target = { x: rect.left + local.x, y: rect.top + local.y }
    const mid1 = { x: from.x + (mouth.x - from.x) * 0.25, y: from.y - rand(90, 170) }
    const mid2 = { x: mouth.x + rand(-40, 40), y: mouth.y - rand(30, 80) }
    this.entering = {
      wishId, t0: performance.now(), dur: this.reduced ? 700 : 2400,
      p0: from, p1: mid1, p2: mid2, p3: target, onArrive,
      phase: rand(0, TAU),
      color: colorHex || null,
      sprite: colorHex ? this.spriteForColor(colorHex) : this._randomSprite(),
    }
  }

  _bezier(e, t) {
    const u = 1 - t
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
    return {
      x: a * e.p0.x + b * e.p1.x + c * e.p2.x + d * e.p3.x,
      y: a * e.p0.y + b * e.p1.y + c * e.p2.y + d * e.p3.y,
    }
  }

  /* ------------------------- the burst ------------------------- */

  /** Every jar firefly escapes into the night sky. */
  burst() {
    const mouth = this.mouthClient()
    const entries = [...this.jarFlies.entries()]
    this.jarFlies.clear()
    if (!entries.length) return
    const cap = 110
    const step = Math.max(1, Math.floor(entries.length / cap))
    for (let i = 0; i < entries.length; i += step) {
      const [wishId, src] = entries[i]
      const ang = rand(-Math.PI * 0.85, -Math.PI * 0.15) // mostly upward
      const spd = rand(30, 140)
      this.freeFlies.push({
        wishId,
        x: mouth.x + rand(-14, 14),
        y: mouth.y + rand(-6, 10),
        vx: Math.cos(ang) * spd * rand(0.4, 1.15),
        vy: Math.sin(ang) * spd,
        phase: rand(0, TAU),
        flareSpeed: rand(0.45, 1.25),
        size: rand(9, 16),
        sprite: src?.sprite || this._randomSprite(),
        seed: Math.random() * 1000,
        speed: rand(6, 15),
      })
    }
    this._burstSparkles(mouth)
  }

  /** Decorative free flies (sampled) for the opened-jar sky. */
  seedFreeFlies(wishes, max = 70) {
    if (this.freeFlies.length) return
    const pick = wishes.filter((_, i) => i % Math.max(1, Math.floor(wishes.length / max)) === 0)
    for (const w of pick) {
      this.freeFlies.push({
        wishId: w.id,
        x: rand(0, this.W), y: rand(0, this.H),
        vx: rand(-8, 8), vy: rand(-6, 6),
        phase: rand(0, TAU), flareSpeed: rand(0.45, 1.25),
        size: rand(8, 15),
        sprite: w.color ? this.spriteForColor(w.color) : this._randomSprite(),
        seed: Math.random() * 1000, speed: rand(5, 13),
      })
    }
  }

  clearFreeFlies() { this.freeFlies = [] }

  /** Put every free fly back inside the jar (demo reset). */
  gatherIntoJar(wishes) {
    this.freeFlies = []
    this.jarFlies.clear()
    this.syncJarWishes(wishes)
  }

  _burstSparkles(from) {
    for (let i = 0; i < 56; i++) {
      const ang = rand(0, TAU), spd = rand(24, 200)
      const r = Math.random()
      this.sparkles.push({
        x: from.x, y: from.y,
        vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 50,
        life: 1, decay: rand(0.3, 0.65), size: rand(1.6, 4.4),
        kind: r < 0.22 ? 'heart' : r < 0.55 ? 'star' : 'dot',
      })
    }
  }

  /* ---------------------------- drawing helpers ---------------------------- */

  _drawGlow(ctx, x, y, size, alpha, sprite) {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
    ctx.drawImage(sprite || this.sprite, x - size / 2, y - size / 2, size, size)
    ctx.globalAlpha = 1
  }

  /* tiny four-point star */
  _drawStar(ctx, x, y, r, alpha) {
    ctx.save()
    ctx.translate(x, y)
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
    ctx.fillStyle = '#fff3cf'
    ctx.beginPath()
    ctx.moveTo(0, -r)
    ctx.quadraticCurveTo(0, 0, r, 0)
    ctx.quadraticCurveTo(0, 0, 0, r)
    ctx.quadraticCurveTo(0, 0, -r, 0)
    ctx.quadraticCurveTo(0, 0, 0, -r)
    ctx.fill()
    ctx.restore()
  }

  /* tiny soft heart */
  _drawHeart(ctx, x, y, s, alpha) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(s / 10, s / 10)
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
    ctx.fillStyle = '#ffb7c9'
    ctx.beginPath()
    ctx.moveTo(0, 3.2)
    ctx.bezierCurveTo(-5.5, -0.5, -3.4, -4.6, 0, -2.1)
    ctx.bezierCurveTo(3.4, -4.6, 5.5, -0.5, 0, 3.2)
    ctx.fill()
    ctx.restore()
  }

  _pulse(f, t) {
    const s = 0.84 + 0.16 * Math.sin(t * 0.001 * f.flareSpeed + f.phase)
    const flare = Math.pow(Math.max(0, Math.sin(t * 0.00055 * f.flareSpeed + f.phase * 1.7)), 8)
    return { scale: s + flare * 0.3, alpha: 0.34 + 0.38 * (s - 0.84) * 3 + flare * 0.28, flare }
  }

  /* ---------------------------- frame ---------------------------- */

  frame(t, dt) {
    this._drawSky(t, dt)
    this._drawJar(t, dt)
    this.onFrame?.(t)
  }

  _drawSky(t, dt) {
    const ctx = this.skyCtx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, this.W, this.H)

    // stars — quiet and faint
    for (const s of this.stars) {
      const a = 0.12 + 0.34 * (0.5 + 0.5 * Math.sin(t * 0.001 * s.speed + s.phase))
      ctx.globalAlpha = a
      ctx.fillStyle = s.warm ? '#ffe6b0' : '#dbe7ff'
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.r, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    // dust motes drifting through the room light
    for (const d of this.dust) {
      d.x += (d.vx + Math.sin(t * 0.0004 + d.phase) * 2) * dt
      d.y += d.vy * dt
      if (d.x < -6) d.x = this.W + 6; if (d.x > this.W + 6) d.x = -6
      if (d.y < -6) d.y = this.H + 6; if (d.y > this.H + 6) d.y = -6
      ctx.globalAlpha = 0.04 + 0.05 * (0.5 + 0.5 * Math.sin(t * 0.001 + d.phase))
      ctx.fillStyle = '#ffdf9e'
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill()
    }
    ctx.globalAlpha = 1

    // free-flying fireflies (after the jar opens) — soft screen blending
    ctx.globalCompositeOperation = 'screen'
    for (const f of this.freeFlies) {
      f.vx += Math.sin(t * 0.0009 + f.seed) * 6 * dt
      f.vy += Math.cos(t * 0.0011 + f.seed * 1.3) * 6 * dt
      const sp = Math.hypot(f.vx, f.vy) || 1
      f.vx += ((f.vx / sp) * f.speed - f.vx) * 0.3 * dt
      f.vy += ((f.vy / sp) * f.speed - f.vy) * 0.3 * dt
      f.x += f.vx * dt; f.y += f.vy * dt
      if (f.x < 20) f.vx += 22 * dt; if (f.x > this.W - 20) f.vx -= 22 * dt
      if (f.y < 20) f.vy += 22 * dt; if (f.y > this.H - 20) f.vy -= 22 * dt
      const p = this._pulse(f, t)
      this._drawGlow(ctx, f.x, f.y, f.size * 2.1 * p.scale, p.alpha * 0.85, f.sprite)
      if (p.flare > 0.55) this._drawStar(ctx, f.x + f.size * 0.7, f.y - f.size * 0.6, 3.4 * p.flare, p.flare * 0.7)
    }

    // entering firefly + its sparkle trail (stars and tiny hearts)
    if (this.entering) {
      const e = this.entering
      const raw = (performance.now() - e.t0) / e.dur
      const k = Math.min(1, raw)
      const ease = k * k * k * (k * (k * 6 - 15) + 10) // smootherstep: gentle at both ends
      const pos = this._bezier(e, ease)
      if (Math.random() < 0.65) {
        const r = Math.random()
        this.sparkles.push({
          x: pos.x + rand(-3, 3), y: pos.y + rand(-3, 3),
          vx: rand(-7, 7), vy: rand(-10, 8),
          life: 1, decay: rand(0.7, 1.4), size: rand(1.6, 3.8),
          kind: r < 0.3 ? 'heart' : r < 0.72 ? 'star' : 'dot',
        })
      }
      const p = this._pulse({ flareSpeed: 1.1, phase: e.phase }, t)
      this._drawGlow(ctx, pos.x, pos.y, 24 * p.scale + 8, 0.85, e.sprite)
      ctx.globalCompositeOperation = 'source-over'
      this._drawStar(ctx, pos.x, pos.y, 3.2, 0.8)
      ctx.globalCompositeOperation = 'screen'
      if (k >= 1) {
        const done = this.entering
        this.entering = null
        const rect = this.jarCanvas.getBoundingClientRect()
        const local = { x: e.p3.x - rect.left, y: e.p3.y - rect.top }
        const fly = this._newJarFly(local.x, local.y, done.color)
        fly.sprite = done.sprite
        fly.vx = rand(-5, 5); fly.vy = rand(1, 8)
        this.jarFlies.set(done.wishId, fly)
        this.celebrateAt(e.p3.x, e.p3.y, 10)
        done.onArrive?.(done.wishId)
      }
    }
    ctx.globalCompositeOperation = 'source-over'

    // sparkles / stars / hearts from trails and celebrations
    this.sparkles = this.sparkles.filter((s) => s.life > 0)
    for (const s of this.sparkles) {
      s.x += s.vx * dt; s.y += s.vy * dt
      s.vy -= 6 * dt // hearts and stars float upward, gently
      s.vx *= 0.98; s.vy *= 0.985
      s.life -= s.decay * dt
      const a = Math.max(0, Math.min(1, s.life)) * 0.85
      if (s.kind === 'heart') this._drawHeart(ctx, s.x, s.y, s.size * 2, a)
      else if (s.kind === 'star') this._drawStar(ctx, s.x, s.y, s.size, a)
      else {
        ctx.globalAlpha = a
        ctx.fillStyle = '#ffd98c'
        ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 0.55, 0, TAU); ctx.fill()
        ctx.globalAlpha = 1
      }
    }
  }

  _drawJar(t, dt) {
    const ctx = this.jarCtx
    const b = this.bounds
    if (!b) return
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)

    // fade previous frame -> very soft, short trails
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = 'rgba(0,0,0,0.24)'
    ctx.fillRect(0, 0, this.jarW, this.jarH)
    ctx.globalCompositeOperation = 'screen'

    const px = this.pointer.x, py = this.pointer.y
    for (const [id, f] of this.jarFlies) {
      // dreamy wander
      f.vx += Math.sin(t * 0.0011 + f.seed) * 8 * dt
      f.vy += Math.cos(t * 0.0013 + f.seed * 1.7) * 8 * dt

      const dx = f.x - px, dy = f.y - py
      const pd = Math.hypot(dx, dy)
      if (pd < 64 && pd > 0.01) {
        // shy away from a close fingertip…
        const force = (1 - pd / 64) * 150 * dt
        f.vx += (dx / pd) * force
        f.vy += (dy / pd) * force
      } else if (f.curious && pd < 125 && pd > 28) {
        // …but curious ones drift a little closer to say hello
        f.vx -= (dx / pd) * 16 * dt
        f.vy -= (dy / pd) * 16 * dt
      }

      // ease toward this firefly's cruising speed
      const sp = Math.hypot(f.vx, f.vy) || 1
      f.vx += ((f.vx / sp) * f.speed - f.vx) * 0.35 * dt
      f.vy += ((f.vy / sp) * f.speed - f.vy) * 0.35 * dt

      f.x += f.vx * dt
      f.y += f.vy * dt

      // soft glass walls
      const m = 10
      if (f.x < b.l + m) { f.x = b.l + m; f.vx = Math.abs(f.vx) * 0.7 }
      if (f.x > b.r - m) { f.x = b.r - m; f.vx = -Math.abs(f.vx) * 0.7 }
      if (f.y < b.t + m) { f.y = b.t + m; f.vy = Math.abs(f.vy) * 0.7 }
      if (f.y > b.b - m) { f.y = b.b - m; f.vy = -Math.abs(f.vy) * 0.7 }

      const p = this._pulse(f, t)
      const hovered = id === this.hoverId
      const glowSize = f.size * (hovered ? 2.9 : 2.0) * p.scale
      this._drawGlow(ctx, f.x, f.y, glowSize, hovered ? p.alpha + 0.22 : p.alpha, f.sprite)
      // tiny bright heart-of-light core
      ctx.globalAlpha = 0.75 * p.alpha + (hovered ? 0.2 : 0)
      ctx.fillStyle = '#fff8e2'
      ctx.beginPath()
      ctx.arc(f.x, f.y, 1.15 * p.scale + 0.4, 0, TAU)
      ctx.fill()
      ctx.globalAlpha = 1
      // an occasional twinkle star when a fly flares
      if (p.flare > 0.5) {
        this._drawStar(ctx, f.x + f.size * 0.55, f.y - f.size * 0.5, 3 * p.flare, p.flare * 0.65)
      }
    }
    ctx.globalCompositeOperation = 'source-over'
  }
}
