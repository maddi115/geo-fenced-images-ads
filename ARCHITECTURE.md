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
    ├── identity/          you (free): keys.ts (signing key), profile.ts (name, photo, bio),
    │                      google.ts (Google sign-in, used by the paid login)
    ├── paid-user/         paid accounts (separate login, white look):
    │   ├── paid-types.ts    what a paid account looks like
    │   ├── paid-store.ts    sign in (placeholder Google), sign out, 24-hour rule, "bought"
    │   ├── PaidLogin.tsx    "Paid login" button (map + zone page) and the disclaimer popup
    │   ├── PaidBadge.tsx    the white ★ PAID badge
    │   └── paid-user.css
    ├── payments/          checkout.ts + CheckoutModal.tsx + checkout.css (test mode),
    │                      tips-store.ts (tips + "sign in with Google to get paid", placeholder)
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
posts-store, members-store, the profile box → paid-user/paid-store (is this person paid?)
```

## How data flows

- **A post:** "+ Post" → 1 What kind → 2 Where → 3 Say something → 4 Check (posts/flow/) →
  `posts-store.submit()` signs it and solves the anti-spam puzzle →
  (paid: test checkout) → `receivePosts()` checks it like any incoming post → saved
  (`local-posts.ts`) → MapScreen sends posts to the C++ engine, which draws them.
- **Place names:** the tile worker pulls them from each tile's `place` layer; C++ picks the ones
  that fit (most important first, no overlaps) and asks JS to draw each name once as a texture
  (`request_place_label` → `engine_set_place_label`). An ad placed
  on older free pixels removes them (`takeover.ts`), the same way on every device.
- **A profile zone:** admin draws it (AdminZones → engine drawing tool) → `zones-store`
  signs it with the admin key → saved in this browser → "Copy zones file" →
  `public/profile-zones.json` → every visitor loads it and checks the admin signature.
- **Joining a zone:** ProfileSheet → SignUp/ProfileForm → `members-store.join()` signs your
  profile → `people.ts` puts you first in that zone → the grid and sheet show you.
- **Paid account:** "Paid login" → popup with the disclaimer → `paid-store.signIn()` (placeholder
  Google, TEST account) → 24-hour countdown starts. A paid post (custom icon, zone image) needs
  it and calls `markBought()`, which stops the countdown. No purchase in 24 h = deleted.
  Joined profiles carry a signed `paid` flag, so paid users get the white look.
- **Tapping a zone:** C++ hit-test → `engine.ts` → `zones-store.open()` → ProfilesOverlay
  grows from the tap point.

## Where state lives

| State | File | Saved in |
| --- | --- | --- |
| Posts + draft | `posts/posts-store.ts` | localStorage |
| Profile zones | `profiles/zones/zones-store.ts` | `public/profile-zones.json` (+ admin's working copy) |
| Joined profiles | `profiles/members/members-store.ts` | localStorage |
| Your key, name, photo, bio | `identity/keys.ts`, `identity/profile.ts` | localStorage |
| Paid account (TEST) | `paid-user/paid-store.ts` | localStorage |
| Video clips (preview, check-in) | `profiles/clips/clips-store.ts` | IndexedDB (this device) |
| Tips (TEST) | `payments/tips-store.ts` | localStorage |
| Chat, follows, pokes | `profiles/social/social-store.ts` | localStorage (this device) |
| Settings | `app/config.ts` | the code |

## Coming later

- `server/`: the C backend (freak-kit). It will feed `receivePosts()`, `receiveMembers()`
  and the zones, so everyone sees the same thing.
- `src/net/`: the browser side of the connection, generated from the server's protocol file.
