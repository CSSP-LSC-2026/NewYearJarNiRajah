import './style.css'
import { JarEngine } from './engine.js'
import { store, escapeHtml, formatDate, NAME_MAX, WISH_MAX, normalizeSpotify, spotifyParts } from './store.js'

/* ------------------------------------------------------------------ */
/*  A Jar Full of Wishes — orchestration                                */
/*  Modes: 'pre' (2026, jar closed, wishes open)                       */
/*         'post-unopened' (2027 first visit: "shall we see…?")        */
/*         'post-opened' (jar open, Explore All Wishes)                */
/* ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id)

/* January 1, 2027, 00:00 Philippine Time (UTC+8) = Dec 31 2026 16:00 UTC */
const TARGET_UTC = Date.UTC(2027, 0, 1, 0, 0, 0) - 8 * 3600 * 1000

const LS_OPENED = 'ajar_opened_2027'
const LS_ADDED = 'ajar_added_wish'
const LS_SOUND = 'ajar_sound_v1'

/* ------------------------------ date state ------------------------------ */

function afterNY() {
  // Preview is temporary per tab (?preview=2027) and never sticks, so a
  // plain visit always shows the live countdown before Jan 1, 2027 (PHT).
  const p = new URLSearchParams(location.search).get('preview')
  if (p === '2027') return true
  if (p === 'live') return false
  return Date.now() >= TARGET_UTC
}

let sessionSawMidnight = false

function derivedMode() {
  if (!afterNY()) return 'pre'
  if (localStorage.getItem(LS_OPENED) === '1' || sessionSawMidnight) return 'post-opened'
  return 'post-unopened'
}

/* ------------------------------ elements ------------------------------ */

const skyCanvas = $('skyCanvas')
const jarCanvas = $('jarCanvas')
const jarWrap = $('jarWrap')
const jarSvg = $('jarSvg')
const jarFloat = jarSvg.parentElement
const rippleEl = $('rippleEl')
const flyLabel = $('flyLabel')
const countLabel = $('countLabel')
const heroTitle = $('heroTitle')
const heroSub = $('heroSub')
const countdownBlock = $('countdownBlock')
const stageView = $('stageView')
const collectionView = $('collectionView')
const adminView = $('adminView')
const midnightOverlay = $('midnightOverlay')
const toastEl = $('toast')

const engine = new JarEngine({ sky: skyCanvas, jarCanvas, jarWrap })

let stageMode = derivedMode()
let view = 'stage'
let jarHasFlies = false
let holdJarSync = false
let midnightBusy = false
let midnightPlayed = false

/* ------------------------------ toast ------------------------------ */

let toastTimer = null
function toast(msg, ms = 3400) {
  toastEl.textContent = msg
  toastEl.classList.remove('hidden')
  requestAnimationFrame(() => toastEl.classList.add('show'))
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show')
    setTimeout(() => toastEl.classList.add('hidden'), 450)
  }, ms)
}

/* ------------------------------ counter ------------------------------ */

function updateCounter() {
  const n = store.visible().length
  const glow = $('jarInnerGlow')
  if (glow) {
    const base = stageMode === 'post-opened' ? 0.16 : Math.min(0.95, 0.38 + n / 42)
    glow.setAttribute('opacity', base.toFixed(2))
  }
  const num = `<span class="count-num">${n}</span>`
  if (stageMode === 'pre') countLabel.innerHTML = `${num} little light${n === 1 ? '' : 's'} inside the jar`
  else if (stageMode === 'post-unopened') countLabel.innerHTML = `${num} wish${n === 1 ? '' : 'es'} are waiting inside`
  else countLabel.innerHTML = `${num} wish${n === 1 ? '' : 'es'} in the sky`
}

/* ------------------------------ jar sync ------------------------------ */

function syncJarFiltered() {
  const enteringId = engine.entering?.wishId
  const list = store.visible().filter((w) => w.id !== enteringId)
  engine.syncJarWishes(list)
}

store.onChange(() => {
  updateCounter()
  if (jarHasFlies && !holdJarSync) syncJarFiltered()
  if (view === 'collection') renderCollection()
  if (!adminView.classList.contains('hidden')) renderAdmin()
  preloadSongHosts() // keep the hidden song players warm (no-op if none exist yet)
})

/* --------------------------- stage modes --------------------------- */

function swapText(el, text, html = false) {
  if (html) { if (el.innerHTML === text) return; el.innerHTML = text }
  else { if (el.textContent === text) return; el.textContent = text }
  el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap')
}

function hasAddedWish() { try { return localStorage.getItem(LS_ADDED) === '1' } catch { return false } }

function markAddedWish() {
  try { localStorage.setItem(LS_ADDED, '1') } catch { /* this visit only */ }
  refreshOpenGate()
}

/* After New Year, the jar opens only for a visitor who has released their
   own wish first: "Release a Wish" appears, and once added, it swaps to
   "Open the Jar". */
function refreshOpenGate() {
  if (stageMode !== 'post-unopened') return
  const added = hasAddedWish()
  $('releaseBtn')?.classList.toggle('hidden', added)
  $('openJarBtn')?.classList.toggle('hidden', !added)
  swapText(heroSub, added ? 'Shall we see what we wished for?' : 'Add your wish first, then open the jar.')
}

function setStageMode(mode) {
  stageMode = mode
  const releaseBtn = $('releaseBtn'), openBtn = $('openJarBtn'), exploreBtn = $('exploreBtn'), releaseBtn2 = $('releaseBtn2')

  if (mode === 'pre') {
    countdownBlock.classList.remove('hidden', 'fading')
    swapText(heroTitle, 'A Little Light for the Year Ahead.')
    heroSub.innerHTML = 'Tap a firefly to read its wish.'
    releaseBtn.classList.remove('hidden')
    openBtn.classList.add('hidden')
    exploreBtn.classList.add('hidden')
    jarSvg.classList.remove('lid-open')
    document.body.classList.remove('brighten')
    if (!jarHasFlies) { engine.gatherIntoJar(store.visible()); jarHasFlies = true }
  } else if (mode === 'post-unopened') {
    countdownBlock.classList.add('hidden')
    swapText(heroTitle, 'The year has changed.')
    releaseBtn2.classList.add('hidden')
    exploreBtn.classList.add('hidden')
    jarSvg.classList.remove('lid-open')
    document.body.classList.remove('brighten')
    if (!jarHasFlies) { engine.gatherIntoJar(store.visible()); jarHasFlies = true }
    refreshOpenGate()
  } else {
    // post-opened
    countdownBlock.classList.add('hidden')
    swapText(heroTitle, 'The jar has opened.')
    swapText(heroSub, 'Tap Explore to read them all.')
    releaseBtn.classList.add('hidden')
    releaseBtn2.classList.remove('hidden')
    openBtn.classList.add('hidden')
    exploreBtn.classList.remove('hidden')
    jarSvg.classList.add('lid-open')
    document.body.classList.add('brighten')
    if (jarHasFlies) { engine.burst(); jarHasFlies = false }
    engine.seedFreeFlies(store.visible())
  }
  updateCounter()
}

function showStage() {
  view = 'stage'
  collectionView.classList.add('hidden')
  stageView.classList.remove('hidden')
  setStageMode(derivedMode())
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ------------------------------ countdown ------------------------------ */

const cdEls = { d: $('cdDays'), h: $('cdHours'), m: $('cdMins'), s: $('cdSecs') }
const pad2 = (n) => String(n).padStart(2, '0')

function tickCountdown() {
  if (stageMode === 'pre' && !midnightBusy) countdownBlock.classList.remove('hidden', 'fading')
  const diff = TARGET_UTC - Date.now()
  if (diff <= 0) {
    cdEls.d.textContent = cdEls.h.textContent = cdEls.m.textContent = cdEls.s.textContent = '00'
    if (!midnightPlayed && stageMode === 'pre') {
      midnightPlayed = true
      playMidnight()
    }
    return
  }
  const d = Math.floor(diff / 86400000)
  const h = Math.floor(diff / 3600000) % 24
  const m = Math.floor(diff / 60000) % 60
  const s = Math.floor(diff / 1000) % 60
  cdEls.d.textContent = pad2(d)
  cdEls.h.textContent = pad2(h)
  cdEls.m.textContent = pad2(m)
  cdEls.s.textContent = pad2(s)
}

/* ------------------------- the midnight ceremony ------------------------- */

function playMidnight() {
  if (midnightBusy) return
  midnightBusy = true
  closeWishPop()
  labelWishId = null; hoverWishId = null

  if (view === 'collection') {
    view = 'stage'
    collectionView.classList.add('hidden')
    stageView.classList.remove('hidden')
  }

  document.body.classList.add('brighten')
  countdownBlock.classList.add('fading')
  setTimeout(() => countdownBlock.classList.add('hidden'), 1300)

  setTimeout(() => {
    jarSvg.classList.add('lid-open')
    twinkle(true)
  }, 650)

  setTimeout(() => {
    engine.burst()
    jarHasFlies = false
  }, 1150)

  midnightOverlay.classList.remove('hidden')
  midnightOverlay.classList.remove('show', 'play')
  void midnightOverlay.offsetWidth
  midnightOverlay.classList.add('show', 'play')

  setTimeout(() => {
    midnightOverlay.classList.remove('show', 'play')
    setTimeout(() => midnightOverlay.classList.add('hidden'), 850)
  }, 7000)

  sessionSawMidnight = true
  setTimeout(() => {
    setStageMode('post-opened')
    midnightBusy = false
  }, 7100)
}

/* ------------------------------ open / explore ------------------------------ */

function openTheJar() {
  if (midnightBusy) return
  localStorage.setItem(LS_OPENED, '1')
  document.body.classList.add('brighten')
  jarSvg.classList.add('lid-open')
  twinkle(true)
  setTimeout(() => {
    engine.burst()
    jarHasFlies = false
    stageMode = 'post-opened'
    updateCounter()
  }, 700)
  toast('Every light you wished for is finding its way into the sky…', 2800)
  setTimeout(showCollection, 2400)
}

function showCollection() {
  closeWishPop()
  view = 'collection'
  stageView.classList.add('hidden')
  collectionView.classList.remove('hidden')
  renderCollection()
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/* ------------------------------ collection ------------------------------ */

let shuffleSeed = 1
const wishSearch = $('wishSearch')

function hashRand(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  h = (h ^ shuffleSeed * 2654435761) >>> 0
  return ((h % 10000) / 10000)
}

function renderCollection() {
  const q = (wishSearch.value || '').trim().toLowerCase()
  const all = store.visible()
  const list = q
    ? all.filter((w) => w.name.toLowerCase().includes(q) || w.wish.toLowerCase().includes(q))
    : all

  $('collectionCount').innerHTML =
    `<strong>${all.length}</strong> wish${all.length === 1 ? '' : 'es'} from 2026`

  const grid = $('wishGrid')
  grid.innerHTML = list.map((w, i) => {
    const r1 = hashRand(w.id + 'r'), r2 = hashRand(w.id + 'd')
    const rot = (r1 * 4.4 - 2.2).toFixed(2)
    const dy = Math.floor(r2 * 14)
    const delay = Math.min(i * 0.05, 0.9).toFixed(2)
    return `
      <article class="wish-note" tabindex="0" role="button" data-wish-id="${escapeHtml(w.id)}"
        style="--rot:${rot}deg;--dy:${dy}px;--delay:${delay}s"
        aria-label="Wish from ${escapeHtml(w.name)}">
        <p class="wish-note-text">${escapeHtml(w.wish)}</p>
        <p class="wish-note-name">— ${escapeHtml(w.name)}</p>
        <p class="wish-note-date">${escapeHtml(formatDate(w.createdAt))}</p>
        ${w.spotifyUrl ? '<p class="wish-note-song">&#9834; has a song</p>' : ''}
      </article>`
  }).join('')

  $('collectionEmpty').classList.toggle('hidden', list.length > 0)

  grid.querySelectorAll('.wish-note').forEach((el) => {
    const open = () => {
      const w = store.byId(el.dataset.wishId)
      if (w) openReader(w)
    }
    el.addEventListener('click', open)
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } })
  })
}

wishSearch.addEventListener('input', renderCollection)
$('shuffleBtn').addEventListener('click', () => { shuffleSeed = Date.now() % 100000; renderCollection() })
$('backToJarBtn').addEventListener('click', showStage)

/* ------------------------------ Spotify playback ------------------------------ */
/* Pressing a firefly (or a collection note) IS the play signal. A Spotify
   player is pre-loaded inside each card, so mountSong() — called
   synchronously from that very press — can load the wish's song and call
   play() in the same tick. Browsers only allow sound right after a real
   press, which is exactly why the player waits warm and hidden: no extra
   button, the press itself starts the song. Closing a card pauses it.   */

let spotifyApiPromise = null
let activeController = null
let songToken = 0

/* Placeholder track used only to warm the hidden players at page load.
   It is never played and never seen — the cards stay shut until a press. */
const SPOTIFY_WARM_URI = 'spotify:track:0VjIjW4GlUZAMYd2vXMi3b'

/* One persistent player per card (firefly pop card + collection reader),
   kept alive across opens so every press after the first can play
   instantly, inside the click itself. */
const songHosts = new Map()
function songHost(container) {
  if (!songHosts.has(container)) {
    songHosts.set(container, { el: null, controller: null, ready: false, creating: false, want: null, fallback: false })
  }
  return songHosts.get(container)
}

function loadSpotifyApi() {
  if (window.Spotify?.createController) return Promise.resolve(window.Spotify)
  if (spotifyApiPromise) return spotifyApiPromise
  spotifyApiPromise = new Promise((resolve, reject) => {
    const prev = window.onSpotifyIframeApiReady
    window.onSpotifyIframeApiReady = (api) => { if (prev) prev(api); resolve(api) }
    const s = document.createElement('script')
    s.src = 'https://open.spotify.com/embed/iframe-api/v1'
    s.async = true
    s.onerror = () => { spotifyApiPromise = null; reject(new Error('spotify api blocked')) }
    document.head.appendChild(s)
    setTimeout(() => { spotifyApiPromise = null; reject(new Error('spotify api timeout')) }, 6000)
  })
  return spotifyApiPromise
}

function pauseActiveSong() {
  try { activeController?.pause() } catch { /* already gone */ }
  activeController = null
}

function stopSong() {
  songToken++
  pauseActiveSong()
  // Keep the warm players mounted (hidden) for the next press — pause only.
  document.querySelectorAll('.wish-pop-song, .reader-song').forEach((el) => el.classList.remove('song-on'))
}

function loadUriInto(controller, uri) {
  try {
    if (typeof controller.loadEntity === 'function') controller.loadEntity(uri)
    else if (typeof controller.loadUri === 'function') controller.loadUri(uri)
    else if (typeof controller.load === 'function') controller.load(uri)
  } catch { /* the player's own controls still work */ }
}

/* Load the song and press play — called from inside the firefly press. */
function playController(controller, token, uri) {
  activeController = controller
  if (uri) loadUriInto(controller, uri)
  try { controller.play() } catch { /* retries below */ }
  // The embed sometimes needs a moment to finish loading the track before
  // play() sticks; retry twice while the press is still warm.
  for (const ms of [350, 900]) {
    setTimeout(() => {
      if (token === songToken && activeController === controller) {
        try { controller.play() } catch { /* ignore */ }
      }
    }, ms)
  }
}

/* Make sure a card's player exists. With `play` given, start that song as
   soon as the player is ready; without it, just warm the player silently. */
function ensureHostPlayer(container, play = null) {
  const host = songHost(container)
  if (host.fallback) { container.innerHTML = ''; host.el = null; host.fallback = false }
  if (host.controller && host.ready) {
    if (play) playController(host.controller, play.token, play.uri)
    return
  }
  if (play) host.want = play
  if (host.creating) return
  if (!host.el) {
    const el = document.createElement('div')
    el.className = 'spotify-embed'
    container.appendChild(el)
    host.el = el
  }
  host.creating = true
  loadSpotifyApi()
    .then((api) => {
      try {
        api.createController(
          host.el,
          { width: '100%', height: 80, uri: play?.uri || SPOTIFY_WARM_URI },
          (controller) => {
            host.creating = false
            host.controller = controller
            host.ready = true
            const want = host.want
            host.want = null
            if (want && want.token === songToken) playController(controller, want.token, want.uri)
            else { try { controller.pause() } catch { /* warming only — stay silent */ } }
          },
        )
      } catch {
        host.creating = false
        mountFallback(container, host)
      }
    })
    .catch(() => {
      host.creating = false
      mountFallback(container, host)
    })
}

/* Plain embed iframe, used only when Spotify's IFrame API is blocked. */
function mountFallback(container, host) {
  const want = host.want
  host.want = null
  if (!want || want.token !== songToken || !container.classList.contains('song-on')) return
  const parts = spotifyParts(want.uri)
  if (!parts || !host.el) return
  host.fallback = true
  host.el.innerHTML = `<iframe title="Spotify preview" src="https://open.spotify.com/embed/${parts.type}/${parts.id}?utm_source=generator&theme=0" width="100%" height="80" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>`
}

function mountSong(container, url) {
  if (!container) return
  const parts = spotifyParts(url)
  if (!parts) { container.classList.remove('song-on'); return }
  const token = ++songToken
  pauseActiveSong()
  container.classList.add('song-on')
  ensureHostPlayer(container, { token, uri: `spotify:${parts.type}:${parts.id}` })
}

/* Warm both hidden players early (only when a song actually exists), so
   the very first firefly press can start its song in the same tick. */
function preloadSongHosts() {
  if (!store.visible().some((w) => w.spotifyUrl)) return
  for (const id of ['wishPopSong', 'readerSong']) {
    const container = $(id)
    if (container) ensureHostPlayer(container)
  }
}

/* reader modal */
const readerModal = $('readerModal')
function openReader(w) {
  $('readerText').textContent = w.wish
  $('readerName').textContent = w.name
  $('readerDate').textContent = formatDate(w.createdAt)
  readerModal.classList.remove('hidden')
  if (w.spotifyUrl) mountSong($('readerSong'), w.spotifyUrl)
  else stopSong()
}
function closeReader() { stopSong(); readerModal.classList.add('hidden') }
$('readerClose').addEventListener('click', closeReader)
readerModal.addEventListener('click', (e) => { if (e.target === readerModal) closeReader() })

/* ------------------------------ wish modal ------------------------------ */

const wishModal = $('wishModal')
const wishForm = $('wishForm')
const nameInput = $('nameInput')
const wishInput = $('wishInput')
const formError = $('formError')
const submitBtn = $('submitWishBtn')
let modalOpenedAt = 0
let submitting = false

function updateCounts() {
  $('nameCount').textContent = `${nameInput.value.length}/${NAME_MAX}`
  $('wishCount').textContent = `${wishInput.value.length}/${WISH_MAX}`
}
nameInput.addEventListener('input', updateCounts)
wishInput.addEventListener('input', updateCounts)

/* firefly color picker */
let selectedColor = '#ffd166'
function setColor(hex, name) {
  selectedColor = hex
  document.querySelectorAll('.swatch[data-color]').forEach((el) => {
    el.classList.toggle('selected', el.dataset.color.toLowerCase() === String(hex).toLowerCase())
  })
  $('colorName').textContent = name || 'Your own color'
}
$('colorRow')?.addEventListener('click', (e) => {
  const b = e.target.closest('.swatch[data-color]')
  if (b) setColor(b.dataset.color, b.dataset.name)
})
$('colorCustom')?.addEventListener('input', (e) => setColor(e.target.value, 'Your own color'))

function resetWishForm() {
  wishForm.reset()
  updateCounts()
  setColor('#ffd166', 'Honey gold')
  const custom = $('colorCustom'); if (custom) custom.value = '#ffe9a8'
}

function openWishModal() {
  modalOpenedAt = Date.now()
  formError.textContent = ''
  wishModal.classList.remove('hidden')
  setTimeout(() => nameInput.focus({ preventScroll: true }), 60)
}

function closeWishModal() {
  wishModal.classList.add('hidden')
  submitting = false
  submitBtn.disabled = false
}

$('releaseBtn').addEventListener('click', openWishModal)
$('releaseBtn2')?.addEventListener('click', openWishModal)
$('wishModalClose').addEventListener('click', closeWishModal)
wishModal.addEventListener('click', (e) => { if (e.target === wishModal) closeWishModal() })

wishForm.addEventListener('submit', (e) => {
  e.preventDefault()
  if (submitting) return // guard against double-clicks
  submitting = true
  submitBtn.disabled = true
  formError.textContent = ''

  const fromEl = submitBtn.getBoundingClientRect()
  const cardRect = wishModal.querySelector('.modal-card').getBoundingClientRect()
  const from = { x: (fromEl.left + fromEl.right) / 2 || (cardRect.left + cardRect.right) / 2, y: (fromEl.top + fromEl.bottom) / 2 || (cardRect.top + cardRect.bottom) / 2 }

  // Spam niceties: honeypot + impossibly-fast submissions are quietly dropped.
  const isBot = $('hpField').value.length > 0 || (Date.now() - modalOpenedAt < 1400 && wishInput.value.length > 0 && Date.now() - modalOpenedAt < 1400 && nameInput.value.length > 0 && Date.now() - modalOpenedAt < 900)
  if (isBot) {
    closeWishModal()
    resetWishForm()
    toast('Your light is traveling to the jar…')
    return
  }

  const songRaw = $('spotifyInput').value.trim()
  if (songRaw && !normalizeSpotify(songRaw)) {
    submitting = false
    submitBtn.disabled = false
    formError.textContent = 'That Spotify link does not look right \u2014 paste a song link like open.spotify.com/track/\u2026'
    return
  }

  holdJarSync = true
  const res = store.addWish({ name: nameInput.value, wish: wishInput.value, color: selectedColor, spotifyUrl: songRaw || undefined })
  if (!res.ok) {
    holdJarSync = false
    submitting = false
    submitBtn.disabled = false
    formError.textContent = res.error
    return
  }

  const newWish = res.wish
  resetWishForm()
  closeWishModal()

  if (res.held || newWish.status === 'held') {
    holdJarSync = false
    toast('Thank you — your light is being prepared by the keeper of the jar.')
    return
  }

  markAddedWish() // unlocks "Open the Jar" after New Year
  engine.launchWish(newWish.id, from, (wishId) => {
    labelWishId = wishId
    labelUntil = Date.now() + 3200
    twinkle(false)
    refreshOpenGate()
  }, newWish.color)
  holdJarSync = false
  syncJarFiltered()
  toast(`${newWish.name}, your wish is becoming a firefly…`, 3800)
})

/* ------------------------------ firefly labels & pop card ------------------------------ */

let labelWishId = null
let labelUntil = 0
let hoverWishId = null

engine.onFrame = () => {
  const id = Date.now() < labelUntil ? labelWishId : hoverWishId
  if (!id || view !== 'stage') { flyLabel.classList.remove('show'); return }
  const pos = engine.flyClientPos(id)
  const w = store.byId(id)
  if (!pos || !w) { flyLabel.classList.remove('show'); return }
  flyLabel.textContent = w.name
  flyLabel.style.left = pos.x + 'px'
  flyLabel.style.top = pos.y + 'px'
  flyLabel.classList.add('show')
}

const wishPop = $('wishPop')
let popWishId = null

function openWishPop(wishId, cx, cy) {
  const w = store.byId(wishId)
  if (!w) return
  popWishId = wishId
  $('wishPopText').textContent = `“${w.wish}”`
  $('wishPopName').textContent = w.name
  $('wishPopDate').textContent = formatDate(w.createdAt)
  const half = 140
  const x = Math.min(Math.max(cx, half + 8), Math.max(half + 8, window.innerWidth - half - 8))
  wishPop.style.left = x + 'px'
  wishPop.style.top = cy + 'px'
  wishPop.classList.toggle('below', cy < 230)
  wishPop.classList.remove('hidden')
  if (w.spotifyUrl) mountSong($('wishPopSong'), w.spotifyUrl)
  else stopSong() // switching to a songless firefly quiets the previous song
  engine.celebrateAt(cx, cy, 5)
  twinkle(false, true)
}

function closeWishPop() {
  popWishId = null
  stopSong()
  wishPop.classList.add('hidden')
}
$('wishPopClose').addEventListener('click', closeWishPop)
document.addEventListener('click', (e) => {
  if (popWishId && !wishPop.contains(e.target) && !jarWrap.contains(e.target)) closeWishPop()
})
window.addEventListener('resize', closeWishPop)
window.addEventListener('scroll', closeWishPop, { passive: true })

/* ------------------------------ jar pointer fun ------------------------------ */

function doRipple(clientX, clientY) {
  const p = engine.jarLocalFromClient(clientX, clientY)
  rippleEl.style.left = p.x + 'px'
  rippleEl.style.top = p.y + 'px'
  rippleEl.classList.remove('go')
  void rippleEl.offsetWidth
  rippleEl.classList.add('go')
}

function doShimmer() {
  jarSvg.classList.remove('shimmer')
  void jarSvg.getBoundingClientRect()
  jarSvg.classList.add('shimmer')
  setTimeout(() => jarSvg.classList.remove('shimmer'), 950)
}

jarWrap.addEventListener('pointermove', (e) => {
  engine.setPointer(e.clientX, e.clientY)
  if (e.pointerType === 'mouse') {
    hoverWishId = engine.pick(e.clientX, e.clientY)
    engine.hoverId = hoverWishId
    jarFloat.style.cursor = hoverWishId ? 'pointer' : 'default'
  }
})

jarWrap.addEventListener('pointerleave', () => {
  engine.clearPointer()
  hoverWishId = null
  engine.hoverId = null
})

jarWrap.addEventListener('click', (e) => {
  if (view !== 'stage') return
  const id = engine.pick(e.clientX, e.clientY)
  if (id) {
    const pos = engine.flyClientPos(id)
    openWishPop(id, pos ? pos.x : e.clientX, pos ? pos.y : e.clientY)
  } else {
    closeWishPop()
    doRipple(e.clientX, e.clientY)
    doShimmer()
    engine.scatterAt(e.clientX, e.clientY)
    if (!jarSvg.classList.contains('lid-open')) {
      jarSvg.classList.add('lid-wiggle')
      setTimeout(() => jarSvg.classList.remove('lid-wiggle'), 650)
    }
    twinkle(false, true)
  }
})

/* ------------------------------ ambient sound (WebAudio) ------------------------------ */

let audioCtx = null
let ambient = null
let soundOn = localStorage.getItem(LS_SOUND) === '1'
const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5]
let scaleIdx = 2

function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)()
  if (audioCtx.state === 'suspended') audioCtx.resume()
  return audioCtx
}

function startAmbient() {
  const ctx = ensureAudio()
  stopAmbient()
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = 0.4
  const gain = ctx.createGain(); gain.gain.value = 0.0
  gain.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 2.5)
  filter.connect(gain).connect(ctx.destination)
  const freqs = [98.0, 146.83, 196.0, 246.94] // G2 D3 G3 B3 — a quiet warm pad
  const oscs = freqs.map((f, i) => {
    const o = ctx.createOscillator()
    o.type = i === 0 ? 'sine' : 'triangle'
    o.frequency.value = f
    o.detune.value = (i - 1.5) * 4
    const g = ctx.createGain(); g.gain.value = i === 0 ? 0.5 : 0.22
    o.connect(g).connect(filter)
    o.start()
    return o
  })
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 90
  lfo.connect(lfoGain).connect(filter.frequency)
  lfo.start()
  ambient = { oscs, lfo, gain }
}

function stopAmbient() {
  if (!ambient || !audioCtx) return
  const { oscs, lfo, gain } = ambient
  ambient = null
  gain.gain.linearRampToValueAtTime(0.0, audioCtx.currentTime + 0.8)
  setTimeout(() => { oscs.forEach((o) => { try { o.stop() } catch {} }); try { lfo.stop() } catch {} }, 900)
}

function twinkle(arpeggio = false, soft = false) {
  if (!soundOn) return
  try {
    const ctx = ensureAudio()
    const pluck = (freq, when, vol) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2
      const g = ctx.createGain(); const g2 = ctx.createGain()
      g.gain.setValueAtTime(0.0001, when)
      g.gain.exponentialRampToValueAtTime(vol, when + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, when + 1.4)
      g2.gain.setValueAtTime(0.0001, when)
      g2.gain.exponentialRampToValueAtTime(vol * 0.25, when + 0.015)
      g2.gain.exponentialRampToValueAtTime(0.0001, when + 0.5)
      o.connect(g).connect(ctx.destination)
      o2.connect(g2).connect(ctx.destination)
      o.start(when); o.stop(when + 1.5)
      o2.start(when); o2.stop(when + 0.6)
    }
    if (arpeggio) {
      const base = 3 + Math.floor(Math.random() * 2)
      for (let i = 0; i < 6; i++) pluck(SCALE[(base + i) % SCALE.length], ctx.currentTime + i * 0.16, 0.09)
    } else {
      scaleIdx = Math.max(0, Math.min(SCALE.length - 1, scaleIdx + (Math.random() < 0.5 ? -1 : 1) || 1))
      pluck(SCALE[scaleIdx], ctx.currentTime, soft ? 0.035 : 0.07)
    }
  } catch { /* audio unavailable — the jar glows on silently */ }
}

function updateSoundBtn() {
  $('soundToggle').setAttribute('aria-pressed', String(soundOn))
  $('soundLabel').textContent = soundOn ? 'Sound on' : 'Sound off'
}

$('soundToggle').addEventListener('click', () => {
  soundOn = !soundOn
  localStorage.setItem(LS_SOUND, soundOn ? '1' : '0')
  updateSoundBtn()
  if (soundOn) { startAmbient(); twinkle(false) } else stopAmbient()
})
updateSoundBtn()
if (soundOn) {
  // Browsers require a gesture before AudioContext can run; the first
  // tap anywhere will bring the ambience in if the visitor asked for it.
  const kick = () => { if (soundOn && !ambient) startAmbient(); window.removeEventListener('pointerdown', kick) }
  window.addEventListener('pointerdown', kick)
}

/* ------------------------------ admin (simple) ------------------------------ */
/* The passcode is set ONCE and kept server-side in Neon (hashed), so it
   is the same on every device and browser: a new device just unlocks
   with it — it can never set a different one. Only in local-only mode
   (no database connected) does the older per-browser passcode apply. */

const LS_ADMIN_PIN = 'ajar_admin_pin' // local-only fallback (no database)
let gateMode = 'checking' // 'checking' | 'setup' | 'unlock' | 'change'
let adminServerMode = null // true = Neon-backed global passcode, false = local fallback

function hashPin(pin) {
  let h = 5381
  for (let i = 0; i < pin.length; i++) h = ((h << 5) + h + pin.charCodeAt(i)) >>> 0
  return 'h' + h.toString(36)
}
function storedPinHash() { try { return localStorage.getItem(LS_ADMIN_PIN) || '' } catch { return '' } }
function isUnlocked() { return sessionStorage.getItem('ajar_admin_unlocked') === '1' }

async function adminAuthApi(body = null) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch('/api/admin/auth', body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal }
      : { signal: ctrl.signal })
    const data = await res.json().catch(() => null)
    return { res, data }
  } finally {
    clearTimeout(timer)
  }
}

function setGateMode(mode) {
  gateMode = mode
  const title = $('gateTitle'), sub = $('gateSub'), btn = $('gateBtn'), forgot = $('gateForgot')
  btn.disabled = mode === 'checking'
  if (mode === 'checking') {
    title.textContent = 'One moment\u2026'
    sub.textContent = 'Checking the jar\u2026'
    btn.textContent = 'Checking\u2026'
    forgot.classList.add('hidden')
  } else if (mode === 'unlock') {
    title.textContent = 'Welcome back, keeper'
    sub.textContent = adminServerMode ? 'Enter the passcode set for this jar.' : 'Enter your passcode.'
    btn.textContent = 'Unlock'
    // "Forgot" only exists in local-only mode; a server passcode is
    // changed from inside the keeper desk, never reset from the gate.
    forgot.classList.toggle('hidden', !!adminServerMode)
  } else if (mode === 'change') {
    title.textContent = 'Set a new passcode'
    sub.textContent = 'Pick a new one.'
    btn.textContent = 'Save new passcode'
    forgot.classList.add('hidden')
  } else {
    title.textContent = 'First time here? Set a passcode'
    sub.textContent = adminServerMode
      ? 'This one passcode will unlock the jar on every device.'
      : 'Choose a passcode for next time.'
    btn.textContent = 'Set passcode & enter'
    forgot.classList.add('hidden')
  }
  $('gateError').textContent = ''
  $('gateInput').value = ''
}

/* Ask the server whether the one global passcode exists yet. */
async function refreshGate() {
  try {
    const { res, data } = await adminAuthApi()
    if (res?.ok && data?.mode === 'server') {
      adminServerMode = true
      setGateMode(data.configured ? 'unlock' : 'setup')
      return
    }
    throw new Error('no server passcode')
  } catch {
    // No database reachable (local preview) — per-browser fallback.
    adminServerMode = false
    setGateMode(storedPinHash() ? 'unlock' : 'setup')
  }
}

function showAdmin() {
  adminView.classList.remove('hidden')
  document.body.style.overflow = 'hidden'
  if (isUnlocked()) {
    $('adminGate').classList.add('hidden')
    $('adminMain').classList.remove('hidden')
    renderAdmin()
  } else {
    $('adminMain').classList.add('hidden')
    $('adminGate').classList.remove('hidden')
    setGateMode('checking')
    refreshGate()
    setTimeout(() => $('gateInput').focus({ preventScroll: true }), 60)
  }
}

function closeAdmin() {
  adminView.classList.add('hidden')
  document.body.style.overflow = ''
}

function unlockWith(pin) {
  sessionStorage.setItem('ajar_admin_unlocked', '1')
  sessionStorage.setItem('ajar_admin_pass', pin) // sent to the moderation API
}

$('adminBtn').addEventListener('click', showAdmin)
$('adminClose').addEventListener('click', closeAdmin)
adminView.addEventListener('click', (e) => { if (e.target === adminView) closeAdmin() })

$('gateForm').addEventListener('submit', async (e) => {
  e.preventDefault()
  if (gateMode === 'checking') return
  const pin = $('gateInput').value.trim()
  const err = $('gateError')
  const btn = $('gateBtn')
  if (pin.length < 4) {
    err.textContent = 'Make it at least 4 characters \u2014 something you\u2019ll remember.'
    return
  }
  btn.disabled = true
  try {
    if (adminServerMode) {
      if (gateMode === 'setup') {
        const { res } = await adminAuthApi({ action: 'setup', passcode: pin })
        if (res.status === 409) {
          // Another device set the passcode first — this device just unlocks.
          setGateMode('unlock')
          $('gateError').textContent = 'A passcode is already set for this jar \u2014 enter it to unlock.'
          return
        }
        if (!res.ok) throw new Error('setup failed')
        unlockWith(pin)
        showAdmin()
        toast('Passcode set \u2014 it works on every device now. Welcome, keeper of the jar.')
      } else if (gateMode === 'unlock') {
        const { res, data } = await adminAuthApi({ action: 'verify', passcode: pin })
        if (res.ok && data?.ok) {
          unlockWith(pin)
          showAdmin()
          toast('Welcome back, keeper of the jar.')
        } else {
          err.textContent = 'That passcode doesn\u2019t match.'
        }
      } else if (gateMode === 'change') {
        const current = sessionStorage.getItem('ajar_admin_pass') || ''
        const { res, data } = await adminAuthApi({ action: 'change', current, passcode: pin })
        if (res.ok && data?.ok) {
          unlockWith(pin)
          showAdmin()
          toast('Passcode updated \u2014 use it on every device.')
        } else {
          err.textContent = 'Couldn\u2019t update \u2014 your current passcode didn\u2019t match.'
        }
      }
      return
    }

    /* Local-only fallback (no database): this browser's own passcode. */
    if (gateMode === 'unlock') {
      if (hashPin(pin) === storedPinHash()) {
        unlockWith(pin)
        showAdmin()
        toast('Welcome back, keeper of the jar.')
      } else {
        err.textContent = 'That passcode doesn\u2019t match.'
      }
      return
    }
    localStorage.setItem(LS_ADMIN_PIN, hashPin(pin))
    unlockWith(pin)
    const wasChange = gateMode === 'change'
    showAdmin()
    toast(wasChange ? 'Passcode updated.' : 'Passcode set \u2014 welcome, keeper of the jar.')
  } catch {
    err.textContent = adminServerMode
      ? 'Couldn\u2019t reach the jar \u2014 check your connection and try again.'
      : 'Something went wrong \u2014 try again.'
  } finally {
    btn.disabled = false
  }
})

$('gateForgot').addEventListener('click', () => {
  if (adminServerMode) return // server passcodes are changed from the desk, not reset here
  localStorage.removeItem(LS_ADMIN_PIN)
  sessionStorage.removeItem('ajar_admin_unlocked')
  setGateMode('setup')
  $('gateError').textContent = 'No worries. Set a fresh passcode below.'
})

$('changePinBtn')?.addEventListener('click', () => {
  $('adminMain').classList.add('hidden')
  $('adminGate').classList.remove('hidden')
  setGateMode('change')
  setTimeout(() => $('gateInput').focus({ preventScroll: true }), 60)
})

function dbStatusText() {
  if (store.dbMode === 'connected') return 'Connected to Neon \u2014 wishes are shared with every visitor.'
  if (store.dbMode === 'checking') return 'Checking the database\u2026'
  const detail = store.dbError ? ` (${store.dbError})` : ''
  return `Not connected to Neon${detail} \u2014 wishes live only in this browser, so other devices can\u2019t see them. Fix: Cloudflare Pages \u2192 Settings \u2192 Environment variables \u2192 Production: set DATABASE_URL (and ADMIN_PASSCODE), then Deployments \u2192 Create new deployment.`
}

function renderAdmin() {
  const all = store.all()
  const counts = {
    total: all.length,
    visible: all.filter((w) => w.status === 'visible').length,
    held: all.filter((w) => w.status === 'held').length,
    hidden: all.filter((w) => w.status === 'hidden').length,
  }
  $('adminStats').innerHTML = `
    <span class="stat-chip"><strong>${counts.total}</strong> total</span>
    <span class="stat-chip"><strong>${counts.visible}</strong> glowing</span>
    <span class="stat-chip"><strong>${counts.held}</strong> held</span>
    <span class="stat-chip"><strong>${counts.hidden}</strong> hidden</span>`
  $('dbStatus').textContent = dbStatusText()

  const items = [...all].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  $('adminList').innerHTML = items.map((w) => `
    <div class="admin-item">
      <div class="admin-item-main">
        <p class="admin-item-wish">${escapeHtml(w.wish)}</p>
        <p class="admin-item-meta">\u2014 ${escapeHtml(w.name)} \u00b7 ${escapeHtml(formatDate(w.createdAt))} \u00b7 ${escapeHtml(w.source)}</p>
      </div>
      <div class="admin-item-actions">
        <span class="status-chip status-${w.status}">${w.status}</span>
        ${w.status === 'visible'
          ? `<button class="mini-btn" data-action="hide" data-id="${escapeHtml(w.id)}">Hide</button>`
          : `<button class="mini-btn" data-action="show" data-id="${escapeHtml(w.id)}">Show</button>`}
        <button class="mini-btn danger" data-action="delete" data-id="${escapeHtml(w.id)}">Delete</button>
      </div>
    </div>`).join('') || '<p class="admin-note">The jar is empty.</p>'

  $('adminList').querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id
      if (btn.dataset.action === 'hide') { store.setStatus(id, 'hidden'); toast('Wish hidden from the jar.') }
      if (btn.dataset.action === 'show') { store.setStatus(id, 'visible'); toast('Wish glowing again.') }
      if (btn.dataset.action === 'delete') {
        if (confirm('Remove this wish from the jar forever?')) { store.remove(id); toast('Wish removed.') }
      }
    })
  })
}

$('dbSyncBtn').addEventListener('click', async () => {
  toast('Gathering wishes from Neon\u2026')
  const ok = await store.syncFromApi()
  renderAdmin()
  toast(ok
    ? 'Synced \u2014 the jar is up to date.'
    : `Still not connected${store.dbError ? ` (${store.dbError})` : ''} \u2014 see the note above.`)
})

$('exportCsvBtn').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([store.toCSV()], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url; a.download = 'jar-wishes.csv'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 800)
})

/* preview + demo controls */
function goPreview2027() {
  location.href = `${location.pathname}?preview=2027`
}
function goLive() {
  location.href = location.pathname
}
$('adminPreviewBtn').addEventListener('click', goPreview2027)
$('adminLiveBtn').addEventListener('click', goLive)
$('adminForgetBtn').addEventListener('click', () => {
  localStorage.removeItem(LS_OPENED)
  localStorage.removeItem(LS_ADDED)
  sessionSawMidnight = false
  closeAdmin()
  if (view === 'collection') showStage()
  else setStageMode(derivedMode())
  toast('Your jar-opening memory has faded — the closed jar will greet you again after New Year.')
})
$('adminReplayBtn').addEventListener('click', () => {
  closeAdmin()
  if (view === 'collection') { view = 'stage'; collectionView.classList.add('hidden'); stageView.classList.remove('hidden') }
  jarSvg.classList.remove('lid-open')
  document.body.classList.remove('brighten')
  midnightOverlay.classList.remove('show', 'play')
  engine.gatherIntoJar(store.visible())
  jarHasFlies = true
  midnightPlayed = false
  setTimeout(playMidnight, 500)
})

/* ------------------------------ buttons & keys ------------------------------ */

$('openJarBtn').addEventListener('click', openTheJar)
$('exploreBtn').addEventListener('click', () => {
  localStorage.setItem(LS_OPENED, '1')
  showCollection()
})

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (!readerModal.classList.contains('hidden')) closeReader()
  else if (!wishModal.classList.contains('hidden')) closeWishModal()
  else if (popWishId) closeWishPop()
  else if (!adminView.classList.contains('hidden')) closeAdmin()
})

/* ------------------------------ init ------------------------------ */

try { localStorage.removeItem('ajar_force_2027') } catch { /* older builds used this key */ }
setStageMode(stageMode)
tickCountdown()
setInterval(tickCountdown, 250)
updateCounts()
preloadSongHosts()

// Gather the shared jar from Neon (no-op fallback to local storage).
store.syncFromApi().then(() => {
  if (!adminView.classList.contains('hidden')) renderAdmin()
  if (jarHasFlies) syncJarFiltered()
  updateCounter()
  preloadSongHosts()
})
