// The map screen: starts the C++ engine, keeps it in sync with posts, the draft and
// profile zones, and puts the post panel, admin panel and profiles view on top.

import { Component, onSettled, createEffect, createSignal, snapshot, Show } from 'solid-js';
import { MapEngine, type EngineStats } from './engine/engine';
import { reportStats } from './engine/stats-reporter';
import {
  myLocation, locStatus, startLocation, stopLocation, locStatusText, setMyAt, locHint, noteAccuracy,
} from './my-location';
import { PostFlow } from '../posts/flow/PostFlow';
import { MeMenu } from './MeMenu';
import { AdminMenu } from './AdminMenu';
import { CheckoutModal } from '../payments/CheckoutModal';
import { PaidLoginButton, PaidLoginPopup } from '../paid-user/PaidLogin';
import { posts, draft, drawMode, picking, postActions } from '../posts/posts-store';
import { PickLocation } from './PickLocation';
import { ProfilesOverlay } from '../profiles/view/ProfilesOverlay';
import {
  zones, isAdmin, adminRequested, adminDraw, pendingZone, myKey, zoneActions,
} from '../profiles/zones/zones-store';
import { members } from '../profiles/members/members-store';
import { peopleInZone } from '../profiles/people';
import type { EngineArea } from './engine/engine';
import { MAP_CONFIG } from '../app/config';
import './map.css';

// 3 ways to post:
//   1. Free  - red pixel + comment
//   2. Paid  - custom uploaded icon (fixed 225px) + comment
//   3. Paid  - custom zone upload (image fills a drawn area) + comment
// The map itself is the C++ engine in engine/src (compiled to public/engine.wasm).
const centerOf = (c: { lat: number; lng: number }[]) => {
  const lats = c.map((p) => p.lat), lngs = c.map((p) => p.lng);
  return { lat: (Math.max(...lats) + Math.min(...lats)) / 2, lng: (Math.max(...lngs) + Math.min(...lngs)) / 2 };
};

export const MapScreen: Component = () => {
  let canvas!: HTMLCanvasElement;
  // admin tapped a post on the map: show a Delete bar for it
  const [adminPick, setAdminPick] = createSignal<string | null>(null);
  const pickedPost = () => posts.find((p) => p.id === adminPick()) ?? null;
  const [stats, setStats] = createSignal<EngineStats | null>(null);
  // live map zoom for the admin / dev zoom readout
  const [zoomNow, setZoomNow] = createSignal(0);
  let zoomTimer = 0;
  // the C++ engine, once it has started (null until then)
  const [eng, setEng] = createSignal<MapEngine | null>(null);
  const [dragChip, setDragChip] = createSignal<{ x: number; y: number; text: string } | null>(null);
  const [showStats, setShowStats] = createSignal(!window.matchMedia('(max-width: 640px)').matches);
  let recenter: () => void = () => startLocation();

  // start the engine once the canvas is on the page; stop it when the screen goes away
  onSettled(() => {
    let alive = true;
    let statsTimer = 0;
    const e: MapEngine = new MapEngine(canvas, {
      // while choosing a location, tapping the map moves the pin there
      onClick: (at) => { setAdminPick(null); if (picking()) e.flyTo(at); },
      onPostTap: (id) => { if (isAdmin() || adminRequested) setAdminPick(id); },
      onMyLocationMoved: () => { setMyAt(e.getMyLocation()); setDragChip(null); },
      // live address above the blue dot while you drag it
      onMyLocationDrag: (at, screen) => {
        const a = e.addressNow(at);
        setDragChip({ x: screen.x, y: screen.y, text: a === null ? 'Finding cross streets…' : a || 'No street names here' });
      },
      onHoverZone: (id) => postActions.setHoveredZone(id),
      // tapping a profile zone opens the profiles view (not while placing, picking or drawing)
      onAreaTap: (id, screen) => {
        if (id === 'pending' || picking() || drawMode() || adminDraw()) return false;
        zoneActions.open(id, screen);
        return true;
      },
    });
    (window as any).__engine = e; // handy for debugging in the browser console

    e.start(MAP_CONFIG.initialCenter, MAP_CONFIG.initialZoom).then(() => {
      if (!alive) return;
      setEng(e);
      recenter = () => {
        const at = e.getMyLocation();
        if (at) e.flyTo(at, Math.max(e.zoom, 15));
        else startLocation();
      };
      if (import.meta.env.DEV || isAdmin() || adminRequested) {
        zoomTimer = window.setInterval(() => {
          const z = Math.round(e.zoom * 100) / 100;
          if (z !== zoomNow()) setZoomNow(z);
        }, 120);
      }
      // sync the map squares on screen with the server (only when the view moved)
      let lastView = '';
      const syncView = () => {
        const a = e.screenToLngLat(0, 0), b = e.screenToLngLat(canvas.clientWidth, canvas.clientHeight);
        const key = `${a.lat.toFixed(3)},${a.lng.toFixed(3)},${b.lat.toFixed(3)},${b.lng.toFixed(3)}`;
        if (key !== lastView) { lastView = key; postActions.setView(a, b); }
      };
      syncView();
      statsTimer = window.setInterval(() => {
        syncView();
        const st = e.stats();
        setStats({ ...st });
        reportStats(st); // dev only: prints to the npm run dev terminal
      }, 500);
    });

    return () => {
      alive = false;
      clearInterval(statsTimer);
      clearInterval(zoomTimer);
      e.destroy();
    };
  });

  // keep the C++ engine in sync with saved posts + the draft
  createEffect(
    () => {
      const e = eng();
      if (!e) return null;
      posts.forEach((p) => p.id);
      draft.kind;
      draft.at;
      draft.coordinates;
      draft.imageUrl;
      draft.comment;
      // plain copies: the engine reads them later, outside Solid
      return { e, list: snapshot(posts), d: snapshot(draft) };
    },
    (v) => { if (v) v.e.setPosts(v.list, v.d); },
  );

  createEffect(
    () => [eng(), drawMode()] as const,
    ([e, mode]) => {
      if (!e) return;
      if (mode) e.startDrawing(mode, (coords) => postActions.setZone(coords), () => postActions.stopDraw());
      else if (e.drawing) e.stopDrawing(false);
    },
  );

  // admin drawing a profile zone (after the post-drawing effect, so it wins when both change)
  createEffect(
    () => [eng(), adminDraw(), !!drawMode()] as const,
    ([e, mode, postDrawing]) => {
      if (!e) return;
      if (mode) e.startDrawing(mode, (coords) => zoneActions.setPending(coords), () => zoneActions.stopDraw());
      else if (e.drawing && !postDrawing) e.stopDrawing(false);
    },
  );

  // starting a post tool stops the admin's zone drawing
  createEffect(
    () => !!adminDraw() && (!!drawMode() || picking()),
    (clash) => { if (clash) zoneActions.stopDraw(); },
  );

  // profile zones -> purple areas in the C++ engine, with how many people are in each
  createEffect(
    () => {
      const e = eng();
      if (!e) return null;
      const list: EngineArea[] = zones.map((z) => {
        const n = peopleInZone(z, posts, members, myKey()).length;
        return { id: z.id, label: z.name, detail: n ? `${n} ${n === 1 ? 'person' : 'people'}` : '', coordinates: snapshot(z.coordinates) };
      });
      const p = pendingZone();
      if (p) list.push({ id: 'pending', label: 'New zone', detail: 'not saved', coordinates: [...p] });
      return { e, list };
    },
    (v) => { if (v) v.e.setAreas(v.list); },
  );

  // Location row in the panel: cross streets where the draft was placed
  let addrReq = 0;
  createEffect(
    () => {
      const e = eng();
      if (!e) return null;
      const at = draft.kind === 'zone' && draft.coordinates ? centerOf(draft.coordinates) : draft.kind !== 'zone' ? draft.at : null;
      return { e, at: at ? { lat: at.lat, lng: at.lng } : null };
    },
    (v) => {
      if (!v) return;
      const req = ++addrReq;
      if (!v.at) return postActions.setDraftAddress(null);
      postActions.setDraftAddress('loading');
      v.e.addressAt(v.at).then((text) => { if (req === addrReq) postActions.setDraftAddress(text); });
    },
  );

  // my location -> blue dot in the C++ engine; fly there on the first fix
  let flewToMe = false;
  createEffect(
    () => [eng(), myLocation()] as const,
    ([e, loc]) => {
      if (!e) return;
      e.setMyLocation(loc?.at ?? null, loc?.accuracy ?? 0);
      setMyAt(e.getMyLocation()); // GPS + any adjustment the user made by dragging
      if (loc) noteAccuracy(loc.accuracy);
      if (loc && !flewToMe) {
        flewToMe = true;
        // rough desktop locations: don't zoom in so far that you can't see the area
        e.flyTo(e.getMyLocation() ?? loc.at, loc.accuracy > 1000 ? 14 : Math.max(e.zoom, 16));
      }
      if (!loc) flewToMe = false;
    },
  );

  return (
    <div>
      <canvas ref={canvas} style={{ position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' }} />

      <Show when={picking() && eng()}>
        <PickLocation engine={eng()!} />
      </Show>

      <Show when={dragChip()}>
        {(c) => (
          <div class="drag-address" style={{ left: `${c().x}px`, top: `${c().y}px` }}>{c().text}</div>
        )}
      </Show>

      {/* admin tapped a post: delete it */}
      <Show when={pickedPost()}>
        {(p) => (
          <div class="admin-pick ui-card" role="status">
            <span class="admin-pick-tag">Admin</span>
            <span class="admin-pick-text">{p().comment || '(no comment)'}</span>
            <button class="ui-btn destructive sm" onClick={() => { postActions.deletePost(p().id); setAdminPick(null); }}>Delete</button>
            <button class="ui-btn ghost icon sm" onClick={() => setAdminPick(null)} aria-label="Close">✕</button>
          </div>
        )}
      </Show>

      {/* top-left: Admin (admins / ?admin only) */}
      <Show when={isAdmin() || adminRequested}>
        <div class={['map-top', { 'is-busy': picking() || !!drawMode() }]}>
          <AdminMenu engine={eng()} zoom={zoomNow()} />
        </div>
      </Show>

      {/* bottom, all together: Me · Paid login · + Post · my location.
          While making a post, the post panel takes the row over. */}
      <div class="map-bottom">
        <div class="dock">
          <MeMenu />
          <PaidLoginButton theme="dark" />
          <div class="dock-post">
            <PostFlow engine={eng()} />
          </div>
          <div class="locate-wrap">
            <Show when={locStatusText(locStatus()) || locHint()}>
              <div class="locate-toast">{locStatusText(locStatus()) || locHint()}</div>
            </Show>
            <button
            class={['locate-btn', { on: locStatus() === 'on' }]}
            title={locStatus() === 'on' ? 'Center on me (long-press to turn off)' : 'Show my location'}
            onClick={() => recenter()}
            onContextMenu={(ev) => { ev.preventDefault(); stopLocation(); }}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path fill="currentColor" d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 3A8.99 8.99 0 0 0 13 3.06V1h-2v2.06A8.99 8.99 0 0 0 3.06 11H1v2h2.06A8.99 8.99 0 0 0 11 20.94V23h2v-2.06A8.99 8.99 0 0 0 20.94 13H23v-2h-2.06zM12 19a7 7 0 1 1 0-14 7 7 0 0 1 0 14z" />
            </svg>
          </button>
          </div>
        </div>
      </div>

      <Show when={import.meta.env.DEV && stats()}>
        {(st) => (
          <div class="engine-stats" onClick={() => setShowStats(!showStats())} title="Click to hide/show">
            <Show when={showStats()} fallback={<span>stats</span>}>
              <div><b>{st().backend}</b> · C++ engine</div>
              <Show
                when={st().moving}
                fallback={<div>idle · redraws only when something moves</div>}
              >
                <div>{st().fps.toFixed(0)} fps while moving</div>
              </Show>
              <div>
                frame: {st().frameMs.toFixed(2)} ms = {st().budgetPct.toFixed(1)}% of the 16.7 ms budget
              </div>
              <div>tiles: {st().tiles} · build {st().tileBuildMs.toFixed(1)} ms · {st().workers} workers</div>
              <div>zoom: <b>{zoomNow().toFixed(2)}</b></div>
            </Show>
          </div>
        )}
      </Show>

      <div class="map-attribution">
        <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> ·{' '}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> ·{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>
      </div>

      <CheckoutModal />
      <PaidLoginPopup />
      <ProfilesOverlay />
    </div>
  );
};
