# NOTES.md: read this first (people and AI models)

Short rules for working on this project. Keep it up to date.

## The stack

| Part | What | Where |
| --- | --- | --- |
| UI | **SolidJS 2** + TypeScript, built with Vite | `src/ui-new/` |
| Map | Our own **C++ engine**, compiled to WebAssembly, drawn with WebGPU (WebGL2 fallback) | `engine/`, `public/engine.wasm` |
| Bridge | TypeScript that feeds the engine: GPU calls, tile downloads, textures, input | `src/infrastructure/engine/` |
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

## Folders

```
src/
  main.tsx              entry point
  config-new/           constants (sizes, zoom levels, prices, limits)
  domain/geo/           lat/lng types
  use-cases/posts/      post types, signing, drafts, the posts store
  infrastructure/       engine bridge, identity (keys, profile), images (resize, JPEG XL),
                        location, payments (test mode), storage, background work
  ui-new/               App, map screen, post composer, checkout
engine/                 C++ map engine source + build script
public/engine.wasm      compiled engine (committed)
archive/                old versions, not used
```

## Plan (phases)

1. Clean up: archive old files, remove unused packages. **Done**
2. Upgrade to Solid 2. **Done**
3. Add the C server (freak-kit): posts by map area, server checks, images, Google sign-in
4. Profiles: tap a high-density zone, and the profiles UI opens over the map
5. Payments: Stripe (test mode first)
6. Ship: release file, Caddy, droplet, Cloudflare
