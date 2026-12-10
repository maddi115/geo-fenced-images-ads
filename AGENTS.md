# AGENTS.md: read this first (people and AI models)

Rules for working on this project. The folder map and how data flows are in
**ARCHITECTURE.md**. How to run it and set it up is in **README.md**.

## The stack in one line

SolidJS 2 + TypeScript (Vite) for the screens, our own C++ map engine compiled to
WebAssembly for the map, everything saved in the browser for now. A C server (freak-kit)
comes later. No Leaflet, MapLibre, Supabase or Next.js. `archive/` holds old versions; never use it.

## Where things go

1. **One folder per feature.** Everything about posts is in `src/posts/`, profiles in
   `src/profiles/`, the map in `src/map/`. Look there first.
2. **Same file names everywhere:**
   - `*-types.ts`: what the data looks like (zod schemas + TypeScript types)
   - `*-store.ts`: the state and the actions that change it
   - `PascalCase.tsx`: a screen or a part of one
   - one `.css` file per feature, imported by that feature's main component
3. **Imports go one way:** `app/` → features (`map`, `posts`, `profiles`, `payments`) →
   `identity/` and `shared/`. A feature uses another feature only through its store or
   its types, never its screens. (`map/engine/` reads post types to draw posts; that's allowed.)
4. **All settings live in `src/app/config.ts`.** Prices, sizes, limits, admin keys, Google ID.
5. **Every file starts with 1–3 plain lines** saying what it does. Keep them true.
6. **Dev-only code goes in `src/dev/`** and must be loaded so a real build leaves it out
   (see `loadDemo` in `AdminZones.tsx`).
7. **One look for the map menus: black, like shadcn/ui.** Use the colors and the `ui-card`,
   `ui-btn` (`outline`, `ghost`, `secondary`, `sm`…), `ui-input`, `ui-label`, `ui-muted`
   classes from `src/app/base.css` instead of new colors. One question per screen; keep the
   main screen almost just the map.

## Solid 2 rules (this is NOT Solid 1)

- `render` comes from `@solidjs/web`, not `solid-js/web`.
- Setting a signal doesn't update it right away: reading it on the next line gives the old
  value. Use the value you just set.
- Store setters take a function: `setDraft((d) => { d.comment = text; })`.
  Object and path forms (`setDraft({ ... })`, `setDraft('comment', text)`) crash in 2.0.
- `createEffect(compute, apply)`: read signals and stores **only in compute**, act in apply.
  If apply needs a value, return it from compute, or keep a plain copy (see `showing` in
  `ProfilesOverlay.tsx`). Solid's dev checks warn in the browser console otherwise.
- Start-up and clean-up: `onSettled(() => { ...; return cleanup; })`, not `onMount`/`onCleanup`.
- Seed a signal from another one with `createSignal(() => other())`, not `createSignal(other())`.
- Classes: `class={['card', { active: on() }]}`, not template strings.
- `Index` is gone: use `<For keyed={false}>` or `<Repeat count={n}>`.
- Don't destructure `props`. Components run once.
- Full reference: `node_modules/solid-js/CHEATSHEET.md`.

## Map and performance rules

- **The map is drawn by C++, not HTML.** Posts, pixels, icons, zones, profile zones and hover
  are in `engine/src/engine.cpp`. Screens only put panels and buttons on top.
- **Nothing heavy runs while idle.** The map and the profiles grid only draw when something moves.
- After changing `engine/src/*`, rebuild: `./engine/build.sh` (commits `public/engine.wasm`).

## Free profile vs paid account

- **Free profile** (`identity/`, `profiles/members/`): name, photo, bio, join zones, clips. Free,
  and it stays until the person leaves. Free users get tips by signing in with Google;
  receiving money is always free.
- **Paid account** (`paid-user/`): a separate Google login for people who buy things.
  PLACEHOLDER for now: sign-in pretends and makes a TEST account on the device.
- **24-hour rule:** a paid account that buys nothing within `PAID.DELETE_AFTER_HOURS` is deleted.
  The disclaimer in `PaidLogin.tsx` must always say so. Any purchase calls `paidActions.markBought()`.
- Paid users are marked with the white accent (`PAID.COLOR`) everywhere; keep it subtle and on-brand.
- Google sign-in is for the paid account, and for a free user to receive tips. Never make a
  free user pay to receive.

## Trust rules

- Posts, profile zones and joined profiles are **signed** (Ed25519). Everything that comes in
  is checked first: `receivePosts()`, `receiveMembers()`, and the zone check in `zones-store.ts`.
  Keep it that way when the server arrives.
- Never put a real person's name in code, test data or examples. Use placeholders like `viewer1`.

## Before handing over

- `npm run typecheck` and `npm run build` must both pass.
- Open the page and check the browser console: no errors, no Solid warnings.
- Needs Node.js 22.12 or newer.
