# ARCHITECTURE.md: where everything is

Rules are in **AGENTS.md**. This file is the map.

## The folders

```
geo-fenced-images-ads/
├── README.md              what it is, how to run it, admin + Google setup
├── AGENTS.md              rules (read first)
├── ARCHITECTURE.md        this file
├── CLAUDE.md              points AI tools to AGENTS.md
├── engine/                C++ map engine
│   ├── src/engine.cpp       camera, tiles, posts, profile zones, hover, cross streets, location
│   ├── src/mvt.hpp          vector tile decoder
│   ├── src/gfx.hpp          draw commands C++ sends to the GPU code
│   ├── third_party/         earcut (polygon triangles)
│   └── build.sh             builds public/engine.wasm
├── public/
│   ├── engine.wasm          compiled engine (committed)
│   └── profile-zones.json   published profile zones (signed by the admin)
├── archive/               old versions, not used
├── scripts/
│   ├── dev.mjs            npm run dev: builds + starts the C server, the dev relay, then the Vite site
│   └── dev-relay.mjs      a tiny local Nostr relay for P2P in dev (the real site uses public ones)
├── server/                the C server (details: server/README.md)
│   ├── engine/              freak-kit parts: WebSocket, sandbox (FREAK_KIT_VERSION says which)
│   ├── vendor/              Monocypher (signatures)
│   ├── app/
│   │   ├── main.c             one epoll loop: connections, messages, run-out items
│   │   ├── config.h           server settings (in step with src/app/config.ts)
│   │   ├── protocol.def       EVERY message both ways → gen/protocol.h + src/sync/gen/protocol.ts
│   │   ├── json/ db/ checks/  JSON exactly like JavaScript, SQLite, signatures + puzzle + limits
│   │   ├── posts/ zones/ members/ admin/   one folder per feature, like src/
│   │   ├── paid/              ★ ALL paid stuff: stamps, accounts, ads + takeover, checkout
│   │   ├── sync/              map squares, catch-up (negentropy), squeezed replies, live push
│   │   └── p2p/               the server's part of P2P: intro.c (rooms, introductions), seed.c (2 sharers
│   │                          per room), fallback.c (last-resort relay), mailbox.c (offline mail), proof.c
│   ├── tests/               C tests, end-to-end test, fuzzer
│   └── deploy/              Caddyfile, geofence.service (the $4 droplet)
└── src/
    ├── main.tsx           starts the app
    ├── app/
    │   ├── App.tsx          top-level screen
    │   ├── config.ts        ALL settings: sizes, prices, limits, admin keys, Google ID
    │   └── base.css         black theme (shadcn look): colors + ui-card, ui-btn, ui-input…
    ├── map/               the map screen
    │   ├── MapScreen.tsx    puts everything together, keeps the engine in sync
    │   ├── MeMenu.tsx       "Me" (top-left): your name + photo, paid account, your posts
    │   ├── AdminMenu.tsx    "Admin" (admins / ?admin only): live zoom, profile zones, posts
    │   ├── detail-levels.ts what the map shows from which zoom (for the zoom readout)
    │   ├── Popover.tsx      the small button + card used by Me and Admin
    │   ├── PickLocation.tsx the pin in the middle while choosing a spot (step 2)
    │   ├── my-location.ts   GPS (blue dot)
    │   ├── geo-types.ts     LatLng type
    │   ├── map.css
    │   └── engine/          bridge to the C++ engine
    │       ├── engine.ts      loads engine.wasm, input, textures, tiles, profile zones
    │       ├── tile-worker.ts builds tiles in the background (same C++ code)
    │       ├── stats-reporter.ts  dev-only stats in the terminal
    │       └── gpu/           webgpu.ts, webgl2.ts, backend.ts: run C++'s draw commands
    ├── posts/             red pixels, icons, zone images
    │   ├── post-types.ts    what a post looks like
    │   ├── post-signing.ts  signing, anti-spam puzzle, checks, rate limit
    │   ├── posts-store.ts   posts + the draft, all post actions
    │   ├── local-posts.ts   saving in this browser
    │   ├── takeover.ts      ads delete the older free pixels under them
    │   ├── AdminPosts.tsx   admin: every post, fly to / delete / reset all
    │   ├── flow/            making a post, one question per screen:
    │   │   ├── PostFlow.tsx   "+ Post" button → Step X of 4, Back / Next, the "Posted ✓" toast
    │   │   ├── steps.ts       the 4 steps and the 3 kinds
    │   │   └── StepKind, StepWhere, StepSay, StepCheck (.tsx)
    │   └── posts.css
    ├── profiles/          profile zones and the profiles view
    │   ├── people.ts        who is in a zone (joined profiles + posters)
    │   ├── zones/           zone-types.ts, zones-store.ts, AdminZones.tsx, admin-zones.css
    │   ├── members/         member-types.ts, members-store.ts (joined profiles, stay until you leave)
    │   ├── social/          social-store.ts (chat, follows, pokes; this device until the server),
    │   │                    ChatPanel.tsx, PeopleList.tsx (Messages / Following)
    │   ├── clips/           video clips: clip-types.ts, clips-store.ts (IndexedDB on this device),
    │   │                    clip-encode.ts (any video or the camera → a short square clip),
    │   │                    ClipRecorder.tsx (pick a video + choose which 5 s, or record), clips.css
    │   └── view/            ProfilesOverlay (grid + pager + box), AppleWatchGrid (scroll, sideways,
    │                        pull-and-hold paging, plays the preview video), Pager (1 2 · 26 people),
    │                        ProfileSheet (the box: ‹ Map, your photo, the person, one main button),
    │                        MeSheet (the "Upload" popup), SlideSheet (panels that slide up),
    │                        TipDialog, SignUp (free),
    │                        ProfileForm (+ preview video), Face, look.ts, profiles.css
    ├── identity/          you (free): keys.ts (your account key, made by itself), profile.ts (name, photo, bio),
    │                      box.ts (sealing chat for one person), backup.ts + SaveAccount.tsx ("Save my account"),
    │                      ChangePhoto.tsx, google.ts (Google sign-in, used by the paid login)
    ├── paid-user/         paid accounts (separate login, white look):
    │   ├── paid-types.ts    what a paid account looks like
    │   ├── paid-store.ts    sign in (placeholder Google), sign out, 24-hour rule, "bought"
    │   ├── PaidLogin.tsx    "Paid login" button (map + zone page) and the disclaimer popup
    │   ├── PaidBadge.tsx    the white ★ PAID badge
    │   └── paid-user.css
    ├── payments/          checkout.ts + CheckoutModal.tsx + checkout.css (test mode),
    │                      tips-store.ts (tips + "sign in with Google to get paid", placeholder)
    ├── sync/              the live link to the server:
    │   ├── live.ts          one WebSocket: reconnects (also after sleep), pieces, squeezed replies
    │   ├── negentropy.ts    catch-up set by set (16 bucket fingerprints), live put/del, who owns which set
    │   ├── areas.ts         map squares on screen (zoom 12)
    │   ├── server-api.ts    every request + signed texts, paid stamp checks, plain-word errors
    │   ├── outbox.ts        free posts made offline wait here
    │   └── gen/protocol.ts  made from server/app/protocol.def (don't edit)
    ├── p2p/               phones share with each other first (Phase 4b):
    │   ├── relays.ts        finding each other on free public Nostr relays (throwaway key per visit)
    │   ├── rooms.ts         rooms = zone pages + the map square in the middle; who to link with (pages of 13, ring + shortcuts)
    │   ├── peers.ts         direct links (WebRTC); setup messages sealed; server fallback
    │   ├── gossip.ts        new posts spread phone to phone (4 hops); handed on to the server
    │   ├── snapshot.ts      load a set from people first (checked against the server's proof)
    │   ├── presence.ts      who's on a zone page right now
    │   ├── messages.ts      chat + pokes: direct → relays → the server's mailbox
    │   ├── checks.ts        checks on everything from other phones; per-phone limits
    │   ├── seeding.ts       helping newcomers, kept light (no "Save data", no low battery)
    │   └── start.ts         starts it (main.tsx)
    ├── shared/            images/ (JPEG XL, resize), work/ (anti-spam puzzle worker), dev-log.ts
    └── dev/               demo-profiles.ts (only in npm run dev)
```

## Who uses whom

```
main.tsx → app/App → map/MapScreen
                       ├── map/engine (C++ bridge)   ← draws posts + profile zones
                       ├── posts/flow/PostFlow       ← posts-store, paid-store
                       ├── map/MeMenu                ← identity/profile, posts-store, paid-user
                       ├── map/AdminMenu → profiles/zones/AdminZones
                       ├── payments/CheckoutModal    ← checkout
                       ├── paid-user/PaidLogin       ← paid-store, members-store
                       └── profiles/view/ProfilesOverlay ← zones-store, members-store, people, posts-store
everything → identity/ (keys, profile) and shared/ (images, work, dev log)
posts-store, zones-store, members-store, paid-store → sync/ (the server)
posts-store, zones-store, social-store, ProfilesOverlay → p2p/ (rooms, gossip, messages, presence)
p2p/ → sync/ (the server is the backup and the judge) and identity/ (keys, sealing)
posts-store, members-store, the profile box → paid-user/paid-store (is this person paid?)
```

## How data flows

- **A post:** "+ Post" → 1 What kind → 2 Where → 3 Say something → 4 Check (posts/flow/) →
  `posts-store.submit()` signs it and solves the anti-spam puzzle →
  (paid: test checkout → `server.checkout()` → the server's stamp) → `server.post()` → the
  server checks it all again and saves it → everyone watching that map square gets it live →
  `receivePosts()` / the "a:" set owner checks it (paid ads need the stamp) → MapScreen sends
  posts to the C++ engine, which draws them. Offline free posts wait in `sync/outbox.ts`.
- **P2P:** the map's middle square and an open zone page are rooms (`p2p/rooms.ts`). Phones say
  "I'm here" on the Nostr relays and to our server, link directly with a few others, and:
  load sets from each other first (`snapshot.ts`, then the server only says "same"), spread
  new posts (`gossip.ts`), and send chat/pokes (`messages.ts`). Paid things never come from
  phones: a paid ad or ★ PAID needs the server's stamp, checked like always.
- **Chat / poke:** `social-store` → `p2p/messages.ts` seals it for that person → direct link →
  relays → the server's mailbox (kept 30 days, sent as soon as they connect).
- **Catching up:** the map tells `posts-store.setView()` what's on screen → `areas.ts` picks
  the map squares → `negentropy.ts` sends 16 fingerprints per square → the server answers
  "same", or only what differs. After a reconnect or sleep it all runs again by itself.
- **Place names:** the tile worker pulls them from each tile's `place` layer; C++ picks the ones
  that fit (most important first, no overlaps) and asks JS to draw each name once as a texture
  (`request_place_label` → `engine_set_place_label`). An ad placed
  on older free pixels removes them (`takeover.ts`), the same way on every device.
- **A profile zone:** admin draws it (AdminZones → engine drawing tool) → `zones-store`
  signs it with the admin key → `server.zone()` → everyone gets it (set "zones") and checks
  the admin signature. `public/profile-zones.json` is only the backup when the server is away.
- **Joining a zone:** ProfileSheet → SignUp/ProfileForm → `members-store.join()` signs your
  profile → `server.member()` → everyone following that zone ("m:<zone id>") gets it →
  `people.ts` puts you first in that zone → the grid and sheet show you.
- **Paid account:** "Paid login" → popup with the disclaimer → `paid-store.signIn()` →
  `server.paidSignIn()` (TEST account on the server) → 24-hour countdown starts. A paid post
  needs it; buying stops the countdown. No purchase in 24 h = deleted (by the server).
  **Paid = server stamp:** paid ads and ★ PAID profiles only count with a stamp the server
  signed (`server/app/paid/`); phones drop the paid part without one.
- **Tapping a zone:** C++ hit-test → `engine.ts` → `zones-store.open()` → ProfilesOverlay
  grows from the tap point.

## Where state lives

| State | File | Saved in |
| --- | --- | --- |
| Posts + draft | `posts/posts-store.ts` | the server (+ a copy in localStorage) |
| Profile zones | `profiles/zones/zones-store.ts` | the server (`public/profile-zones.json` = backup) |
| Joined profiles | `profiles/members/members-store.ts` | the server (+ your own in localStorage) |
| Your key, name, photo, bio | `identity/keys.ts`, `identity/profile.ts` | localStorage |
| Paid account (TEST) | `paid-user/paid-store.ts` | the server (`server/app/paid/`) + a copy in localStorage |
| Server's database + key | `server/data/` | SQLite file + `server-key` (never commit) |
| Video clips (preview, check-in) | `profiles/clips/clips-store.ts` | IndexedDB (this device) |
| Tips (TEST) | `payments/tips-store.ts` | localStorage |
| Chat, pokes | `profiles/social/social-store.ts` | localStorage; sent sealed phone to phone or via the server's mailbox |
| Follows | `profiles/social/social-store.ts` | this device only (private) |
| Who's here, links | `p2p/rooms.ts`, `p2p/peers.ts` | memory only |
| Settings | `app/config.ts` | the code |

## Coming later

- **Clips on R2:** share preview + check-in videos (Cloudflare R2, free egress).
- **Phase 5, Stripe:** `server/app/paid/checkout.c` + new `webhooks.c` and `tips.c`.
- **Phase 6, ship:** the $4 droplet (`server/README.md`).
