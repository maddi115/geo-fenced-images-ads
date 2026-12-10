# Geofence Studio

A map where people post on real places, see who is at busy spots, and talk to each other.

| Post type | Price | What it is |
|---|---|---|
| Red pixel | Free | A red pixel + a comment (up to 50 letters). Stays **14 days** |
| Custom icon | $3 (test mode) | Your image at 225 px + a comment (up to 70). Stays 4 days. Shows your photo and the cross streets |
| Zone image | $5 (test mode) | Your image filling an area you draw + a comment (up to 70). Stays 7 days |

**Ads take over free posts:** a paid icon or zone image placed on top of older free red
pixels deletes them (`src/posts/takeover.ts`, and on the server `server/app/paid/ads.c`).

**Profile zones** are busy places (a stadium, a campus) that only the admin draws. Tap one
and you see the people there: photos, short videos, chat, pokes, follows.

Everything is our own code where it counts: the map is **C++ compiled to WebAssembly**
(no Leaflet, MapLibre or Google Maps), the server is **C** (no Node, no cloud database).
It's built to run for about **$5 a month**.

---

## Contents

1. [Quick start](#quick-start)
2. [How it works, in one picture](#how-it-works-in-one-picture)
3. [The project folder](#the-project-folder)
4. [src/: the app, folder by folder](#src-the-app-folder-by-folder)
5. [server/: the back end](#server-the-back-end)
6. [engine/: the C++ map](#engine-the-c-map)
7. [What we took from webtorrent-db (and what we didn't)](#what-we-took-from-webtorrent-db-and-what-we-didnt)
8. [Design rules](#design-rules)
9. [Using the app](#using-the-app)
10. [Admin, paid account, Google](#admin-paid-account-google)
11. [How fast is it](#how-fast-is-it)
12. [What works today and what's next](#what-works-today-and-whats-next)

---

## Quick start

Needs Node.js 22.12 or newer (`node -v`). Before changing code, read `AGENTS.md` (the rules)
and `ARCHITECTURE.md` (the map of the code). All commands are for Ubuntu (WSL is fine).

```bash
sudo apt install build-essential libsqlite3-dev zlib1g-dev   # once: tools for the C server
npm install
npm run dev            # http://localhost:3000
```

`npm run dev` starts three things together (`scripts/dev.mjs`):

| What | Where | Why |
|---|---|---|
| the C server | `server/`, port 8787 | the final copy of everything, paid stuff, catch-up |
| a tiny Nostr relay | `scripts/dev-relay.mjs`, port 7447 | lets phones find each other for P2P (the real site uses free public relays) |
| the site | Vite, port 3000 | the app. Vite passes `/ws` to the server and `/nostr` to the relay |

**Be two people:** open a normal window and an incognito window. Each one gets its own free
account, so they can see each other, chat and poke.

Without the C tools the site still starts, but nothing is shared.

**Tests:**

```bash
npm run typecheck      # the app's TypeScript
npm run server:test    # the server: 107 C checks + a 39-check end-to-end test
```

**On your phone** (https is needed for location):

```bash
~/cloudflared tunnel --url http://localhost:3000   # open the https://…trycloudflare.com link
```

**After changing the C++ map** (`engine/src/*`; the first run downloads wasi-sdk, ~110 MB):

```bash
./engine/build.sh      # -> public/engine.wasm
```

---

## How it works, in one picture

```
            ┌──────────────── phones and laptops (src/) ────────────────┐
            │                                                           │
  you ──►  app ◄──── direct links (WebRTC, src/p2p/) ────► other phones │
            │        posts spread, copies shared, chat + pokes          │
            │                                                           │
            │  finding each other: free public Nostr relays            │
            └─────────────┬─────────────────────────────────────────────┘
                          │ one live connection (WebSocket, src/sync/)
                          ▼
               C server (server/)  ── SQLite file (server/data/)
               the judge + the final copy
```

**The server decides what's true. Phones share as much of the work as they can.**

| Job | Phones (P2P) | The server |
|---|---|---|
| Finding people nearby | ✓ Nostr relays + "I'm here" notes | ✓ also keeps a room list (backup) |
| Spreading a new post | ✓ phone to phone, 4 hops | ✓ sends it live to everyone watching that spot |
| Loading a map spot or zone | ✓ asks a nearby phone first | ✓ then only answers "same" (a few bytes) |
| Checking posts (signature, anti-spam puzzle) | ✓ every phone checks | ✓ checks again; its word is final |
| The final copy of everything | a cache only | ✓ SQLite |
| Catching up after sleep | | ✓ fingerprints: only what changed |
| Chat and pokes | ✓ direct, sealed | ✓ keeps them (sealed) for people who are offline |
| Who's on a zone page right now | ✓ | ✓ picks 2 phones per page to help newcomers |
| **Paid accounts, buying, paid ads, ★ PAID** | ✗ never | ✓ **only the server** |
| Admin (delete, reset, zones) | | ✓ |

**Paid = a stamp signed by the server.** A paid ad or a ★ PAID profile only counts if it
carries a stamp from our server. Phones drop the paid part without one. A phone can pass a
stamped post along, but it can never make one.

---

## The project folder

```
geo-fenced-images-ads/
├── README.md            this file: what it is, how it works, how to run it
├── AGENTS.md            the rules for changing the code (people and AI)
├── ARCHITECTURE.md      the map of the code: every folder, who uses whom, how data flows
├── CLAUDE.md            points AI tools to AGENTS.md
├── package.json         the app's tools + scripts (dev, build, typecheck, server:test)
├── vite.config.js       the dev server: /ws → C server, /nostr → dev relay, dev stats lines
├── tsconfig.json        TypeScript settings
├── index.html           the one HTML page
├── scripts/
│   ├── dev.mjs          `npm run dev`: builds + starts the C server, the dev relay, the site
│   └── dev-relay.mjs    a tiny Nostr relay for local P2P (keeps nothing)
├── src/                 THE APP (SolidJS 2 + TypeScript): screens, stores, sync, P2P
├── engine/              THE MAP (C++ → WebAssembly): drawing, tiles, posts on the map
├── public/              files served as-is: engine.wasm (built map), profile-zones.json (backup)
├── server/              THE BACK END (C): the final copy, paid stuff, catch-up, P2P helpers
├── archive/             old versions. Not used; never import from here
└── dist/                `npm run build` output (not in git)
```

---

## src/: the app, folder by folder

The rule: **one folder per feature**. Each feature has `*-types.ts` (what the data looks
like), `*-store.ts` (the state and its actions), `PascalCase.tsx` (screens) and one `.css`.
Imports go one way: `app/` → features → `identity/` and `shared/`.

### `src/main.tsx`
Starts everything: the styles, the app, and P2P (`startP2P()`).

### `src/app/` — the top
| File | What it does |
|---|---|
| `App.tsx` | the top screen (the map screen plus popups) |
| `config.ts` | **every setting in one place:** prices, lifetimes, sizes, limits, admin keys, Google ID, the server (`SERVER`), P2P (`P2P`: relays, page size 13, links, timings) |
| `base.css` | the black theme (shadcn look): colors and `ui-card`, `ui-btn`, `ui-input`… |

### `src/map/` — the map screen
| File | What it does |
|---|---|
| `MapScreen.tsx` | puts it all together; keeps the C++ engine in step with posts; tells sync + P2P what's on screen |
| `MeMenu.tsx` | "Me": name, photo (**Change photo**), preview video, **your free account (Save my account)**, paid login |
| `AdminMenu.tsx` | "⚙ Admin" (admins only): live zoom, profile zones, every post |
| `PickLocation.tsx` | the pin in the middle while you choose a spot |
| `Popover.tsx` | the small button + card used by Me and Admin |
| `my-location.ts` | GPS (the blue dot) |
| `detail-levels.ts` | what the map shows at each zoom (for the zoom readout) |
| `geo-types.ts` | the LatLng type |
| `engine/engine.ts` | the bridge to C++: loads `engine.wasm`, input, textures, tiles |
| `engine/tile-worker.ts` | builds map tiles in the background (same C++) |
| `engine/gpu/` | `webgpu.ts`, `webgl2.ts`, `backend.ts`: run C++'s draw commands on the GPU |
| `engine/stats-reporter.ts` | dev only: map stats in the terminal |

### `src/posts/` — red pixels, icons, zone images
| File | What it does |
|---|---|
| `post-types.ts` | what a post looks like (zod) |
| `post-signing.ts` | signs posts, the anti-spam puzzle, `checkPost()` (the check every post goes through), the 10-a-minute limit |
| `posts-store.ts` | the posts + the draft; submit (sign → pay → send to the server); posts from the server, phones and this device; delete; admin reset |
| `local-posts.ts` | a copy on this device so the map shows posts instantly (with their paid stamps) |
| `takeover.ts` | paid ads delete older free pixels under them |
| `AdminPosts.tsx` | admin: every post, fly to it, delete, reset all |
| `flow/` | "+ Post" in 4 steps: `PostFlow.tsx`, `steps.ts`, `StepKind`, `StepWhere`, `StepSay`, `StepCheck` |

### `src/profiles/` — profile zones and the people in them
| Folder / file | What it does |
|---|---|
| `zones/` | `zone-types.ts` (signed by the admin), `zones-store.ts` (from the server; admin save/delete), `AdminZones.tsx` |
| `members/` | `member-types.ts`, `members-store.ts`: joined profiles from the server, one zone at a time; ★ PAID only with the server's stamp |
| `social/` | `social-store.ts` (chat + pokes, sent through `p2p/messages.ts`; follows stay private), `ChatPanel.tsx`, `PeopleList.tsx` |
| `clips/` | preview videos + check-ins: `clip-encode.ts` (any video → a short square clip), `ClipRecorder.tsx`, `clips-store.ts` (**this device only for now**) |
| `view/` | the zone page: `ProfilesOverlay` (grid + pager + box), `AppleWatchGrid`, `Pager` ("26 people · ● 3 here now"), `ProfileSheet` (the box), `MeSheet` (Upload popup with **Change photo**), `SignUp` (with the **free account** line), `ProfileForm`, `TipDialog`, `Face`, `SlideSheet`, `look.ts` |
| `people.ts` | who is in a zone (joined profiles + people who posted there) |

### `src/identity/` — you (free)
| File | What it does |
|---|---|
| `keys.ts` | **your account**: an Ed25519 key made by itself the first time you open the site. No email, no password. Signs your posts and profile |
| `profile.ts` | your name (`name#1234tag`), photo, bio |
| `box.ts` | seals chat, pokes and P2P setup so only one person can open them (X25519 + AES-GCM, from the same key) |
| `backup.ts` + `SaveAccount.tsx` | **Save my account**: a code that IS your account; paste it in another browser to get it back |
| `ChangePhoto.tsx` | the **Change photo** button |
| `google.ts` | Google sign-in (only for the paid login) |

### `src/paid-user/` and `src/payments/` — money (TEST mode)
| File | What it does |
|---|---|
| `paid-user/paid-store.ts` | your paid account as the server sees it; the 24-hour countdown |
| `paid-user/PaidLogin.tsx`, `PaidBadge.tsx` | the "Paid login" button + popup, the white ★ PAID badge |
| `payments/checkout.ts`, `CheckoutModal.tsx` | the TEST checkout screen (the server then stamps the purchase) |
| `payments/tips-store.ts` | tips: **placeholder** until Stripe |

### `src/sync/` — the live link to the server
| File | What it does |
|---|---|
| `live.ts` | one WebSocket. Reconnects by itself (1 s, 2 s, 4 s… 30 s), and right away after sleep, coming back online, or showing the tab. Splits big messages, opens squeezed replies, keeps replies in order |
| `negentropy.ts` | catching up set by set: 16 short fingerprints, the server answers "same" or only what differs. Also takes items from phones (`fromPeer`) and keeps the server's signed proofs |
| `areas.ts` | the map squares (zoom 12, ~8 km) on screen, nearest first |
| `server-api.ts` | every request to the server, the signed texts, paid stamp checks, plain-word errors |
| `outbox.ts` | free posts made offline wait here and go out when you're back |
| `gen/protocol.ts` | made from `server/app/protocol.def` (don't edit) |

### `src/p2p/` — phones share with each other first
| File | What it does |
|---|---|
| `relays.ts` | finding each other on free public **Nostr relays**. A throwaway key per visit; short-lived ("ephemeral") notes only; room names are hashed |
| `rooms.ts` | **rooms** = a zone page, or the map square in the middle of your screen. Signed "I'm here" notes (relays + server). People are split into **pages of 13**, linked in a **ring** both ways **+ shortcuts** (max 4 links per room) |
| `peers.ts` | **direct links** (WebRTC data channels). Setup messages are sealed; free Google STUN; if a direct link can't be made, the server passes messages on (last resort) |
| `gossip.ts` | a new post spreads phone to phone (up to 4 hops). Checked before it's passed on. A phone that can reach the server hands it on |
| `snapshot.ts` | **loading from people first**: ask a linked phone (helpers first) for its copy, check it against the server's signed proof, then the server only says "same" |
| `presence.ts` | who's on a zone page right now ("● 3 here now") |
| `messages.ts` | chat + pokes, **sealed and signed**: 1. direct link → 2. relays → 3. the server's mailbox (kept 30 days) |
| `checks.ts` | checks on everything from other phones: "I'm here" notes, proofs, mail, and a limit per phone (~60 messages a second) |
| `seeding.ts` | helping newcomers, kept light: never on "Save data" or a low battery; a few copies every 10 s |
| `start.ts` | starts P2P (called by `main.tsx`) |

### `src/shared/` and `src/dev/`
| File | What it does |
|---|---|
| `shared/images/` | `jxl.ts` (JPEG XL), `resize-image.ts` |
| `shared/work/` | the anti-spam puzzle (in a background thread) |
| `shared/dev-log.ts` | dev-only lines in the terminal |
| `dev/demo-profiles.ts` | dev-only demo people for zones |

---

## server/: the back end

One small C program (`server/geofence`, about 680 KB). One thread, one loop, one SQLite file.
It locks itself down after start-up (Landlock + seccomp). Full details: `server/README.md`.

```
server/
├── Makefile             make · make dev · make test · make check (memory checker) · make fuzz
├── engine/              freak-kit parts, copied as-is: ws.c (WebSocket), sandbox.c, hash.h, pack.h
├── vendor/              Monocypher: Ed25519 signatures (the same kind browsers make)
├── app/
│   ├── main.c           the loop: connections, hello, each message → its feature; run-out items every minute
│   ├── server.h         what features share: a connection, replies, the clock
│   ├── config.h         settings (in step with src/app/config.ts)
│   ├── protocol.def     EVERY message both ways → gen/protocol.h + src/sync/gen/protocol.ts
│   ├── json/            reads JSON; writes JSON and numbers EXACTLY like JavaScript (so signatures match)
│   ├── db/              schema.sql + db.c: the only place with SQL
│   ├── checks/          sha256, signatures, the anti-spam puzzle, rate limits, JavaScript text rules
│   ├── posts/           free pixels + paid ads: the same checks as the app's checkPost()
│   ├── zones/           profile zones (admin-signed)
│   ├── members/         joined profiles: one zone at a time; an old join can't be replayed
│   ├── admin/           admin keys; delete any post, reset all, delete a zone
│   ├── paid/            ★ ALL PAID STUFF: stamps.c, accounts.c (24-hour rule), checkout.c (TEST), ads.c (takeover)
│   ├── sync/            areas.c (map squares), negentropy.c (catch-up), snapshot.c (squeezed replies), live.c (push)
│   └── p2p/             the server's part of P2P:
│                          intro.c    rooms + introductions when relays fail
│                          seed.c     picks 2 phones per room to help newcomers
│                          fallback.c passes messages between phones that can't link directly
│                          mailbox.c  sealed chat/pokes for people who are offline (30 days)
│                          proof.c    signs "this set had N items with fingerprint F"
├── tests/               test_checks, test_paid, test_sync, test_p2p (C) · e2e.mjs · fuzz/
├── tools/               gen-protocol.mjs
└── deploy/              Caddyfile + geofence.service (the $4 droplet)
```

**What the server stores** (`server/data/`, never in git): `geofence.db` (posts, zones,
profiles, deletions, paid accounts, paid ads, the mailbox) and `server-key` (signs paid
stamps and proofs; back it up).

---

## engine/: the C++ map

`engine/src/engine.cpp` (+ `mvt.hpp` tile decoder, `gfx.hpp` draw commands, `third_party/`
earcut) builds `public/engine.wasm` (~180 KB).

| In C++ | Not in C++ (and why) |
|---|---|
| camera: pan, zoom, pinch, fling, fly-to | GPU calls (`gpu/`): browsers only give the GPU to JavaScript |
| vector tiles: decode, triangulate, roads | downloading tiles: `fetch` is JavaScript-only |
| tile cache, blurry parent while loading | images + text → pixels: the browser's decoders and fonts |
| the dark style, place names | JPEG XL: libjxl WebAssembly (not ours) |
| posts on the map, cards, focus mode | GPS: `navigator.geolocation` |
| hover / tap hit-tests | buttons and forms: SolidJS |
| cross streets ("S Figueroa St & W 37th St") | saving + sharing: `src/sync/`, `src/p2p/`, the server |
| my location dot, profile zones | payments: the server (`server/app/paid/`) |
| skipping frames when nothing moved | |

```
 mouse / touch ──► JS ──► C++ camera + hit-testing
 tile bytes ─────► Worker (C++ decode + triangulate) ──► C++ uploads to GPU
 C++ every frame ──► draw commands ──► WebGPU (one render pass, 4x MSAA) or WebGL2
```

---

## What we took from webtorrent-db (and what we didn't)

[webtorrent-db](https://github.com/maddi115/webtorrent-db) is our earlier project: a link
database that lives only in browsers, shared over WebRTC, with no server at all.
Here the **server is the judge** and P2P does the heavy lifting, so we took its **ideas**
and rewrote them for this app (TypeScript + SolidJS + our C server). No file was copied as-is.

### Taken, and how it's used here

| From webtorrent-db | Here | What changed |
|---|---|---|
| `shared/signing.js`: Ed25519 keys made in the browser (WebCrypto), base64url 43/86 letters | `src/identity/keys.ts` | same idea; also checked in C on the server; the key also seals chat (`box.ts`) |
| `shared/work.js`: anti-spam puzzle, 18 bits | `src/shared/work/` + `server/app/checks/work.c` | same puzzle; the server checks it too |
| 10 posts a minute per person (gossip trust rules) | `post-signing.ts` + `server/app/checks/limits.c` | enforced by the server, not only by peers |
| `shared/admin.js` + `network/deletes.js`: admin keys, signed deletes, "clear all" | `server/app/admin/`, `src/sync/server-api.ts` | the server checks and applies them; phones just get the result |
| `shared/username.js`, `profile.js`: short names + photo | `src/identity/profile.ts` | `name#1234tag` names |
| `shared/negentropy.js` + `smartSync.js`: compare fingerprints, swap only what differs | `src/sync/negentropy.ts` + `server/app/sync/negentropy.c` | simpler: 16 buckets, phone ↔ server; the server's versions win |
| `shared/snapshot.js` + `snapshotManager.js`: newcomers get a copy from peers | `src/p2p/snapshot.ts` + `server/app/sync/snapshot.c` | a peer's copy is checked against the **server's signed proof**; the server squeezes its own replies (deflate) |
| `network/roomNetwork.js`: cells of 4 linked in a ring + shortcuts | `src/p2p/rooms.ts` | rooms are zone pages + the map spot; pages of 13; ring both ways + shortcuts |
| finding peers through Nostr relays (Trystero does this) | `src/p2p/relays.ts` | our own small Nostr client (no Trystero), ephemeral notes, hashed room names |
| `network/gossip.js`: pass new items to peers | `src/p2p/gossip.ts` | checked before passing on; handed to the server |
| `network/presence.js` / `roomPresence.js` | `src/p2p/presence.ts` | "● 3 here now" on zone pages |
| `ui/seedingMode.js`: helping share | `src/p2p/seeding.ts` + `server/app/p2p/seed.c` | the server picks 2 helpers per room; phones stay light (battery, Save data) |
| `tools/bootstrapRelay.mjs`: our own small relay | `scripts/dev-relay.mjs` | dev only, keeps nothing |
| reconnect right away after sleep (its latest change) | `src/sync/live.ts` | also re-joins rooms and catches up |
| `test/sync-test.mjs`: browsers syncing in a test | `server/tests/e2e.mjs` | talks to the real server like the app; multi-browser P2P tests are run by hand for now |

### Not taken, and why

| From webtorrent-db | Why not here |
|---|---|
| **Trystero** | we only need a small part of it; our own Nostr + WebRTC code is smaller and lets the server be the backup |
| **SQLite WASM + IndexedDB storage + search** | the server keeps the real copy; phones only need a small cache |
| **Storing posts on Nostr relays** (`nostrStore.js`, kind 30078) | the server is the final copy. Relays here only pass short notes and keep nothing |
| **WebTorrent downloads, magnet / instant.io links, ThumbHash previews** | this app is about places, not files |
| **Its snapshot file format** (column-packed, chunks from several peers) | our sets are small; a JSON copy checked against the server's proof is enough |
| **6 topic rooms, room picker, "room full → next room"** | our rooms are real places (zone pages, map spots) |
| **One global chat** (`chat.js`, `chatRelay.js`) | here chat is private, one person to one person, sealed |
| **TURN worker** (Cloudflare, `tools/turn-worker/`) | TURN costs money. If phones can't link directly, our server passes messages instead |
| **Always-on helper browser** (`tools/helper.mjs`) | the server is always on, and it picks helper phones |
| `linkPeers.js` (who has which item), peer table, its UI, CSS, `index.html` | this app has its own screens and map |
| **No server at all** | here the server is the judge: paid stuff, admin, the final copy |

(Note: webtorrent-db signs posts with **Ed25519** too. Its `@noble/secp256k1` is only for
Nostr notes, just like our `@noble/curves` here.)

---

## Design rules

1. **The server is the judge.** Phones can share and show things early, but after a catch-up
   the server's copy wins. A post that only exists on phones (made offline) is handed to the
   server by its author or any phone that can reach it, and checked again there.
2. **Paid is server-only.** Paid login, buying, paid ads, ★ PAID: only through the server,
   proven by its stamp. Never over P2P.
3. **Everything is checked everywhere.** Signatures, the anti-spam puzzle, lifetimes, the
   10-a-minute limit: the app checks, every phone checks, the server checks.
4. **P2P only where it helps.** Public map posts, copies of spots and zone pages, presence:
   yes. Private things (chat, pokes) are **sealed for one person** and go only to them (or
   wait sealed in the server's mailbox). Nothing private is ever broadcast to a room.
5. **Signed texts match byte for byte** between `src/` and `server/app/`. The server writes
   JSON and numbers exactly like JavaScript, and there are tests against real JavaScript output.
6. **Cheap.** One $4 droplet, SQLite, free public relays, free STUN, no TURN, no extra services.

---

## Using the app

The map is **dark** (like a "dark matter" map): grey roads, parks and water a shade apart,
place names that never overlap, and street detail that comes in as you zoom (bigger streets
from zoom 11, neighborhood streets from 14, alleys and buildings from 16, footpaths from 17:
`src/map/detail-levels.ts`). Colors are in `engine/src/engine.cpp` (`STYLES_DARK`).

| Where | What |
|---|---|
| Bottom-middle | **Me** (your photo) · **Paid login** · **+ Post** · **◎** my location (long-press turns it off) |
| Top-left | **⚙ Admin**, only for admins |

**+ Post** in 4 steps ("Step X of 4", Back / Next):
1. **What kind:** red pixel (free), custom icon or zone image (needs the paid login).
2. **Where:** move the map under the pin, or draw a ▭ rectangle / ⬟ shape for a zone image.
3. **Say something:** the comment, plus the picture for paid posts.
4. **Check and post:** "Post for free" or "Pay $X & post" (TEST checkout).

Offline? A free post is saved on your device, spreads to nearby phones, and goes to the
server when you're back.

### Profile zones

Tap a purple zone and the zone page grows out of the spot you tapped:
- **the grid:** you at the top, everyone else below; drag sideways for the side faces
- **pull and hold** past the bottom (or top) for about a third of a second = next (or previous) page
- **one quiet line:** `1 2 · 26 people · ● 3 here now`
- **the box:** ‹ Map · the zone name · 💬 Messages · Following; then the selected person and
  their buttons: **💬 Message · 👋 Poke · + Follow · 💸 Tip**, or for you: Join zone / **⬆ Upload**
- **the Join screen** says a free account was made for you (no email, no password)
- **⬆ Upload** (tap your own face): Preview video, Check in, **Change photo**, Edit profile, Leave zone
- **chat and pokes** are free, private and sealed: they go straight to the other person, or
  wait on the server (sealed) until they're back
- **follows** stay on your device (private)
- **check-ins** get a neon orange → red → blood orange ring; the 3-second check-in plays first
  (TODAY), then the preview video loops (PREVIEW)
- paid users stand out in white (ring, ★ PAID badge, card edge)

**Video clips** (on your device for now; sharing them comes next):
- **Preview video:** 5 seconds, 14 days. Pick any video and choose which 5 seconds, or record.
- **Check in:** 3 seconds, camera only (really you, today), 31 hours.

**Free profiles stay** until you press Leave zone. Only paid accounts have the 24-hour rule.

### Your free account

Your account is a key your browser made the first time you opened the site. Clearing the
browser loses it, so: **Me → Save my account** copies a code. Keep it safe (anyone with it
IS you). **Use a saved account** on another browser brings the same account back.
It's one account per browser; a second browser (or incognito) is a second person.

---

## Admin, paid account, Google

### Become the admin
1. Open the site with `?admin` (e.g. `http://localhost:3000/?admin`).
2. ⚙ Admin → Profile zones → **Copy my key**.
3. Paste it into `ADMIN_KEYS` in `src/app/config.ts`, and into `server/data/admin-keys`
   (one key per line) so the server agrees.

In `npm run dev` the server runs with `--dev`, and `?admin` makes you admin for testing.

**Admin can:** draw and **Save** zones (everyone sees them right away), delete zones, delete
any post (⚙ Admin list, or tap a post on the map), **Reset all posts**. All of it goes
through the server and reaches everyone. **Copy zones backup** makes `public/profile-zones.json`,
shown only when the server can't be reached.

**Demo profiles** (dev only): ⚙ Admin → **Fill zones with demo profiles** / **Remove demo**.

### Paid account (TEST mode)
- "Paid login" on the map and the zone page. It's a separate login, for buying things.
- The server makes the account (signed with your key) and keeps it.
- **No purchase within 24 hours = the paid account is deleted** (the server enforces it).
- A paid post: sign → TEST checkout → the server stamps it as paid → post. The stamp is what
  makes it paid for everyone.

### Real Google sign-in for the paid login (optional, free)
1. console.cloud.google.com → make a project.
2. OAuth consent screen: External, app name, your email.
3. Credentials → OAuth client ID → Web application; origin `http://localhost:3000` (and your domain later).
4. Paste the Client ID into `GOOGLE_CLIENT_ID` in `src/app/config.ts`.

(It's still a TEST account; the server checks real Google sign-ins in Phase 5.)

---

## How fast is it

| Test | Result |
|---|---|
| Map frame, headless Chrome, software GPU (WebGPU) | 60 fps, ~0.13 ms a frame (~1% of the budget) |
| Map frame, software GPU (WebGL2) | 47–60 fps, 0.1–0.6 ms |
| Tile decode + triangulate | 0.2–1 ms per tile, in a background worker |
| Site code (JS + CSS) | ~650 KB; the JPEG XL codec only loads when you upload |
| Server | ~680 KB program, a few MB of memory; fine on a $4 droplet |

Why: no drawing when nothing moves; heavy work off the main thread; tiles become GPU meshes
once; one render pass per frame; the server never waits on anything.

---

## What works today and what's next

**Works:**
- the map, posts, paid ads (TEST), takeover
- profile zones, joined profiles, ★ PAID with server stamps
- the C server (final copy, catch-up after sleep, admin, paid)
- P2P: rooms, direct links, gossip, loading from people, "here now"
- private sealed chat + pokes with an offline mailbox
- Save my account, Change photo

**Not yet:**
- video clips are on your device only
- tips are a placeholder
- payments are TEST
- not deployed yet

**Phases:**
1. Clean up · 2. Solid 2 · 3. Profiles: **done**
4. a. C server · b. P2P: **done**
5. Clips on Cloudflare R2 (share the videos) — next small step
6. Payments: Stripe (`server/app/paid/`), tips, real Google sign-in
7. Ship: the $4 droplet, Caddy, your domain (`server/README.md` has the steps)

Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors,
[OpenMapTiles](https://www.openmaptiles.org/), tiles by [OpenFreeMap](https://openfreemap.org).
