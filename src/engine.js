/* ------------------------------------------------------------------ */
/*  Firefly engine — night sky, jar fireflies, entering-flight,       */
/*  the midnight burst. One rAF loop, pre-rendered glow sprite.       */
/* ------------------------------------------------------------------ */

const TAU = Math.PI * 2
const rand = (a, b) => a + Math.random() * (b - a)

/* Jar interior, as fractions of the jar box (matches the SVG art). */
const JAR_BOUNDS = { l: 0.225, r: 0.775, t: 0.275, b: 0.875 }
const MOUTH = { x: 0.5, y: 0.19 }

function makeGlowSprite() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,248,214,1)')
  grad.addColorStop(0.22, 'rgba(255,222,138,0.85)')
  grad.addColorStop(0.5, 'rgba(255,186,84,0.32)')
  grad.addColorStop(1, 'rgba(255,170,60,0)')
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
    this.sprite = makeGlowSprite()
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.jarFlies = new Map() // wishId -> fly (jar-local coords)
    this.freeFlies = []       // screen-wide flies (after opening)
    this.entering = null
    this.sparkles = []
    this.pointer = { x: -9999, y: -9999 }
    this.stars = []
    this.dust = []
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    this.onFrame = null // optional hook(t) each frame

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
    const starCount = Math.min(190, Math.floor((this.W * this.H) / 9000))
    this.stars = Array.from({ length: starCount }, () => ({
      x: Math.random() * this.W,
      y: Math.random() * this.H * 0.92,
      r: rand(0.4, 1.5),
      phase: rand(0, TAU),
      speed: rand(0.4, 1.6),
      warm: Math.random() < 0.25,
    }))
    this.dust = Array.from({ length: 42 }, () => ({
      x: Math.random() * this.W,
      y: Math.random() * this.H,
      r: rand(1, 3.2),
      vx: rand(-4, 4),
      vy: rand(-3, 1),
      phase: rand(0, TAU),
    }))
  }

  /* ------------------------- fly management ------------------------ */

  _newJarFly(x, y) {
    return {
      x, y,
      vx: rand(-9, 9), vy: rand(-7, 7),
      speed: rand(9, 26) * (this.reduced ? 0.4 : 1),
      phase: rand(0, TAU),
      flareSpeed: rand(0.7, 2.1),
      size: rand(13, 24),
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
        this.jarFlies.set(w.id, this._newJarFly(p.x, p.y))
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
    let best = null, bestD = 34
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

  /** Gentle scatter from a jar tap (glass ripple). */
  scatterAt(cx, cy, radius = 90) {
    const p = this.jarLocalFromClient(cx, cy)
    for (const f of this.jarFlies.values()) {
      const dx = f.x - p.x, dy = f.y - p.y
      const d = Math.hypot(dx, dy) || 1
      if (d < radius) {
        const force = (1 - d / radius) * 140
        f.vx += (dx / d) * force
        f.vy += (dy / d) * force
      }
    }
  }

  /* --------------------- entering flight --------------------- */

  /** Animate a newborn firefly from `from` (client px) into the jar. */
  launchWish(wishId, from, onArrive) {
    const mouth = this.mouthClient()
    const rect = this.jarCanvas.getBoundingClientRect()
    const local = this._randomJarPoint()
    const target = { x: rect.left + local.x, y: rect.top + local.y }
    const mid1 = { x: from.x + (mouth.x - from.x) * 0.25, y: from.y - rand(90, 170) }
    const mid2 = { x: mouth.x + rand(-40, 40), y: mouth.y - rand(30, 80) }
    this.entering = {
      wishId, t0: performance.now(), dur: this.reduced ? 700 : 1900,
      p0: from, p1: mid1, p2: mid2, p3: target, onArrive,
      phase: rand(0, TAU),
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
      const [wishId] = entries[i]
      const ang = rand(-Math.PI * 0.85, -Math.PI * 0.15) // mostly upward
      const spd = rand(40, 190)
      this.freeFlies.push({
        wishId,
        x: mouth.x + rand(-14, 14),
        y: mouth.y + rand(-6, 10),
        vx: Math.cos(ang) * spd * rand(0.4, 1.15),
        vy: Math.sin(ang) * spd,
        phase: rand(0, TAU),
        flareSpeed: rand(0.7, 2),
        size: rand(14, 26),
        seed: Math.random() * 1000,
        speed: rand(10, 26),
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
        vx: rand(-12, 12), vy: rand(-9, 9),
        phase: rand(0, TAU), flareSpeed: rand(0.7, 2),
        size: rand(12, 24), seed: Math.random() * 1000, speed: rand(9, 24),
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
    for (let i = 0; i < 80; i++) {
      const ang = rand(0, TAU), spd = rand(30, 260)
      this.sparkles.push({
        x: from.x, y: from.y,
        vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 60,
        life: 1, decay: rand(0.25, 0.6), size: rand(1.5, 4),
      })
    }
  }

  /* ---------------------------- frame ---------------------------- */

  frame(t, dt) {
    this._drawSky(t, dt)
    this._drawJar(t, dt)
    this.onFrame?.(t)
  }

  _drawGlow(ctx, x, y, size, alpha) {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
    ctx.drawImage(this.sprite, x - size / 2, y - size / 2, size, size)
    ctx.globalAlpha = 1
  }

  _pulse(f, t) {
    const s = 0.72 + 0.28 * Math.sin(t * 0.001 * f.flareSpeed + f.phase)
    const flare = Math.pow(Math.max(0, Math.sin(t * 0.0006 * f.flareSpeed + f.phase * 1.7)), 6)
    return { scale: s + flare * 0.55, alpha: 0.55 + 0.45 * Math.min(1, s + flare) }
  }

  _drawSky(t, dt) {
    const ctx = this.skyCtx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, this.W, this.H)

    // stars
    for (const s of this.stars) {
      const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.001 * s.speed + s.phase))
      ctx.globalAlpha = a
      ctx.fillStyle = s.warm ? '#ffe6b0' : '#dbe7ff'
      ctx.beginPath()
      ctx.arc(s.x, s.y, s.r, 0, TAU)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    // dust motes drifting through the room light
    for (const d of this.dust) {
      d.x += (d.vx + Math.sin(t * 0.0004 + d.phase) * 3) * dt
      d.y += d.vy * dt
      if (d.x < -6) d.x = this.W + 6; if (d.x > this.W + 6) d.x = -6
      if (d.y < -6) d.y = this.H + 6; if (d.y > this.H + 6) d.y = -6
      ctx.globalAlpha = 0.05 + 0.07 * (0.5 + 0.5 * Math.sin(t * 0.001 + d.phase))
      ctx.fillStyle = '#ffdf9e'
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill()
    }
    ctx.globalAlpha = 1

    // free-flying fireflies (after the jar opens)
    ctx.globalCompositeOperation = 'lighter'
    for (const f of this.freeFlies) {
      f.vx += Math.sin(t * 0.0009 + f.seed) * 9 * dt
      f.vy += Math.cos(t * 0.0011 + f.seed * 1.3) * 9 * dt
      const sp = Math.hypot(f.vx, f.vy) || 1
      const target = f.speed
      f.vx += ((f.vx / sp) * target - f.vx) * 0.4 * dt
      f.vy += ((f.vy / sp) * target - f.vy) * 0.4 * dt
      f.x += f.vx * dt; f.y += f.vy * dt
      if (f.x < 20) f.vx += 30 * dt; if (f.x > this.W - 20) f.vx -= 30 * dt
      if (f.y < 20) f.vy += 30 * dt; if (f.y > this.H - 20) f.vy -= 30 * dt
      const p = this._pulse(f, t)
      this._drawGlow(ctx, f.x, f.y, f.size * 2.6 * p.scale, p.alpha * 0.9)
    }

    // entering firefly + its sparkle trail
    if (this.entering) {
      const e = this.entering
      const raw = (performance.now() - e.t0) / e.dur
      const k = Math.min(1, raw)
      const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
      const pos = this._bezier(e, ease)
      if (Math.random() < 0.7) {
        this.sparkles.push({
          x: pos.x + rand(-3, 3), y: pos.y + rand(-3, 3),
          vx: rand(-8, 8), vy: rand(-4, 14),
          life: 1, decay: rand(0.8, 1.6), size: rand(1, 2.6),
        })
      }
      const p = this._pulse({ flareSpeed: 1.6, phase: e.phase }, t)
      this._drawGlow(ctx, pos.x, pos.y, 30 * p.scale + 14, 0.95)
      if (k >= 1) {
        const done = this.entering
        this.entering = null
        const rect = this.jarCanvas.getBoundingClientRect()
        const local = { x: e.p3.x - rect.left, y: e.p3.y - rect.top }
        const fly = this._newJarFly(local.x, local.y)
        fly.vx = rand(-8, 8); fly.vy = rand(2, 12)
        this.jarFlies.set(done.wishId, fly)
        this._burstSparkles({ x: e.p3.x, y: e.p3.y })
        done.onArrive?.(done.wishId)
      }
    }
    ctx.globalCompositeOperation = 'source-over'

    // sparkles
    ctx.globalCompositeOperation = 'lighter'
    this.sparkles = this.sparkles.filter((s) => s.life > 0)
    for (const s of this.sparkles) {
      s.x += s.vx * dt; s.y += s.vy * dt
      s.vy += 26 * dt
      s.vx *= 0.985; s.vy *= 0.985
      s.life -= s.decay * dt
      ctx.globalAlpha = Math.max(0, s.life) * 0.9
      ctx.fillStyle = '#ffd98c'
      ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, TAU); ctx.fill()
    }
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }

  _drawJar(t, dt) {
    const ctx = this.jarCtx
    const b = this.bounds
    if (!b) return
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)

    // fade previous frame -> soft trails
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = 'rgba(0,0,0,0.16)'
    ctx.fillRect(0, 0, this.jarW, this.jarH)
    ctx.globalCompositeOperation = 'lighter'

    const px = this.pointer.x, py = this.pointer.y
    for (const f of this.jarFlies.values()) {
      // organic wander
      f.vx += Math.sin(t * 0.0011 + f.seed) * 14 * dt
      f.vy += Math.cos(t * 0.0013 + f.seed * 1.7) * 14 * dt

      // shy away from the cursor / fingertip
      const dx = f.x - px, dy = f.y - py
      const pd = Math.hypot(dx, dy)
      if (pd < 78 && pd > 0.01) {
        const force = (1 - pd / 78) * 260 * dt
        f.vx += (dx / pd) * force
        f.vy += (dy / pd) * force
      }

      // ease toward this firefly's cruising speed
      const sp = Math.hypot(f.vx, f.vy) || 1
      f.vx += ((f.vx / sp) * f.speed - f.vx) * 0.55 * dt
      f.vy += ((f.vy / sp) * f.speed - f.vy) * 0.55 * dt

      f.x += f.vx * dt
      f.y += f.vy * dt

      // soft glass walls
      const m = 10
      if (f.x < b.l + m) { f.x = b.l + m; f.vx = Math.abs(f.vx) * 0.7 }
      if (f.x > b.r - m) { f.x = b.r - m; f.vx = -Math.abs(f.vx) * 0.7 }
      if (f.y < b.t + m) { f.y = b.t + m; f.vy = Math.abs(f.vy) * 0.7 }
      if (f.y > b.b - m) { f.y = b.b - m; f.vy = -Math.abs(f.vy) * 0.7 }

      const p = this._pulse(f, t)
      this._drawGlow(ctx, f.x, f.y, f.size * 2.4 * p.scale, p.alpha)
      // bright heart
      ctx.globalAlpha = 0.9 * p.alpha
      ctx.fillStyle = '#fff6d8'
      ctx.beginPath()
      ctx.arc(f.x, f.y, 1.6 * p.scale + 0.6, 0, TAU)
      ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.globalCompositeOperation = 'source-over'
  }
}
