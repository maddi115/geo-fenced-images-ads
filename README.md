# Geofence Studio — C++ / WebAssembly map

A map where people post on real places:

| Post type | Price | What it is |
|---|---|---|
| Red pixel | Free | A red pixel + a comment (up to 50 letters), stays **14 days** |
| Custom icon | $3 (test mode) | Your uploaded image at 225px + a comment (up to 70), stays 4 days. Always shows your photo and the cross streets above it |
| Zone image | $5 (test mode) | Your image filling an area you draw + a comment (up to 70), stays 7 days |

**Ads take over free posts:** a custom icon or zone image placed on top of older free red
pixels deletes them (`src/posts/takeover.ts`). Step 4 of "+ Post" tells you how many.

The map engine is written from scratch in **C++ compiled to WebAssembly**, drawing with
**WebGPU** (WebGL2 fallback). There is no Leaflet, no MapLibre, and no Google Maps code.

---

## Quick start

Needs Node.js 22.12 or newer (`node -v` to check). Before changing code, read `AGENTS.md`
(rules) and `ARCHITECTURE.md` (where everything is).

```bash
sudo apt install build-essential libsqlite3-dev zlib1g-dev   # once: for the C server
npm install
npm run dev            # http://localhost:3000 (starts the C server too)
```

`npm run dev` builds and starts the C server (`server/`, port 8787), a small local Nostr relay
for P2P (`scripts/dev-relay.mjs`) and the site. Posts, zones, joined profiles, chat and pokes
are shared: phone to phone first (`src/p2p/`), the server keeps the final copy. Open a normal
and an incognito window to be two people.
Without the C tools the site still starts, but nothing is shared. Server details, tests and
deploy steps: `server/README.md`.

On your phone (https is needed for location):

```bash
~/cloudflared tunnel --url http://localhost:3000   # open the https://…trycloudflare.com link
```

Rebuild the C++ engine after changing `engine/src/*` (first run downloads wasi-sdk, ~110 MB):

```bash
./engine/build.sh      # -> public/engine.wasm
```

Force the WebGL2 renderer to compare: `http://localhost:3000/?renderer=webgl`

---

## What is C++ (WebAssembly) and what is not

### In C++ → `public/engine.wasm` (~180 KB, `engine/src/`)

| Area | What it does |
|---|---|
| **Camera** | Pan, smooth wheel zoom toward the cursor, pinch zoom, double-tap zoom, **fling momentum** (keeps gliding after a flick), smooth fly-to |
| **Vector tiles** | Decodes Mapbox Vector Tiles (protobuf, OpenMapTiles schema), triangulates polygons (earcut), builds road lines |
| **Tile cache** | Picks the tiles on screen, shows a blurry parent tile while sharper ones load, reuses z14 tiles past zoom 14, frees old tiles |
| **Base map style** | Water, parks, land use, buildings, roads with casings (motorway → path), railways |
| **Posts** | Red pixels, 225px icons (scale with zoom), zone images cut to the zone shape, comment bubbles, the draft preview, zone drawing preview |
| **Hover / tap** | Hit-testing for pixels, icons and zones; the zoom/hover visibility rule; **focus mode** (other posts fade, the post becomes a dot, card slides to it) |
| **Cross streets** | Reads street names from tiles, finds the nearest intersection of two differently named streets, abbreviates like Google Maps (`South Figueroa Street` → `S Figueroa St`) |
| **My location** | Blue dot + accuracy circle, **draggable within a limit** (150 m–3 km) because desktop locations are rough |
| **Render decisions** | What to draw, where, in what order, every frame — and **skipping the frame entirely when nothing changed** |
| **Profile zones** | Purple admin-only areas with a name pill at the top edge, tap + hover hit-tests (`engine_add_area`, `engine_hit_area`) |
| **Background tile building** | The same `engine.wasm` runs inside Web Workers to decode + triangulate tiles off the main thread |

### Not C++ (and why)

| Part | Where | Why it isn't C++ |
|---|---|---|
| GPU calls | `src/map/engine/gpu/webgpu.ts`, `webgl2.ts` | Browsers only expose the GPU (WebGPU/WebGL) to JavaScript. These files only **execute** C++'s draw commands. |
| Downloading tiles | `engine.ts`, `tile-worker.ts` | Network access (`fetch`) is JavaScript-only. Workers download, then hand bytes to C++. |
| Images & text → pixels | `engine.ts`, `src/shared/images/` | Uses the browser's image decoder, fonts (Inter) and canvas to make textures; C++ gets raw RGBA. |
| JPEG XL | `src/shared/images/jxl.ts` | Uploads are compressed to `.jxl` with libjxl (WebAssembly, but not our C++). Decoding uses the browser's JXL support when present, otherwise libjxl WASM. |
| GPS | `src/map/my-location.ts` | `navigator.geolocation` is JavaScript-only. C++ draws the dot. |
| Panel / buttons / location picker | `src/posts/`, `src/map/` (SolidJS 2) | Forms, inputs and buttons are HTML. |
| Saving posts | `src/posts/local-posts.ts` | `localStorage` (this browser only — no server yet). |
| Payments | `src/payments/checkout.ts` | **TEST MODE** screen, no real charge. Stripe goes here. |
| Stats | `stats-reporter.ts`, `vite.config.js` | Dev-only: prints `[map stats]` lines in the `npm run dev` terminal. |

### How the pieces talk

```
 mouse / touch ──► JS ──► C++ camera + hit-testing
 tile bytes ─────► Worker (C++ decode + triangulate) ──► C++ uploads to GPU
 C++ every frame ──► draw commands (gfx_solid / gfx_line / gfx_tex / quads)
                      └─► WebGPU backend (one render pass, 4x MSAA)
                          or WebGL2 backend (fallback)
```

---

## Using the map

The map is **dark**, flat charcoal like a "dark matter" map: grey roads (freeways a little
wider and lighter), parks and water just a shade apart, and the street detail comes in as you
zoom in so it never looks busy (main roads always, bigger streets from zoom 11, neighborhood
streets from 14, alleys, service roads and buildings from 16, footpaths from 17; the list is
in `src/map/detail-levels.ts`), and
**place names**: neighborhoods in small spaced capitals, cities in normal letters, placed so they never
overlap. Post cards are dark too. Red pixels, purple profile zones, your blue dot
and ad pictures keep their colors so they stand out. The colors are in
`engine/src/engine.cpp` (`STYLES_DARK`; the old light colors are kept as `STYLES_LIGHT`,
switch with `DARK_MAP`). After changing them, rebuild with `engine/build.sh`.

The screen is almost just the map:

| Where | What |
|---|---|
| Bottom-middle, close together | **Me** (your photo: name, photo, paid account, your posts) · **Paid login** · **+ Post** · **◎** my location (long-press turns it off) |
| Top-left | **⚙ Admin**, only for admins (or `?admin`). It stays open while you draw and name a zone |

**+ Post** walks you through 4 steps, with "Step X of 4" on top and Back / Next at the bottom:

1. **What kind:** red pixel (free), custom icon or zone image (paid login needed; it asks right there).
2. **Where:** the map takes over. Pixel or icon: move the map under the pin (or "Use my
   location"). Zone: draw a ▭ rectangle or ⬟ shape; Redo to draw it again.
3. **Say something:** the comment, plus the picture for paid posts. A preview shows on the map.
4. **Check and post:** "Post for free" or "Pay $X & post" (test checkout).

Then the map flies to your post and shows "Posted ✓". The stats box only shows in `npm run dev`.

---

## Profile zones

Purple areas only the admin can add, around busy places. Tap one and a black full-screen
profiles view grows out of the spot you tapped (the look of proximity-profiles-solid). It's
kept simple: the faces, one quiet line, and one box.
- **the Apple Watch grid:** you top center, scroll down for everyone else, drag left and right
  to see the side faces; the face near the top is the selected one
- **pull and hold to change page:** pull past the bottom and hold (about a third of a second)
  = next page, past the top and hold = previous page ("Keep holding · page 2" fills up). With
  a mouse wheel, keep scrolling past the end.
- **one quiet line** under the grid: the page numbers and the count (`1 2 · 26 people`)
- **the box** holds everything else:
  - top row: **‹ Map** · the zone's name · **💬 Messages** and **Following** (with counts)
  - the notification ("26 here", "you · really close to · them", "👋 Ana poked you · Poke
    back", or tips waiting)
  - the selected person, no card: face, name, bio, or "● Checked in today ▶"
  - the buttons: for someone else **💬 Message · 👋 Poke · + Follow · 💸 Tip**; for you
    Join zone / **⬆ Upload**
- **tap your own face/name or ⬆ Upload** and the **Upload** popup slides up: two big
  choices, **Preview video** and **Check in**, then Edit profile, Leave zone and your paid
  account
- **Chat, Follow and Poke are free.** Chat opens a panel with bubbles; Messages lists everyone
  you've talked to. People you follow get a small white ✓ on their face; tap them in
  Following to jump to them. Poke someone and they see "Ana poked you · Poke back"; when you
  both have, it says "👋 You acknowledged each other". Until the server exists these stay on
  your device (messages say "Delivers when the server is live").
- check-ins get a neon orange → red → blood orange ring with a soft glow
- **when you select someone:** their photo shows for 1.5 s. If they checked in today, the
  neon color sweeps around and fills their photo while the ring draws itself, then the
  3-second check-in plays once with a **TODAY** tag and a thin white line running around it.
  A short pause on their photo, then their preview fades in and loops with a **PREVIEW** tag
  and a calmer ring. The box line follows along ("● Checked in today · playing", then
  "▶ Preview video · replay check-in"). The check-in plays once per person each
  visit; tap "● Checked in today ▶" to watch it again.
- no dark dimming behind popups; Pulse and Reveal are hidden until they work
  (`PROFILE_ZONES.SHOW_COMING_SOON` in `src/app/config.ts` shows them greyed out)
- paid users stand out in white: the ring, the ★ PAID badge, the card edge and the paid login

**Free profiles stay as long as you want** (until you press Leave zone). Only paid accounts
have the 24-hour rule.

**Video clips** (kept on your device until the server exists):
- **Preview video:** 5 seconds, stays 14 days. **Pick any video** from your computer or phone,
  slide to choose which 5 seconds, and it's clipped for you (square, small, no sound). Or
  record 5 seconds with the camera. Add it from the zone's Upload popup, from **Me** on the
  map, or from Edit profile. It plays in your face when someone selects you.
- **Check in:** a 3-second "I'm here today" clip, camera only (so it's really you, today),
  stays 31 hours. Your face gets a green ring
  and your profile says "● Checked in today · 2h ago ▶" (tap it to watch).

**Tips** (placeholder, test money): a paid user can tip anyone ($1, $5, $10). A free user who
gets a tip sees "💸 $5 waiting · Sign in with Google" in the box (and a green dot on their
photo); receiving is free, they never pay anything.
In `npm run dev`, the Admin card has **Send me a test tip** and **Get a test poke** to see
those notices.

**Zoom readout:** the ⚙ Admin button shows the live map zoom (`z15.3`), and its card says what
the map shows at that zoom and what comes next. The dev stats box shows it too.

**Admin and posts:** ⚙ Admin lists every post (tap one to fly there, **Delete** it, or
**Reset all posts**). An admin who taps a post on the map gets a **Delete** bar at the top.
Until the server exists this only changes your device.

First visit shows the Welcome screen, then a free sign-up (name + photo), a bio and join. Esc, the Map button or the phone's back button close it.

### Become the admin

1. Open the site with `?admin` at the end of the address, e.g. `http://localhost:3000/?admin`.
2. Open **⚙ Admin** (top-left) and in the **Profile zones** card press **Copy my key**.
3. Paste it into `ADMIN_KEYS` in `src/app/config.ts` (keep the quotes) and rebuild, and put
   it in `server/data/admin-keys` (one key per line) so the server lets you in too.

In `npm run dev`, `?admin` makes you admin for testing without this.

### Publish zones

Draw and name a zone and press **Save**: it goes to the server and everyone sees it right
away. Zones not signed by an admin key, or edited after signing, are ignored. **Copy zones
backup** gives you a file for `public/profile-zones.json`, shown only when the server can't
be reached.

### Demo profiles (only in `npm run dev`)

Admin panel → **Fill zones with demo profiles** adds 25 sample profiles (cartoon faces made
in the browser) to every zone, sets your photo from `MY_DEMO_PHOTO` in
`src/dev/demo-profiles.ts`, and joins you: 2 full pages. **Remove demo** clears them.

## Paid account (separate login, placeholder for now)

- "Paid login" on the map and on the profile zone page. It's for people who **pay or buy an
  ad**; mostly for buying things (ads, custom icons, zone images, Pulse, Reveal, memberships).
- **Separate from the free profile.** Custom icons and zone images need it.
- **If nothing is bought within 24 hours, the paid account is deleted.** The popup says so and
  shows a countdown. A paid post (test mode) counts as a purchase.
- For now "Sign in with Google" pretends and makes a TEST account on this device. The server
  will check real Google sign-ins and enforce the 24-hour rule for everyone.

### Real Google sign-in for the paid login (optional, free)

1. Go to console.cloud.google.com and make a project (any name).
2. APIs & Services → OAuth consent screen: External, app name, your email. Save.
3. APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
4. Authorized JavaScript origins: `http://localhost:3000` (and your real domain later).
5. Copy the Client ID into `GOOGLE_CLIENT_ID` in `src/app/config.ts`.

With `GOOGLE_CLIENT_ID` set, the paid login shows Google's own button (name and photo only,
still a TEST account). Empty = the placeholder button. Nothing from Google is saved.

---

## How fast is it

Measured while zooming/panning continuously:

| Test | Renderer | FPS | Time per frame | Share of a 60 fps frame |
|---|---|---|---|---|
| Headless Chrome, **software GPU** (no graphics card) | WebGPU | 60 | 0.13 ms | ~1% |
| Headless Chrome, software GPU | WebGL2 | 47–60 | 0.1–0.6 ms | 1–4% |
| Tile decode + triangulate (in a worker) | — | — | 0.2–1 ms per tile | off the main thread |

On a real phone it felt smoother than the Google Maps app (no numbers recorded).

To get your own numbers: run `npm run dev`, zoom around, and copy the `[map stats …]` and
`SUMMARY` lines from that terminal.

### Why it's fast

1. **No work when nothing moves.** C++ only redraws when something changed (camera, posts,
   hover, a tile arriving). Idle = zero GPU work, which also saves battery.
2. **Each frame is tiny.** ~0.1–1 ms of a 16.7 ms budget, so 60 fps has lots of headroom.
3. **Heavy work is off the main thread.** Tiles are decoded and triangulated in background
   workers running the same C++.
4. **Geometry is built once.** Tiles become GPU meshes once; each frame only changes a few
   numbers (position + scale) per draw.
5. **One engine, no layers.** The old version ran Leaflet wrapping MapLibre plus HTML markers.
6. **WebGPU batching.** All draws of a frame go to the GPU in one render pass with one
   uniform upload.

### Honest limits

- The map draws less than Google Maps: **no street names on the map**, no shop icons, 3D,
  traffic or satellite. Cross streets show on post cards instead.
- Posts are saved **in this browser only** until there is a server.
- Payments are **test mode**.

---

## Project layout

One folder per feature. The full map, who uses whom and how data flows are in
**ARCHITECTURE.md**.

```
engine/      C++ map engine (+ build.sh)     public/   engine.wasm, profile-zones.json
src/app/     App, config.ts (all settings)   src/map/  map screen + C++ bridge
src/posts/   posts + post steps              src/profiles/  zones, joined profiles, profiles view
src/identity/  your key, name, photo         src/payments/  test checkout
src/shared/  images, anti-spam puzzle         src/dev/  demo profiles (dev only)
archive/     old versions (not used)
```

## Plan

1. Clean up · 2. Solid 2 · 3. Profiles: **done**
4. C server (freak-kit): share posts, zones and joined profiles; images; Google sign-in check
5. Payments (Stripe) · 6. Ship ($4 droplet, Caddy, Cloudflare)

Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors,
[OpenMapTiles](https://www.openmaptiles.org/), tiles by [OpenFreeMap](https://openfreemap.org).
