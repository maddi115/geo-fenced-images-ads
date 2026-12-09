# NOTES.md: read this first (people and AI models)

Short rules for working on this project. Keep it up to date.

## The stack

| Part | What | Where |
| --- | --- | --- |
| UI | **SolidJS 2** + TypeScript, built with Vite | `src/ui-new/` |
| Map | Our own **C++ engine**, compiled to WebAssembly, drawn with WebGPU (WebGL2 fallback) | `engine/`, `public/engine.wasm` |
| Bridge | TypeScript that feeds the engine: GPU calls, tile downloads, textures, input | `src/infrastructure/engine/` |
| Profiles | Admin-only profile zones (purple on the map) + full-screen profiles view | `src/use-cases/profiles/`, `src/ui-new/components/profiles/` |
| Server | *(coming)* freak-kit C server: posts, users, images, Google sign-in | `server/` |
| Hosting | One $4 droplet + Caddy + Cloudflare free tier | see the stack file |

No Leaflet, no MapLibre, no Supabase, no Next.js. Old versions live in `archive/` and are not used.

## Rules

1. **This project uses Solid 2.0. Do not use Solid 1.x patterns.**
   - `render` comes from `@solidjs/web`, not `solid-js/web`.
   - Setting a signal does not update it right away: reading it on the next line gives the
     old value. Read it after the update finishes, or use the value you just set.
   - Store setters take a function: `setDraft((d) => { d.comment = text; })`.
     Object and path forms (`setDraft({ ... })`, `setDraft('comment', text)`) crash in 2.0.
   - `createEffect` takes two functions: `(compute, apply)`. Read in compute, act in apply.
   - Start-up and clean-up code goes in `onSettled(() => { ...; return cleanup; })`, not `onMount`/`onCleanup`.
   - Classes: `class={['card', { active: on() }]}`, not template strings.
   - Do not destructure `props`. Components run once.
   - Full reference: `node_modules/solid-js/CHEATSHEET.md`.
2. **The map is drawn by C++, not by HTML.** Posts, pixels, icons, zones and hover are in
   `engine/src/engine.cpp`. The UI only shows panels, forms and buttons on top.
3. **Nothing heavy runs while idle.** Only small timers (the stats box, removing expired posts).
   The map skips frames when nothing changed.
4. **Rebuild the engine** after changing `engine/src/*`: `./engine/build.sh`.
5. **Check before handing over:** `npm run typecheck` and `npm run build` must both pass.
6. **Needs Node.js 22.12 or newer** (Solid 2 and Vite 8 require it).
7. **Effects act on values, not reads.** In `createEffect(compute, apply)`, read signals and
   stores only in `compute`. Solid's dev checks warn in the browser console if you don't.

## Profile zones (admin only)

- Busy places (a stadium, a campus) the admin draws. Tapping one opens the profiles view
  over the whole screen: everyone who has a post inside the zone.
- Each zone is **signed with the admin's key**. The app ignores zones not signed by a key in
  `PROFILE_ZONES.ADMIN_KEYS` (`src/config-new/constants.ts`), and any zone that was edited.
- Become admin: open the site with `?admin` at the end of the address, press **Copy my key**,
  paste it into `ADMIN_KEYS`, rebuild. (In `npm run dev`, `?admin` makes you admin for testing.)
- Publish zones: draw and name them, press **Copy zones file**, paste into
  `public/profile-zones.json`, deploy. The C server will replace this file later.
- Who shows up: people who added their profile ("Join zone"; you first), then people with a
  post inside the zone. 13 per page.
- Until the server exists, a joined profile is only visible on the device that joined.

## Profiles view (the look of proximity-profiles-solid)

- Black screen. Top: the Apple Watch grid (`AppleWatchGrid.tsx`, canvas, draws only while
  moving). Bottom: the sheet (`ProfileSheet.tsx`): Welcome → sign-up → "Live at …".
- Sign-up: name (1–5 letters), photo, bio, signed with your key (`members-store.ts`).
  Joined profiles leave on their own after `PROFILE_ZONES.JOIN_HOURS`.
- Followings, Messages, Pulse, Reveal, Slap and Follow are shown greyed out ("soon"):
  they need payments and the server.

## Demo profiles (only in `npm run dev`)

Admin panel → **Fill zones with demo profiles**: adds 25 sample profiles (cartoon faces made
in the browser with DiceBear Avataaars) to every zone, sets your photo from
`MY_DEMO_PHOTO` in `src/dev/demo-profiles.ts`, and joins you, which makes 2 full pages.
**Remove demo** takes them out again. None of this is in a real build.

## Sign up with Google (optional, free)

1. Go to console.cloud.google.com, make a project (any name).
2. APIs & Services → OAuth consent screen: External, app name, your email. Save.
3. APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
4. Authorized JavaScript origins: `http://localhost:3000` (and your real domain later).
5. Copy the Client ID into `GOOGLE_CLIENT_ID` in `src/config-new/constants.ts`.

Empty `GOOGLE_CLIENT_ID` = the Google button is hidden. Google only fills in the name and
photo; nothing from Google is saved. The C server will check Google sign-ins properly later.

## Folders

```
src/
  main.tsx              entry point
  config-new/           constants (sizes, zoom levels, prices, limits)
  domain/geo/           lat/lng types
  use-cases/posts/      post types, signing, drafts, the posts store
  use-cases/profiles/   profile zones (signed by the admin), joined profiles (signed by each
                        person), who is in a zone
  infrastructure/       engine bridge, identity (keys, profile), images (resize, JPEG XL),
                        location, payments (test mode), storage, background work
  ui-new/               App, map screen, post composer, checkout
  ui-new/components/profiles/  profiles view: grid, pager, sheet, welcome, sign-up, admin panel
public/profile-zones.json  published profile zones (admin-signed)
engine/                 C++ map engine source + build script
public/engine.wasm      compiled engine (committed)
archive/                old versions, not used
```

## Plan (phases)

1. Clean up: archive old files, remove unused packages. **Done**
2. Upgrade to Solid 2. **Done**
3. Profiles: admin-only zones; tap one and the profiles view covers the screen;
   original black look, 13 per page, sign up and join. **Done**
4. C server (freak-kit): posts by map area, server checks, images, Google sign-in check,
   zones and joined profiles shared between everyone
5. Payments: Stripe (test mode first)
6. Ship: release file, Caddy, droplet, Cloudflare
