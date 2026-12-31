# A Jar Full of Wishes

An interactive digital wishing jar. Visitors release a glowing firefly carrying their wish for
2026 into a glass jar; the lights gather all year — until January 1, 2027 (Philippine Time),
when the lid opens, every firefly escapes into the night sky, and the whole collection of
hopes is revealed.

**Stack:** Vite + vanilla JS frontend (Canvas fireflies, SVG glass jar) · Cloudflare Pages
(static hosting + Pages Functions API) · Neon Postgres (shared wish storage).

## The experience

- **2026 (before the New Year):** a closed jar glowing with fireflies in a dark room, a live
  countdown to Jan 1, 2027 (PHT, UTC+8), and a counter of lights inside.
  *Release a Wish* opens a small glass modal; on submit, a firefly is born from the form,
  spirals into the jar, and joins the swarm. Hovering a firefly shows its sender's name;
  clicking it opens a floating glass card with the wish. Fireflies shy away from the cursor,
  and tapping the glass makes a ripple + shimmer.
- **Midnight, Jan 1 2027:** the countdown fades, the room brightens, the jar glows, the lid
  swings open and every firefly bursts out as the sky fills with golden light —
  *"And just like that, a thousand little hopes found their way into another year."*
- **First visit after New Year:** the closed jar returns with
  *"The year has changed. Shall we see what we wished for?"* → **Open the Jar** plays the
  escape and reveals **All the Little Things We Hoped For** — every 2026 wish as a glowing
  handwritten note, with a collected-count and search. Remembered per browser (localStorage),
  and always revisitable via **Explore All Wishes**.
- Optional ambient sound (WebAudio pad + soft twinkles), fully responsive, reduced-motion aware.

## Run it locally (frontend only)

```bash
npm install
npm run dev        # Vite on http://localhost:5173
```

Without a database the jar still works — wishes persist in that browser's localStorage so the
full experience (including the 2027 reveal) can be explored.

## Connect Neon + deploy on Cloudflare Pages

### 1. Create the Neon database
1. Create a project at [neon.tech](https://neon.tech) (any region; `Asia/Singapore` is closest).
2. Open the **SQL Editor** and run [`db/schema.sql`](db/schema.sql) once — it creates the
   `wishes` table. The jar starts empty; only real visitor wishes glow inside it.
   (Re-running the script also deletes any old sample wishes from earlier builds.)
3. Copy the connection string (Dashboard → Connection string), e.g.
   `postgresql://user:pass@ep-….aws-ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.

### 2. Deploy to Cloudflare Pages
Either connect the Git repo in the Cloudflare dashboard (**Workers & Pages → Create →
Pages → Connect to Git**) with:

| Setting                | Value                          |
|------------------------|--------------------------------|
| Build command          | `npm run build`                |
| Build output directory | `dist`                         |

…or from your machine: `npm run deploy:cf` (Wrangler).

Then set these **environment variables** (Settings → Environment variables, for
*Production* — and *Preview* if you want previews to write to a DB too):

| Variable         | Value                                                        |
|------------------|--------------------------------------------------------------|
| `DATABASE_URL`   | your Neon connection string                                  |
| `ADMIN_PASSCODE` | optional legacy passcode — only used until you set one on the Admin page (which stores it, hashed, in Neon) |

Redeploy after adding variables — environment changes only apply to **new** deployments,
so use Deployments → *Create new deployment* (not Retry), and make sure the variables are
set for **Production** (add them under Preview too if you test preview URLs). The Functions
create the `wishes` table/columns automatically, so running `db/schema.sql` is optional —
but if the Admin desk says "Not connected to Neon", the message in parentheses tells you
why (e.g. `DATABASE_URL is not configured`, or HTTP 404 = Functions not deployed).
The frontend calls `GET/POST /api/wishes`
(Cloudflare Pages Functions in [`functions/`](functions/), powered by
`@neondatabase/serverless`), so every visitor shares one jar. Blog-post note:
`.dev.vars`/secrets are never committed — see `.dev.vars.example`.

### Local full-stack development
```bash
cp .dev.vars.example .dev.vars   # fill in your Neon URL + passcode
npm run build && npm run dev:cf  # serves dist + Functions on http://localhost:8788
```

## Previewing January 1, 2027 (before it arrives)

- Footer → **Preview 2027** (or open `?preview=2027`) — shows the first-visit-after-New-Year
  closed jar with *Open the Jar*.
- **Admin → Keeper of the Jar** (footer → Admin; the very first visit on *any* device
  sets the one passcode — it's stored hashed in Neon, then every device/browser just
  unlocks with it; a second device can never set a different one) → *Replay the midnight opening* plays the full cinematic
  lid-open burst on demand; *Back to live date* returns to the real PHT clock.
- Moderation: hide/show/delete wishes (held spam is quarantined for review), export/import
  CSV + JSON, and check the live Neon connection status.

## Guardrails built in

- Server-side validation + sanitization in the Pages Function (the browser is never trusted);
  name ≤ 24 chars, wish ≤ 140 chars, links stripped.
- Spam heuristics (URL-like text, blocklist) → wish is `held` and only visible in Admin.
- Honeypot field + minimum-fill-time check, duplicate-wish rejection, and throttling
  (client 15s, API per-IP best-effort).
- Admin passcode (`/api/admin/auth`): set once in Neon (`admin_settings`, PBKDF2-hashed),
  verified server-side on every device; changing it requires the current passcode.
  The moderation API (`PATCH/DELETE /api/admin/wishes/:id`) checks the `x-admin-passcode`
  header against that stored passcode (the `ADMIN_PASSCODE` env value is only a fallback
  until one is set in Neon).

## How the date magic works

- Target is computed exactly: `Date.UTC(2027, 0, 1) − 8h` = midnight Jan 1, 2027 in
  Philippine Standard Time — regardless of the visitor's own timezone.
- A 250ms ticker drives the countdown; crossing zero while the jar is on screen triggers the
  midnight ceremony automatically.
- After the New Year, state derives from the real clock + a per-browser
  `ajar_opened_2027` flag, so the opening animation plays once per browser.

## Project map

```
index.html              structure, SVG jar, modals, admin
src/style.css           the midnight-room atmosphere
src/engine.js           stars/dust, jar fireflies, entering-flight, the burst
src/store.js            persistence, sanitizing, Neon sync (localStorage fallback)
src/main.js             countdown (PHT), modes, midnight ceremony, admin, sound
functions/api/wishes.js         GET/POST wishes (Neon)
functions/api/admin/auth.js         passcode set-once/verify/change (Neon)
functions/api/admin/wishes/[id].js  PATCH/DELETE moderation
db/schema.sql           Neon table (jar starts empty)
wrangler.toml           Cloudflare Pages config
```

*Made of little hopes, carried by little lights.*
