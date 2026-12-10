// Bridge between the browser and the C++ map engine (engine/src/engine.cpp -> public/engine.wasm).
//
// The browser only lets JavaScript touch the GPU, the network and image decoding, so this file:
//   * picks a GPU backend (WebGPU, or WebGL2 as fallback) that executes C++'s draw commands
//   * runs background worker threads that download tiles and build them with the C++ code
//   * turns images and comment text into pixel buffers for C++ to send to the GPU
//   * forwards mouse / touch / wheel input to C++ (camera logic lives in C++)

import type { Author, PostKind } from '../../posts/post-types';
import type { Draft } from '../../posts/posts-store';
import type { LatLng } from '../geo-types';
import { ICON, MARKER, PIXEL, ZONE, ZOOM } from '../../app/config';
import type { GfxBackend } from './gpu/backend';
import { WebGPUBackend } from './gpu/webgpu';
import { WebGL2Backend } from './gpu/webgl2';
import { decodeToBitmap } from '../../shared/images/jxl';
import { avatarColor, avatar as myAvatar, username as myName } from '../../identity/profile';
import { getMyKeys } from '../../identity/keys';
import { untrack } from 'solid-js';

const FONT_FAMILY = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const TEXT_PX = 14;

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const MAX_TILES_PER_WORKER = 3;

type Exports = {
  memory: WebAssembly.Memory;
  _initialize: () => void;
  engine_alloc: (n: number) => number;
  engine_free: (p: number) => void;
  engine_init: () => void;
  engine_config: (...a: number[]) => void;
  engine_set_view: (lng: number, lat: number, zoom: number) => void;
  engine_get_zoom: () => number;
  engine_screen_to_lnglat: (x: number, y: number, out: number) => void;
  engine_lnglat_to_screen: (lng: number, lat: number, out: number) => void;
  engine_tile_upload: (z: number, x: number, y: number, ptr: number, len: number) => void;
  worker_build_tile: (ptr: number, len: number) => number;
  engine_stat_tiles: () => number;
  engine_cross_streets: (index: number, buf: number, cap: number) => number;
  engine_set_hover_info: (index: number, tex: number, w: number, h: number) => void;
  engine_set_place_label: (id: number, tex: number, w: number, h: number) => void;
  engine_tile_failed: (z: number, x: number, y: number) => number;
  engine_tex_create: (ptr: number, w: number, h: number) => number;
  engine_tex_delete: (t: number) => void;
  engine_posts_clear: () => void;
  engine_add_pixel: (lng: number, lat: number, label: number, lw: number, lh: number, alpha: number) => number;
  engine_add_icon: (lng: number, lat: number, tex: number, tw: number, th: number, label: number, lw: number, lh: number, alpha: number) => number;
  engine_add_zone: (ptr: number, n: number, tex: number, thumb: number, thw: number, thh: number, label: number, lw: number, lh: number, alpha: number, draft: number) => number;
  engine_set_preview: (ptr: number, n: number, closed: number) => void;
  engine_areas_clear: () => void;
  engine_add_area: (ptr: number, n: number, label: number, lw: number, lh: number) => number;
  engine_hit_area: (x: number, y: number) => number;
  engine_set_area_hover: (index: number) => void;
  engine_set_pan: (on: number) => void;
  engine_pointer_down: (id: number, x: number, y: number) => void;
  engine_pointer_move: (id: number, x: number, y: number) => void;
  engine_pointer_up: (id: number, x: number, y: number) => number;
  engine_pointer_leave: () => void;
  engine_tap: (x: number, y: number) => number;
  engine_cross_streets_at: (lng: number, lat: number, buf: number, cap: number) => number;
  engine_set_my_location: (lng: number, lat: number, accuracyM: number) => void;
  engine_fly_to: (lng: number, lat: number, zoom: number) => void;
  engine_get_my_location: (out: number) => number;
  engine_reset_my_location_adjust: () => void;
  engine_hit_my_location: (x: number, y: number) => number;
  engine_is_dragging_location: () => number;
  engine_wheel: (x: number, y: number, dy: number) => void;
  engine_dblclick: (x: number, y: number) => void;
  engine_frame: (w: number, h: number, dpr: number) => number;
  engine_invalidate: () => void;
};

interface Tex { tex: number; w: number; h: number }

export interface EngineStats {
  backend: string;
  gpu: string;
  screen: string;       // canvas size in device pixels @ pixel ratio
  maxFrameMs: number;   // slowest frame in the last half second
  workers: number;
  moving: boolean;      // false = nothing changed, so nothing was redrawn (saves battery)
  fps: number;          // frames drawn per second while moving
  frameMs: number;      // average time to build + submit one frame (C++ + backend)
  budgetPct: number;    // share of a 60 fps frame (16.7 ms) that frameMs uses
  tileBuildMs: number;  // average time to decode + triangulate a tile (in workers)
  tiles: number;        // tiles ready on the GPU
}

export interface EngineEvents {
  onClick?: (at: LatLng) => void;
  /** a post was tapped (its card opens); admins get a Delete button for it */
  onPostTap?: (postId: string) => void;
  /** the user finished dragging their blue dot */
  onMyLocationMoved?: () => void;
  /** while dragging the blue dot: where it is (css px on screen) */
  onMyLocationDrag?: (at: LatLng, screen: { x: number; y: number }) => void;
  onHoverZone?: (postId: string | null) => void;
  /** a profile zone was tapped (css px on screen). Return true if it was handled. */
  onAreaTap?: (zoneId: string, screen: { x: number; y: number }) => boolean;
}

/** a profile zone as the engine draws it */
export interface EngineArea {
  id: string;
  coordinates: LatLng[];
  label: string;  // e.g. "Coliseum"
  detail: string; // e.g. "3 people"
}

export class MapEngine {
  private ex!: Exports;
  backend!: GfxBackend;
  private module!: WebAssembly.Module;
  private tileUrl = '';
  private tileQueue: [number, number, number][] = [];
  private workers: { w: Worker; busy: number; ready: boolean }[] = [];
  private mainThreadBusy = 0;
  // stats
  private drawn = 0;
  private drawMsSum = 0;
  private buildMsSum = 0;
  private builds = 0;
  private statWindowStart = performance.now();
  private lastStats: EngineStats = { backend: '', gpu: '', screen: '', maxFrameMs: 0, workers: 0, moving: false, fps: 0, frameMs: 0, budgetPct: 0, tileBuildMs: 0, tiles: 0 };
  private drawMsMax = 0;
  private hoverIndex = -1;
  private textBuf = 0;
  private texCache = new Map<string, Promise<Tex>>();
  // paid icons show their cross streets all the time; if street data wasn't loaded yet,
  // re-send the posts when more street data arrives
  private lastSync: { posts: readonly EnginePost[]; draft: Draft } | null = null;
  private addressPending = false;
  private addressTimer = 0;
  private myKey = '';
  private postIds: string[] = [];
  private postInfo: PostInfo[] = [];
  private placing = false;
  private raf = 0;
  private dpr = 1;
  private scratch = 0;
  private updateVersion = 0;
  private areaIds: string[] = [];
  // drawing tool state
  private drawKind: 'rect' | 'poly' | null = null;
  private drawPts: LatLng[] = [];
  private rectStart: LatLng | null = null;
  private onDrawDone: ((c: LatLng[]) => void) | null = null;
  private onDrawCancel: (() => void) | null = null;

  constructor(private canvas: HTMLCanvasElement, private events: EngineEvents = {}) {}

  // ------------------------------------------------------------ setup
  async start(center: [number, number], zoom: number) {
    // WebGPU first; WebGL2 if the browser doesn't have it (or ?renderer=webgl in the URL)
    const choice = new URLSearchParams(location.search).get('renderer'); // 'webgl' | 'webgpu-offscreen' (debug)
    const backend =
      (choice !== 'webgl' && (await WebGPUBackend.create(this.canvas, choice === 'webgpu-offscreen'))) ||
      WebGL2Backend.create(this.canvas);
    if (!backend) throw new Error('This browser supports neither WebGPU nor WebGL2');
    this.backend = backend;
    console.log(`[engine] renderer: ${backend.name}`);
    if (import.meta.env.DEV) (window as any).__mapEngine = this; // dev only: lets tests read frames back

    this.module = await WebAssembly.compileStreaming(fetch(`${import.meta.env.BASE_URL}engine.wasm`));
    const instance = await WebAssembly.instantiate(this.module, {
      gfx: backend.imports(() => this.ex.memory.buffer),
      env: this.envImports(),
      wasi_snapshot_preview1: this.wasiImports(),
    });
    this.ex = instance.exports as unknown as Exports;
    this.ex._initialize();
    this.ex.engine_init();
    this.ex.engine_config(
      ICON.SIZE, ICON.REF_ZOOM, ICON.MIN_SIZE, ICON.SCALE_WITH_ZOOM ? 1 : 0,
      PIXEL.SIZE, hexNum(PIXEL.COLOR), MARKER.SIZE, ZOOM.AD_INFO_THRESHOLD,
      hexNum(ZONE.FILL_COLOR), ZONE.FILL_OPACITY, hexNum(ZONE.BORDER_COLOR), ZONE.BORDER_WIDTH
    );
    this.ex.engine_set_view(center[1], center[0], zoom);
    this.scratch = this.ex.engine_alloc(16);
    this.textBuf = this.ex.engine_alloc(512);

    // labels are drawn with Inter: make sure the font is ready before the first label
    await Promise.all([document.fonts.load(`500 ${TEXT_PX}px Inter`), document.fonts.load(`600 ${TEXT_PX}px Inter`)]).catch(() => {});

    this.bindInput();
    this.startWorkers();
    this.loop();

    try {
      const tj = await (await fetch(TILEJSON_URL)).json();
      this.tileUrl = tj.tiles[0];
      this.pumpTiles();
    } catch (e) {
      console.error('Could not load map tiles', e);
    }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.workers.forEach((w) => w.w.terminate());
  }

  stats(): EngineStats {
    const now = performance.now();
    const secs = (now - this.statWindowStart) / 1000;
    if (secs >= 0.5) {
      const moving = this.drawn >= 12; // steady redraws (not just a short fade) = something is moving
      const frameMs = this.drawn ? this.drawMsSum / this.drawn : this.lastStats.frameMs;
      this.lastStats = {
        backend: this.backend?.name ?? '',
        gpu: this.backend?.gpu ?? '',
        screen: `${this.canvas.width}x${this.canvas.height}@${this.dpr}`,
        maxFrameMs: this.drawMsMax,
        workers: this.workers.length,
        moving,
        fps: moving ? this.drawn / secs : this.lastStats.fps,
        frameMs,
        budgetPct: (frameMs / (1000 / 60)) * 100,
        tileBuildMs: this.builds ? this.buildMsSum / this.builds : this.lastStats.tileBuildMs,
        tiles: this.ex ? this.ex.engine_stat_tiles() : 0,
      };
      this.drawn = 0;
      this.drawMsSum = 0;
      this.drawMsMax = 0;
      this.statWindowStart = now;
    }
    return this.lastStats;
  }

  private loop = () => {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (dpr !== this.dpr) {
      this.dpr = dpr;
      this.texCache.clear(); // labels are drawn at device resolution
    }
    const t0 = performance.now();
    const r = this.ex.engine_frame(w, h, dpr);
    if (r & 1) {
      const ms = performance.now() - t0;
      this.drawn++;
      this.drawMsSum += ms;
      if (ms > this.drawMsMax) this.drawMsMax = ms;
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  // ------------------------------------------------------------ public API
  get zoom() {
    return this.ex.engine_get_zoom();
  }

  screenToLngLat(cssX: number, cssY: number): LatLng {
    this.ex.engine_screen_to_lnglat(cssX * this.dpr, cssY * this.dpr, this.scratch);
    const f = new Float64Array(this.ex.memory.buffer, this.scratch, 2);
    return { lng: f[0], lat: f[1] };
  }

  /** Re-send all posts + the draft to C++ */
  async setPosts(posts: readonly EnginePost[], draft: Draft) {
    const version = ++this.updateVersion;
    this.lastSync = { posts, draft };
    this.addressPending = false;
    if (!this.myKey) this.myKey = (await getMyKeys().catch(() => null))?.publicKey ?? '';
    const list: (EnginePost & { draft?: boolean })[] = posts.map((p) => ({ ...p }));
    const d = draftToPost(draft);
    // (the draft shows your current name and photo; read without subscribing: the map screen
    // re-sends posts when they change)
    if (d) list.push({ ...d, draft: true, author: untrack(() => ({ key: this.myKey || 'me', name: myName(), avatar: myAvatar() })) });

    // prepare every texture first (async), then hand everything to C++ in one go
    const prepared = await Promise.all(
      list.map(async (p) => {
        let label: Tex | null;
        if (p.kind === 'icon' && p.at && p.author) {
          // paid icon: photo + cross streets always showing, then the comment
          const address = this.addressNow(p.at);
          if (address === null) this.addressPending = true;
          label = await this.iconLabelTex(p.comment.trim(), p.author, address, !!p.draft);
        } else {
          label = p.comment.trim() ? await this.labelTex(p.comment.trim(), !!p.draft) : null;
        }
        const image = p.imageUrl ? await this.imageTex(p.imageUrl) : null;
        const thumb = p.kind === 'zone' && p.imageUrl ? await this.thumbTex(p.imageUrl) : null;
        return { p, label, image, thumb };
      })
    );
    if (version !== this.updateVersion) return;

    const ex = this.ex;
    ex.engine_posts_clear();
    this.postIds = [];
    this.postInfo = [];
    for (const { p, label, image, thumb } of prepared) {
      const a = p.draft ? 0.75 : 1;
      const L = label ?? { tex: 0, w: 0, h: 0 };
      let index = -1;
      if ((p.kind === 'pixel' || (p.kind === 'icon' && !image)) && p.at) {
        index = ex.engine_add_pixel(p.at.lng, p.at.lat, L.tex, L.w, L.h, a);
      } else if (p.kind === 'icon' && image && p.at) {
        index = ex.engine_add_icon(p.at.lng, p.at.lat, image.tex, image.w, image.h, L.tex, L.w, L.h, a);
      } else if (p.kind === 'zone' && p.coordinates) {
        const n = p.coordinates.length;
        const ptr = ex.engine_alloc(n * 16);
        const f = new Float64Array(ex.memory.buffer, ptr, n * 2);
        p.coordinates.forEach((c, i) => { f[i * 2] = c.lng; f[i * 2 + 1] = c.lat; });
        const T = thumb ?? { tex: 0, w: 0, h: 0 };
        index = ex.engine_add_zone(ptr, n, image?.tex ?? 0, T.tex, T.w, T.h, L.tex, L.w, L.h, a, p.draft ? 1 : 0);
        ex.engine_free(ptr);
      }
      if (index >= 0) {
        this.postIds[index] = p.id;
        this.postInfo[index] = {
          comment: p.comment.trim(),
          imageUrl: p.imageUrl || null,
          author: p.author ?? null,
          createdAt: p.createdAt ?? 0,
          expiresAt: p.expiresAt ?? 0,
        };
      }
    }
  }

  /** Re-send all profile zones to C++ (purple areas with a name pill) */
  setAreas(list: readonly EngineArea[]) {
    // fresh label textures every time: C++ owns them and deletes them on the next update
    const labels = list.map((a) => this.areaLabel(a.label, a.detail));
    const ex = this.ex;
    ex.engine_areas_clear();
    this.areaIds = [];
    list.forEach((a, i) => {
      const n = a.coordinates.length;
      const ptr = ex.engine_alloc(n * 16);
      const f = new Float64Array(ex.memory.buffer, ptr, n * 2);
      a.coordinates.forEach((c, k) => { f[k * 2] = c.lng; f[k * 2 + 1] = c.lat; });
      const L = labels[i];
      const index = ex.engine_add_area(ptr, n, L.tex, L.w, L.h);
      ex.engine_free(ptr);
      if (index >= 0) this.areaIds[index] = a.id;
      else ex.engine_tex_delete(L.tex);
    });
  }

  /** Blue "you are here" dot (null hides it) */
  setMyLocation(at: LatLng | null, accuracyM = 0) {
    if (at) this.ex.engine_set_my_location(at.lng, at.lat, accuracyM);
    else this.ex.engine_set_my_location(0, 0, -1);
  }

  /** The location as shown: GPS reading + the user's drag adjustment */
  getMyLocation(): LatLng | null {
    if (!this.ex.engine_get_my_location(this.scratch)) return null;
    const f = new Float64Array(this.ex.memory.buffer, this.scratch, 2);
    return { lng: f[0], lat: f[1] };
  }

  resetMyLocationAdjust() {
    this.ex.engine_reset_my_location_adjust();
  }

  /** Smoothly move the map to a point (zoom optional = keep current zoom) */
  flyTo(at: LatLng, zoom?: number) {
    this.ex.engine_fly_to(at.lng, at.lat, zoom ?? this.zoom);
  }

  /** Map center in lng/lat */
  center(): LatLng {
    return this.screenToLngLat(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2);
  }

  /** Cross streets right now: text, '' if none, or null if the street data is still loading */
  addressNow(at: LatLng): string | null {
    const n = this.ex.engine_cross_streets_at(at.lng, at.lat, this.textBuf, 512);
    if (n < 0) return null;
    return n ? new TextDecoder().decode(new Uint8Array(this.ex.memory.buffer, this.textBuf, n)) : '';
  }

  /** Nearest cross streets for a point; waits (up to ~6 s) for the street data to load. */
  async addressAt(at: LatLng): Promise<string> {
    for (let i = 0; i < 30; i++) {
      const n = this.ex.engine_cross_streets_at(at.lng, at.lat, this.textBuf, 512);
      if (n >= 0) return n ? new TextDecoder().decode(new Uint8Array(this.ex.memory.buffer, this.textBuf, n)) : '';
      await new Promise((r) => setTimeout(r, 200));
    }
    return '';
  }

  // ------------------------------------------------------------ zone drawing tool
  startDrawing(kind: 'rect' | 'poly', done: (c: LatLng[]) => void, cancel: () => void) {
    this.stopDrawing(false);
    this.drawKind = kind;
    this.drawPts = [];
    this.rectStart = null;
    this.onDrawDone = done;
    this.onDrawCancel = cancel;
    this.canvas.style.cursor = 'crosshair';
    if (kind === 'rect') this.ex.engine_set_pan(0);
  }

  stopDrawing(cancelled = true) {
    if (!this.drawKind) return;
    this.drawKind = null;
    this.drawPts = [];
    this.rectStart = null;
    this.ex.engine_set_pan(1);
    this.setPreview([], false);
    this.canvas.style.cursor = '';
    const cb = this.onDrawCancel;
    this.onDrawDone = this.onDrawCancel = null;
    if (cancelled) cb?.();
  }

  get drawing() {
    return this.drawKind !== null;
  }

  setPlacingCursor(on: boolean) {
    this.placing = on;
    if (!this.drawKind) this.canvas.style.cursor = on ? 'crosshair' : '';
  }

  private finishDrawing(coords: LatLng[]) {
    const done = this.onDrawDone;
    this.onDrawCancel = null;
    this.stopDrawing(false);
    done?.(coords);
  }

  private setPreview(pts: LatLng[], closed: boolean) {
    const ex = this.ex;
    const n = pts.length;
    const ptr = ex.engine_alloc(Math.max(1, n) * 16);
    const f = new Float64Array(ex.memory.buffer, ptr, n * 2);
    pts.forEach((p, i) => { f[i * 2] = p.lng; f[i * 2 + 1] = p.lat; });
    ex.engine_set_preview(ptr, n, closed ? 1 : 0);
    ex.engine_free(ptr);
  }

  // ------------------------------------------------------------ input
  private bindInput() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    const pos = (e: MouseEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const p = pos(e);
      this.ex.engine_pointer_down(e.pointerId, p.x * this.dpr, p.y * this.dpr);
      if (this.drawKind === 'rect') this.rectStart = this.screenToLngLat(p.x, p.y);
    });
    c.addEventListener('pointermove', (e) => {
      const p = pos(e);
      this.ex.engine_pointer_move(e.pointerId, p.x * this.dpr, p.y * this.dpr);
      if (this.ex.engine_is_dragging_location()) {
        const at = this.getMyLocation();
        if (at) this.events.onMyLocationDrag?.(at, this.lngLatToScreen(at));
      }
      // "grab" cursor over your blue dot (it can be dragged to fix your location),
      // "pointer" + highlight over a profile zone
      if (e.pointerType === 'mouse' && !this.drawKind && !this.placing) {
        const onDot = this.ex.engine_hit_my_location(p.x * this.dpr, p.y * this.dpr) === 1;
        const area = onDot ? -1 : this.ex.engine_hit_area(p.x * this.dpr, p.y * this.dpr);
        this.ex.engine_set_area_hover(area);
        c.style.cursor = onDot ? 'grab' : area >= 0 ? 'pointer' : '';
      }
      if (this.drawKind === 'rect' && this.rectStart) {
        this.setPreview(rect(this.rectStart, this.screenToLngLat(p.x, p.y)), true);
      } else if (this.drawKind === 'poly' && this.drawPts.length) {
        this.setPreview([...this.drawPts, this.screenToLngLat(p.x, p.y)], this.drawPts.length >= 2);
      }
    });
    const up = (e: PointerEvent) => {
      const p = pos(e);
      const click = this.ex.engine_pointer_up(e.pointerId, p.x * this.dpr, p.y * this.dpr) === 1;
      if (this.drawKind === 'rect' && this.rectStart) {
        const a = this.rectStart;
        const b = this.screenToLngLat(p.x, p.y);
        this.rectStart = null;
        const sa = this.lngLatToScreen(a);
        if (Math.abs(sa.x - p.x) > 8 && Math.abs(sa.y - p.y) > 8) this.finishDrawing(rect(a, b));
        else this.setPreview([], false);
        return;
      }
      if (!click) return;
      const at = this.screenToLngLat(p.x, p.y);
      if (this.drawKind === 'poly') {
        if (this.drawPts.length >= 3) {
          const first = this.lngLatToScreen(this.drawPts[0]);
          if (Math.hypot(first.x - p.x, first.y - p.y) < 12) {
            this.finishDrawing([...this.drawPts]);
            return;
          }
        }
        this.drawPts.push(at);
        this.setPreview(this.drawPts, false);
        return;
      }
      // tapping a post opens its card (phones have no hover); not while placing something.
      // Posts sit on top, so a post inside a profile zone opens the post, not the zone.
      if (!this.placing) {
        const hit = this.ex.engine_tap(p.x * this.dpr, p.y * this.dpr);
        if (hit >= 0) {
          const id = this.postIds[hit];
          if (id) this.events.onPostTap?.(id);
          return;
        }
        const area = this.ex.engine_hit_area(p.x * this.dpr, p.y * this.dpr);
        const id = area >= 0 ? this.areaIds[area] : undefined;
        if (id && this.events.onAreaTap?.(id, p)) return;
      }
      this.events.onClick?.(at);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    // touch screens fire pointerleave after every tap, which would close the card right away
    c.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.ex.engine_pointer_leave();
      this.ex.engine_set_area_hover(-1);
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pos(e);
      const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      this.ex.engine_wheel(p.x * this.dpr, p.y * this.dpr, dy);
    }, { passive: false });
    c.addEventListener('dblclick', (e) => {
      const p = pos(e);
      if (this.drawKind === 'poly') {
        // the double-click also added a duplicate point
        const pts = this.drawPts.slice(0, -1);
        if (pts.length >= 3) this.finishDrawing(pts);
        return;
      }
      if (!this.drawKind) this.ex.engine_dblclick(p.x * this.dpr, p.y * this.dpr);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.drawKind) this.stopDrawing(true);
    });
  }

  lngLatToScreen(p: LatLng) {
    this.ex.engine_lnglat_to_screen(p.lng, p.lat, this.scratch);
    const f = new Float64Array(this.ex.memory.buffer, this.scratch, 2);
    return { x: f[0] / this.dpr, y: f[1] / this.dpr };
  }

  // ------------------------------------------------------------ tiles (background workers)
  private startWorkers() {
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(new URL('./tile-worker.ts', import.meta.url), { type: 'module' });
        const slot = { w, busy: 0, ready: false };
        w.onmessage = (e) => this.onWorkerMessage(slot, e.data);
        w.postMessage({ type: 'init', module: this.module });
        this.workers.push(slot);
      } catch (e) {
        console.warn('Workers unavailable, building tiles on the main thread', e);
        break;
      }
    }
  }

  /** more street data arrived: if a paid icon was still waiting for its cross streets, redo the labels */
  private streetDataArrived() {
    if (!this.addressPending || !this.lastSync) return;
    clearTimeout(this.addressTimer);
    this.addressTimer = window.setTimeout(() => {
      if (this.addressPending && this.lastSync) this.setPosts(this.lastSync.posts, this.lastSync.draft);
    }, 400);
  }

  private onWorkerMessage(slot: { busy: number; ready: boolean }, msg: any) {
    if (msg.type === 'ready') { slot.ready = true; return this.pumpTiles(); }
    slot.busy--;
    if (msg.type === 'tile') {
      this.buildMsSum += msg.ms;
      this.builds++;
      const blob = msg.blob as Uint8Array;
      const ptr = this.ex.engine_alloc(blob.length);
      new Uint8Array(this.ex.memory.buffer, ptr, blob.length).set(blob);
      this.ex.engine_tile_upload(msg.z, msg.x, msg.y, ptr, blob.length);
      this.ex.engine_free(ptr);
      this.streetDataArrived();
    } else {
      this.tileFailed(msg.z, msg.x, msg.y);
    }
    this.pumpTiles();
  }

  /** a tile didn't load: redraw when it's due to be tried again (the redraw asks for it) */
  private tileFailed(z: number, x: number, y: number) {
    const wait = this.ex.engine_tile_failed(z, x, y);
    if (wait > 0) window.setTimeout(() => this.ex.engine_invalidate(), wait + 50);
  }

  private tileUrlFor(z: number, x: number, y: number) {
    return this.tileUrl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
  }

  private pumpTiles() {
    if (!this.tileUrl) return;
    if (!this.workers.length) {
      // no workers: build on the main thread
      while (this.mainThreadBusy < 6 && this.tileQueue.length) {
        const [z, x, y] = this.tileQueue.pop()!;
        this.mainThreadBusy++;
        this.fetchTileHere(z, x, y).finally(() => { this.mainThreadBusy--; this.pumpTiles(); });
      }
      return;
    }
    // only workers that have finished starting up (a tile sent earlier would fail)
    const ready = this.workers.filter((w) => w.ready);
    while (this.tileQueue.length && ready.length) {
      const slot = ready.reduce((a, b) => (b.busy < a.busy ? b : a));
      if (slot.busy >= MAX_TILES_PER_WORKER) break;
      const [z, x, y] = this.tileQueue.pop()!; // newest first = what you're looking at now
      slot.busy++;
      slot.w.postMessage({ type: 'tile', z, x, y, url: this.tileUrlFor(z, x, y) });
    }
  }

  private async fetchTileHere(z: number, x: number, y: number) {
    try {
      const res = await fetch(this.tileUrlFor(z, x, y));
      if (!res.ok) throw new Error(String(res.status));
      let buf = new Uint8Array(await res.arrayBuffer());
      if (buf[0] === 0x1f && buf[1] === 0x8b) {
        const ds = new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')));
        buf = new Uint8Array(await ds.arrayBuffer());
      }
      const t0 = performance.now();
      const ptr = this.ex.engine_alloc(buf.length);
      new Uint8Array(this.ex.memory.buffer, ptr, buf.length).set(buf);
      const out = this.ex.worker_build_tile(ptr, buf.length);
      this.ex.engine_free(ptr);
      const size = new Uint32Array(this.ex.memory.buffer, out, 1)[0];
      this.buildMsSum += performance.now() - t0;
      this.builds++;
      this.ex.engine_tile_upload(z, x, y, out, size);
      this.streetDataArrived();
    } catch {
      this.tileFailed(z, x, y);
    }
  }

  // ------------------------------------------------------------ post card on hover / tap
  // One card like a Google Maps place card: image, comment, and the nearest cross streets.
  private async showCrossStreets(index: number) {
    if (index !== this.hoverIndex) return;
    const info = this.postInfo[index];
    if (!info) return;
    const n = this.ex.engine_cross_streets(index, this.textBuf, 512);
    // -1 = street data still loading: show the card now, C++ calls on_hover again when it arrives
    const address = n > 0
      ? new TextDecoder().decode(new Uint8Array(this.ex.memory.buffer, this.textBuf, n))
      : n < 0 ? null : '';
    const t = await this.makePostCard(info, address);
    if (index !== this.hoverIndex) { this.ex.engine_tex_delete(t.tex); return; }
    // C++ owns the texture from here (deletes it when the card closes)
    this.ex.engine_set_hover_info(index, t.tex, t.w, t.h);
  }

  private async makePostCard(info: PostInfo, address: string | null): Promise<Tex> {
    const { comment, imageUrl, author } = info;
    const dpr = this.dpr;
    const W = 280 * dpr;                 // card width
    const pad = 12 * dpr;
    const img = imageUrl ? await loadImage(imageUrl).catch(() => null) : null;
    const face = author?.avatar ? await loadImage(author.avatar).catch(() => null) : null;
    const thumb = img ? 64 * dpr : 0;
    const textX = pad + (thumb ? thumb + 12 * dpr : 0);
    const textW = W - textX - pad;

    const titleFont = `600 ${15 * dpr}px ${FONT_FAMILY}`;
    const addrFont = `500 ${13 * dpr}px ${FONT_FAMILY}`;
    const nameFont = `600 ${12.5 * dpr}px ${FONT_FAMILY}`;
    const timeFont = `500 ${12 * dpr}px ${FONT_FAMILY}`;
    const meas = document.createElement('canvas').getContext('2d')!;
    meas.font = titleFont;
    const title = comment || 'Pinned spot';
    const lines = wrap(meas, title, textW).slice(0, 3);
    const titleLH = Math.round(20 * dpr);
    const addrLH = Math.round(18 * dpr);
    const nameLH = author ? Math.round(22 * dpr) : 0;
    const timeLH = info.createdAt ? Math.round(17 * dpr) : 0;
    const gap = 6 * dpr;
    const textH = nameLH + (nameLH ? 4 * dpr : 0) + lines.length * titleLH + gap + addrLH + (timeLH ? 2 * dpr + timeLH : 0);
    const bodyH = Math.max(thumb, textH) + pad * 2;
    const arrow = 8 * dpr;

    const { cv, ctx, m } = shadowCanvas(W, bodyH + arrow, dpr);
    // card with a small pointer at the bottom
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 6 * dpr;
    ctx.shadowOffsetY = 2 * dpr;
    ctx.fillStyle = CARD.bg;
    ctx.beginPath();
    ctx.roundRect(m, m, W, bodyH, 12 * dpr);
    ctx.moveTo(m + W / 2 - arrow, m + bodyH - 1);
    ctx.lineTo(m + W / 2, m + bodyH + arrow);
    ctx.lineTo(m + W / 2 + arrow, m + bodyH - 1);
    ctx.fill();
    ctx.restore();
    // thin border, like the rest of the app (dark map)
    ctx.save();
    ctx.strokeStyle = CARD.border;
    ctx.lineWidth = dpr;
    ctx.beginPath();
    ctx.roundRect(m + dpr / 2, m + dpr / 2, W - dpr, bodyH - dpr, 12 * dpr);
    ctx.stroke();
    ctx.restore();

    if (img && thumb) {
      const ty = m + (bodyH - thumb) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(m + pad, ty, thumb, thumb, 8 * dpr);
      ctx.clip();
      const sc = Math.max(thumb / img.width, thumb / img.height);
      ctx.fillStyle = CARD.thumb;
      ctx.fillRect(m + pad, ty, thumb, thumb);
      ctx.drawImage(img, m + pad + (thumb - img.width * sc) / 2, ty + (thumb - img.height * sc) / 2, img.width * sc, img.height * sc);
      ctx.restore();
    }

    let y = m + (bodyH - textH) / 2;
    ctx.textBaseline = 'middle';

    // who posted it: profile picture + username
    if (author) {
      const r = 10 * dpr, cx = m + textX + r, cy = y + nameLH / 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      if (face) {
        const sc = Math.max((r * 2) / face.width, (r * 2) / face.height);
        ctx.drawImage(face, cx - (face.width * sc) / 2, cy - (face.height * sc) / 2, face.width * sc, face.height * sc);
      } else {
        ctx.fillStyle = avatarColor(author.key);
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${11 * dpr}px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.fillText(author.name.charAt(0).toUpperCase(), cx, cy + 0.5 * dpr);
        ctx.textAlign = 'left';
      }
      ctx.restore();
      ctx.font = nameFont;
      ctx.fillStyle = CARD.soft;
      ctx.fillText(author.name, m + textX + r * 2 + 7 * dpr, cy, textW - r * 2 - 7 * dpr);
      y += nameLH + 4 * dpr;
    }

    ctx.fillStyle = CARD.text;
    ctx.font = titleFont;
    lines.forEach((l, i) => ctx.fillText(l, m + textX, y + titleLH * (i + 0.5), textW));
    y += lines.length * titleLH + gap;

    // address row: red pin + cross streets
    const px = m + textX + 5 * dpr, py = y + addrLH / 2 - 1 * dpr, r = 4.5 * dpr;
    ctx.fillStyle = address === '' ? '#9aa0a6' : '#ea4335';
    ctx.beginPath();
    ctx.arc(px, py - r * 0.35, r, Math.PI, 0);
    ctx.lineTo(px, py + r * 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(px, py - r * 0.35, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = addrFont;
    ctx.fillStyle = CARD.muted;
    const addrText = address === null ? 'Finding cross streets…' : address || 'No street names here';
    ctx.fillText(addrText, m + textX + 16 * dpr, y + addrLH / 2, textW - 16 * dpr);
    y += addrLH + 2 * dpr;

    // when: "Posted 3:42 PM · 2h ago · 22h left"
    if (timeLH) {
      ctx.font = timeFont;
      ctx.fillStyle = CARD.faint;
      ctx.fillText(timeLine(info.createdAt, info.expiresAt), m + textX, y + timeLH / 2, textW);
    }

    return this.uploadCanvas(cv);
  }

  // ------------------------------------------------------------ textures
  private uploadCanvas(cv: HTMLCanvasElement | OffscreenCanvas): Tex {
    const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
    const { width: w, height: h } = cv;
    const data = ctx.getImageData(0, 0, w, h).data;
    const ptr = this.ex.engine_alloc(data.length);
    new Uint8Array(this.ex.memory.buffer, ptr, data.length).set(data);
    const tex = this.ex.engine_tex_create(ptr, w, h);
    this.ex.engine_free(ptr);
    return { tex, w, h };
  }

  private cached(key: string, make: () => Promise<Tex>) {
    let t = this.texCache.get(key);
    if (!t) { t = make(); this.texCache.set(key, t); }
    return t;
  }

  private imageTex(url: string) {
    return this.cached(`img:${url.length}:${url.slice(-64)}`, async () => {
      const img = await loadImage(url);
      const cv = document.createElement('canvas');
      cv.width = img.width;
      cv.height = img.height;
      cv.getContext('2d')!.drawImage(img, 0, 0);
      return this.uploadCanvas(cv);
    });
  }

  // square thumbnail with a white border, like the original zone marker
  private thumbTex(url: string) {
    const dpr = this.dpr;
    return this.cached(`thumb:${dpr}:${url.length}:${url.slice(-64)}`, async () => {
      const img = await loadImage(url);
      const size = Math.round(MARKER.SIZE * dpr);
      const b = Math.round(3 * dpr);
      const total = size + b * 2;
      const cv = document.createElement('canvas');
      cv.width = cv.height = total;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.roundRect(0, 0, total, total, 8 * dpr);
      ctx.fill();
      const s = Math.max(size / img.width, size / img.height);
      const w = img.width * s, h = img.height * s;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(b, b, size, size, 6 * dpr);
      ctx.clip();
      ctx.drawImage(img, b + (size - w) / 2, b + (size - h) / 2, w, h);
      ctx.restore();
      return this.uploadCanvas(cv);
    });
  }

  // paid icon label: [photo] 📍 cross streets, then the comment, on a white card
  private iconLabelTex(text: string, author: Author, address: string | null, draft: boolean) {
    const dpr = this.dpr;
    const addr = address === null ? 'Finding cross streets…' : address || 'No street names here';
    const faceKey = author.avatar ? `${author.avatar.length}:${author.avatar.slice(-24)}` : author.key;
    return this.cached(`icon:${dpr}:${draft}:${faceKey}:${addr}:${text}`, async () => {
      const font = `600 ${TEXT_PX * dpr}px ${FONT_FAMILY}`;
      const addrFont = `500 ${12.5 * dpr}px ${FONT_FAMILY}`;
      const pad = { x: 10 * dpr, y: 7 * dpr };
      const face = 22 * dpr, gap = 7 * dpr;
      const maxW = 260 * dpr;
      const meas = document.createElement('canvas').getContext('2d')!;
      meas.font = font;
      const lines = text ? wrap(meas, text, maxW - pad.x * 2) : [];
      const lineH = Math.round(TEXT_PX * 1.35 * dpr);
      const textW = lines.length ? Math.max(...lines.map((l) => meas.measureText(l).width)) : 0;
      meas.font = addrFont;
      const pinW = 9 * dpr;
      const addrW = Math.min(maxW - pad.x * 2 - face - gap - pinW - 4 * dpr, meas.measureText(addr).width);
      const rowW = face + gap + pinW + 4 * dpr + addrW;
      const cardW = Math.ceil(Math.min(maxW, Math.max(textW, rowW) + pad.x * 2));
      const rowH = face;
      const cardH = Math.ceil(pad.y * 2 + rowH + (lines.length ? 5 * dpr + lines.length * lineH : 0));
      const { cv, ctx, m } = shadowCanvas(cardW, cardH, dpr);
      card(ctx, m, m, cardW, cardH, 8 * dpr, dpr, draft);
      // photo (or the colored letter)
      const fx = m + pad.x, fy = m + pad.y;
      const img = author.avatar ? await loadImage(author.avatar).catch(() => null) : null;
      ctx.save();
      ctx.beginPath();
      ctx.arc(fx + face / 2, fy + face / 2, face / 2, 0, Math.PI * 2);
      ctx.clip();
      if (img) ctx.drawImage(img, fx, fy, face, face);
      else {
        ctx.fillStyle = avatarColor(author.key);
        ctx.fillRect(fx, fy, face, face);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${11 * dpr}px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(author.name.charAt(0).toUpperCase(), fx + face / 2, fy + face / 2 + 0.5 * dpr);
      }
      ctx.restore();
      // red pin + cross streets
      const cy = fy + face / 2;
      const px = fx + face + gap;
      ctx.fillStyle = address === '' ? '#9aa0a6' : '#ea4335';
      ctx.beginPath();
      ctx.arc(px + pinW / 2, cy - 1.5 * dpr, pinW / 2, Math.PI, 0);
      ctx.lineTo(px + pinW / 2, cy + 5 * dpr);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(px + pinW / 2, cy - 1.5 * dpr, 1.6 * dpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = addrFont;
      ctx.fillStyle = CARD.muted;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(addr, px + pinW + 4 * dpr, cy, addrW);
      // comment
      ctx.fillStyle = CARD.text;
      ctx.font = font;
      const ty = fy + rowH + 5 * dpr;
      lines.forEach((l, i) => ctx.fillText(l, m + pad.x, ty + lineH * (i + 0.5)));
      return this.uploadCanvas(cv);
    });
  }

  // comment text on a white card with a soft shadow (Google Maps style), drawn at device
  // resolution so it stays sharp
  private labelTex(text: string, draft: boolean) {
    const dpr = this.dpr;
    return this.cached(`label:${dpr}:${draft}:${text}`, async () => {
      const font = `600 ${TEXT_PX * dpr}px ${FONT_FAMILY}`;
      const pad = { x: 10 * dpr, y: 6 * dpr };
      const maxW = 240 * dpr;
      const meas = document.createElement('canvas').getContext('2d')!;
      meas.font = font;
      const lines = wrap(meas, text, maxW - pad.x * 2);
      const lineH = Math.round(TEXT_PX * 1.35 * dpr);
      const cardW = Math.ceil(Math.min(maxW, Math.max(...lines.map((l) => meas.measureText(l).width)) + pad.x * 2));
      const cardH = Math.ceil(lines.length * lineH + pad.y * 2);
      const { cv, ctx, m } = shadowCanvas(cardW, cardH, dpr);
      card(ctx, m, m, cardW, cardH, 8 * dpr, dpr, draft);
      ctx.fillStyle = CARD.text;
      ctx.font = font;
      ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, m + pad.x, m + pad.y + lineH * (i + 0.5)));
      return this.uploadCanvas(cv);
    });
  }

  // purple name pill in the middle of a profile zone: "● Coliseum  3 people"
  private areaLabel(name: string, detail: string): Tex {
    const dpr = this.dpr;
    const nameFont = `600 ${13 * dpr}px ${FONT_FAMILY}`;
    const detailFont = `500 ${12 * dpr}px ${FONT_FAMILY}`;
    const meas = document.createElement('canvas').getContext('2d')!;
    meas.font = nameFont;
    const nameW = Math.min(200 * dpr, meas.measureText(name).width);
    meas.font = detailFont;
    const detailW = detail ? meas.measureText(detail).width : 0;
    const padX = 10 * dpr, dot = 7 * dpr, gap = 7 * dpr, h = 28 * dpr;
    const w = Math.ceil(padX + dot + gap + nameW + (detail ? gap + detailW : 0) + padX);
    const { cv, ctx, m } = shadowCanvas(w, h, dpr);
    ctx.save();
    ctx.shadowColor = 'rgba(76, 29, 149, 0.35)';
    ctx.shadowBlur = 5 * dpr;
    ctx.shadowOffsetY = 1 * dpr;
    ctx.fillStyle = '#7c3aed';
    ctx.beginPath();
    ctx.roundRect(m, m, w, h, h / 2);
    ctx.fill();
    ctx.restore();
    const cy = m + h / 2;
    ctx.fillStyle = '#ddd6fe';
    ctx.beginPath();
    ctx.arc(m + padX + dot / 2, cy, dot / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.font = nameFont;
    ctx.fillStyle = '#fff';
    const nameX = m + padX + dot + gap;
    ctx.fillText(name, nameX, cy, nameW);
    if (detail) {
      ctx.font = detailFont;
      ctx.fillStyle = '#e9d5ff';
      ctx.fillText(detail, nameX + nameW + gap, cy);
    }
    return this.uploadCanvas(cv);
  }

  // ------------------------------------------------------------ imports for C++
  private str(ptr: number, len: number) {
    return new TextDecoder().decode(new Uint8Array(this.ex.memory.buffer, ptr, len));
  }

  private envImports() {
    return {
      request_tile: (z: number, x: number, y: number) => {
        this.tileQueue.push([z, x, y]);
        queueMicrotask(() => this.pumpTiles());
      },
      on_hover: (index: number) => {
        this.hoverIndex = index;
        this.events.onHoverZone?.(index >= 0 ? this.postIds[index] ?? null : null);
        // look up cross streets after C++ returns from this call
        if (index >= 0) queueMicrotask(() => this.showCrossStreets(index));
      },
      on_my_location_moved: () => this.events.onMyLocationMoved?.(),
      log: (p: number, l: number) => console.log('[engine]', this.str(p, l)),
      now_ms: () => performance.now(),
      request_place_label: (id: number, cls: number, p: number, l: number) => {
        const name = this.str(p, l);
        // draw it after C++ returns from this call
        queueMicrotask(() => {
          const t = this.placeLabelTex(name, cls);
          this.ex.engine_set_place_label(id, t.tex, t.w, t.h);
        });
      },
    };
  }

  // place names on the dark map (like the reference): neighborhoods in small spaced capitals,
  // cities in normal letters, a bit brighter; grey with a dark outline so they read anywhere
  private placeLabelTex(name: string, cls: number): Tex {
    const dpr = this.dpr;
    const style = [
      { size: 15, weight: 500, color: '#b4b4b4', caps: false, track: 0 },    // city
      { size: 13, weight: 500, color: '#9c9c9c', caps: false, track: 0 },    // town
      { size: 11, weight: 600, color: '#808080', caps: true, track: 0.14 },  // suburb
      { size: 10, weight: 600, color: '#6e6e6e', caps: true, track: 0.14 },  // neighbourhood
    ][cls] ?? { size: 11, weight: 600, color: '#808080', caps: true, track: 0.14 };
    const text = style.caps ? name.toUpperCase() : name;
    const px = style.size * dpr;
    const font = `${style.weight} ${px}px ${FONT_FAMILY}`;
    const meas = document.createElement('canvas').getContext('2d')!;
    meas.font = font;
    const track = style.track * px;
    // long neighborhood names go on two lines, like the reference ("HISTORIC SOUTH / CENTRAL ...")
    const words = text.split(' ');
    const widthOf = (t: string) => meas.measureText(t).width + Math.max(0, t.length - 1) * track;
    const lines: string[] = [];
    const maxW = (style.caps ? 120 : 220) * dpr;
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (line && widthOf(test) > maxW) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    const halo = 3 * dpr;
    const lineH = Math.round(px * 1.25);
    const w = Math.ceil(Math.max(...lines.map(widthOf)) + halo * 2 + 2);
    const h = Math.ceil(lineH * lines.length + halo * 2);
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = halo;
    ctx.strokeStyle = 'rgba(22, 22, 22, 0.9)';
    ctx.fillStyle = style.color;
    lines.forEach((ln, i) => {
      const lw = widthOf(ln);
      let x = (w - lw) / 2;
      const y = halo + lineH * (i + 0.5);
      // letter by letter, so the spacing works in every browser
      for (const ch of ln) {
        ctx.strokeText(ch, x, y);
        ctx.fillText(ch, x, y);
        x += meas.measureText(ch).width + track;
      }
    });
    return this.uploadCanvas(cv);
  }

  private wasiImports() {
    return {
      fd_write: () => 0,
      fd_close: () => 0,
      fd_seek: () => 0,
      random_get: (p: number, n: number) => {
        crypto.getRandomValues(new Uint8Array(this.ex.memory.buffer, p, n));
        return 0;
      },
      proc_exit: (code: number) => { throw new Error(`engine exited (${code})`); },
    };
  }
}

// ------------------------------------------------------------ helpers
function hexNum(h: string) {
  return parseInt(h.replace('#', ''), 16);
}

function rect(a: LatLng, b: LatLng): LatLng[] {
  const n = Math.max(a.lat, b.lat), s = Math.min(a.lat, b.lat);
  const w = Math.min(a.lng, b.lng), e = Math.max(a.lng, b.lng);
  return [{ lat: n, lng: w }, { lat: n, lng: e }, { lat: s, lng: e }, { lat: s, lng: w }];
}

/** What the engine needs from a post (saved posts and the draft) */
export interface EnginePost {
  id: string;
  kind: PostKind;
  comment: string;
  at?: LatLng;
  coordinates?: LatLng[];
  imageUrl?: string;
  author?: Author;
  createdAt?: number;
  expiresAt?: number;
}

interface PostInfo {
  comment: string;
  imageUrl: string | null;
  author: Author | null;
  createdAt: number;
  expiresAt: number;
}

function draftToPost(d: Draft): EnginePost | null {
  const base = { id: 'draft', comment: d.comment, imageUrl: d.imageUrl ?? undefined };
  if (d.kind !== 'zone' && d.at) return { ...base, kind: d.kind, at: d.at };
  if (d.kind === 'zone' && d.coordinates) return { ...base, kind: 'zone', coordinates: d.coordinates };
  return null;
}

// "Posted 3:42 PM · 2h ago · 22h left" (older than a day also shows the day)
function timeLine(createdAt: number, expiresAt: number, now = Date.now()) {
  const d = new Date(createdAt);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = now - createdAt > 20 * 3600e3 ? `${d.toLocaleDateString([], { weekday: 'short' })} ` : '';
  return `Posted ${day}${time} · ${ago(now - createdAt)} · ${left(expiresAt - now)}`;
}
function ago(ms: number) {
  const min = Math.floor(ms / 60e3);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
function left(ms: number) {
  const min = Math.max(0, Math.floor(ms / 60e3));
  if (min < 60) return `${min}m left`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h left`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h left` : `${d}d left`;
}

const imageCache = new Map<string, Promise<ImageBitmap>>();
function loadImage(url: string) {
  let p = imageCache.get(url);
  if (!p) {
    p = decodeToBitmap(url); // JPEG XL (native or WebAssembly), PNG, JPEG...
    imageCache.set(url, p);
  }
  return p;
}

// canvas with room around the card for its shadow
function shadowCanvas(w: number, h: number, dpr: number) {
  const m = Math.ceil(5 * dpr);
  const cv = document.createElement('canvas');
  cv.width = w + m * 2;
  cv.height = h + m * 2;
  return { cv, ctx: cv.getContext('2d')!, m };
}

// post labels and the hover card on the dark map: the app's black cards (zinc colors)
const CARD = {
  bg: '#18181b',
  border: '#3f3f46',
  thumb: '#27272a',
  text: '#fafafa',
  soft: '#d4d4d8',
  muted: '#a1a1aa',
  faint: '#71717a',
};

function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, dpr: number, dashed: boolean) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 4 * dpr;
  ctx.shadowOffsetY = 1 * dpr;
  ctx.fillStyle = CARD.bg;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();
  if (!dashed) {
    ctx.save();
    ctx.strokeStyle = CARD.border;
    ctx.lineWidth = dpr;
    ctx.beginPath();
    ctx.roundRect(x + dpr / 2, y + dpr / 2, w - dpr, h - dpr, r);
    ctx.stroke();
    ctx.restore();
  }
  if (dashed) {
    ctx.save();
    ctx.strokeStyle = CARD.faint;
    ctx.lineWidth = dpr;
    ctx.setLineDash([4 * dpr, 3 * dpr]);
    ctx.beginPath();
    ctx.roundRect(x + dpr / 2, y + dpr / 2, w - dpr, h - dpr, r);
    ctx.stroke();
    ctx.restore();
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
