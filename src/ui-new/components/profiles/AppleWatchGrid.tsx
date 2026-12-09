import { Component, createEffect, onSettled } from 'solid-js';
import type { ZonePerson } from '../../../use-cases/profiles/people';
import { pastelFor } from './look';

// The Apple Watch grid from proximity-profiles-solid, rebuilt for Solid 2:
//   * same circle size, spacing, colors (look.ts) and shrink rule (1 - distance / 220, never below 0.3)
//   * only circles fully inside the 350 x 350 box are drawn
//   * the circle nearest the middle is the selected profile, also while you drag
//   * springs back to the middle if you drag away from everyone
// Differences: circles sit in hex rings (you in the middle, 6 around, 6 more), and the
// canvas only draws while something moves: no loop running when it's still.

const RADIUS = 55;
const PADDING = 8;
const SCALE_FACTOR = 220;
const MIN_SCALE = 0.3;
const BOX = 350;
const SNAPBACK_MS = 1200;
const CENTER_MS = 320;
const PAGE_MS = 280;

type Pt = { x: number; y: number };

/** hex rings around the middle: ring 1 = 6 spots, ring 2 = 12 (corners first, so 13 looks even) */
function hexRings(count: number): Pt[] {
  const s = RADIUS * 2 + PADDING;
  const out: Pt[] = [{ x: 0, y: 0 }];
  const dirs = [0, 1, 2, 3, 4, 5].map((i) => ({ x: Math.cos((Math.PI / 3) * i), y: Math.sin((Math.PI / 3) * i) }));
  for (let ring = 1; out.length < count; ring++) {
    const spots: { p: Pt; corner: boolean }[] = [];
    for (let side = 0; side < 6; side++) {
      const a = dirs[side], b = dirs[(side + 2) % 6];
      for (let step = 0; step < ring; step++) {
        spots.push({
          p: { x: (a.x * ring + b.x * step) * s, y: (a.y * ring + b.y * step) * s },
          corner: step === 0,
        });
      }
    }
    for (const sp of [...spots.filter((x) => x.corner), ...spots.filter((x) => !x.corner)]) {
      if (out.length < count) out.push(sp.p);
    }
  }
  return out;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export const AppleWatchGrid: Component<{
  people: ZonePerson[];
  myKey: string;
  page: number;
  /** -1 = came from the page on the left, 1 = from the right, 0 = no slide */
  pageDir: number;
  onSelect: (key: string | null) => void;
  /** a quick sideways flick: 1 = next page, -1 = previous */
  onSwipe: (dir: number) => void;
}> = (props) => {
  let canvas!: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  let cssW = 0, cssH = 0, dpr = 1;
  let box = { x: 0, y: 0, w: BOX, h: BOX };
  let circles: { x: number; y: number; color: string; person: ZonePerson }[] = [];
  let offset: Pt = { x: 0, y: 0 };
  let home: Pt = { x: 0, y: 0 }; // offset that puts the first circle in the middle
  let slide = 0, fade = 1;        // page change animation
  let lastCentered: string | null = null;
  let anim = 0;
  // plain copies of the props, taken in the effect below (effects act on values, not reads)
  let people: ZonePerson[] = [];
  let me = '';
  const images = new Map<string, HTMLImageElement>();

  // ---------------------------------------------------------------- geometry
  const boxCenter = () => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
  const scaleOf = (c: Pt) => {
    const m = boxCenter();
    const d = Math.hypot(c.x + offset.x - m.x, c.y + offset.y - m.y);
    return Math.max(MIN_SCALE, 1 - d / SCALE_FACTOR);
  };
  const isVisible = (c: Pt) => {
    const r = RADIUS * scaleOf(c);
    const x = c.x + offset.x, y = c.y + offset.y;
    return x - r >= box.x && x + r <= box.x + box.w && y - r >= box.y && y + r <= box.y + box.h;
  };
  const visible = () => circles.filter(isVisible);
  const centered = () => {
    const m = boxCenter();
    let best: (typeof circles)[number] | null = null, bestD = Infinity;
    for (const c of visible()) {
      const d = Math.hypot(c.x + offset.x - m.x, c.y + offset.y - m.y);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  };

  // ---------------------------------------------------------------- drawing (on demand)
  const image = (src: string) => {
    let img = images.get(src);
    if (!img) {
      img = new Image();
      img.onload = () => draw(false);
      img.src = src;
      images.set(src, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  };

  /** notify = tell the parent which face is in the middle (only when the user moves the grid) */
  function draw(notify = true) {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const mid = centered();
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.globalAlpha = fade;
    ctx.translate(offset.x + slide, offset.y);
    const list = visible().sort((a, b) => scaleOf(a) - scaleOf(b)); // biggest on top
    for (const c of list) {
      const s = scaleOf(c);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(s, s);
      ctx.fillStyle = c.color;
      ctx.beginPath();
      ctx.arc(0, 0, RADIUS, 0, Math.PI * 2);
      ctx.fill();
      const img = c.person.avatar ? image(c.person.avatar) : null;
      if (img) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS, 0, Math.PI * 2);
        ctx.clip();
        const k = Math.max((RADIUS * 2) / img.naturalWidth, (RADIUS * 2) / img.naturalHeight);
        ctx.drawImage(img, (-img.naturalWidth * k) / 2, (-img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.font = '700 44px Inter, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.person.name.charAt(0).toUpperCase(), 0, 3);
      }
      if (mid === c) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (c.person.key === me) {
        // "you" dot
        ctx.fillStyle = '#4ade80';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(RADIUS * 0.7, RADIUS * 0.7, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();

    // the middle circle is the selected profile
    const key = mid ? mid.person.key : null;
    if (key !== lastCentered) {
      lastCentered = key;
      if (notify) props.onSelect(key);
    }
  }

  // ---------------------------------------------------------------- animation helpers
  function animate(ms: number, step: (t: number) => void, done?: () => void) {
    cancelAnimationFrame(anim);
    const t0 = performance.now();
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      step(ease(t));
      draw();
      if (t < 1) anim = requestAnimationFrame(frame);
      else { anim = 0; done?.(); }
    };
    anim = requestAnimationFrame(frame);
  }
  const moveTo = (target: Pt, ms: number, done?: () => void) => {
    const from = { ...offset };
    animate(ms, (t) => { offset = { x: from.x + (target.x - from.x) * t, y: from.y + (target.y - from.y) * t }; }, done);
  };
  const offsetFor = (c: Pt) => { const m = boxCenter(); return { x: m.x - c.x, y: m.y - c.y }; };
  const snapBackIfLost = () => { if (visible().length === 0) moveTo(home, SNAPBACK_MS); };

  // ---------------------------------------------------------------- layout
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    cssW = Math.max(1, r.width);
    cssH = Math.max(1, r.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const w = Math.min(BOX, cssW - 16), h = Math.min(BOX, cssH - 16);
    box = { x: (cssW - w) / 2, y: (cssH - h) / 2, w, h };
  }

  function layout(keepKey: string | null) {
    const pos = hexRings(people.length);
    circles = people.map((person, i) => ({ ...pos[i], color: pastelFor(person.key), person }));
    home = circles.length ? offsetFor(circles[0]) : offsetFor({ x: 0, y: 0 });
    const keep = keepKey ? circles.find((c) => c.person.key === keepKey) : undefined;
    offset = keep ? offsetFor(keep) : home;
  }

  // a new page (or new people on this page): lay out again, slide in on page change.
  // The parent already knows who is selected after a layout (the kept face, or the first one),
  // so these redraws don't report back.
  let lastPage = -1;
  let pageNow = 0;
  createEffect(
    () => ({ page: props.page, dir: props.pageDir, list: props.people, myKey: props.myKey }),
    ({ page, dir, list, myKey }) => {
      const firstChanged = (list[0]?.key ?? null) !== (people[0]?.key ?? null);
      people = list;
      me = myKey;
      pageNow = page;
      if (!ctx) return;
      const pageChanged = page !== lastPage;
      lastPage = page;
      // keep the face in the middle, unless the page changed or someone new is first (e.g. you joined)
      layout(pageChanged || firstChanged ? null : lastCentered);
      if (pageChanged && dir !== 0) {
        animate(PAGE_MS, (t) => { slide = dir * 90 * (1 - t); fade = t; }, () => { slide = 0; fade = 1; });
      } else {
        draw(false);
      }
    },
  );

  // ---------------------------------------------------------------- input
  let drag: { id: number; x: number; y: number; start: Pt; t: number; moved: boolean } | null = null;
  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onDown = (e: PointerEvent) => {
    if (drag) return;
    cancelAnimationFrame(anim);
    slide = 0; fade = 1;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: { ...offset }, t: performance.now(), moved: false };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
    offset = { x: drag.start.x + dx, y: drag.start.y + dy };
    draw();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const quick = performance.now() - d.t < 320;
    if (!d.moved) {
      // tap: bring that circle to the middle (it becomes the selected profile)
      const p = local(e);
      const hit = visible().find((c) => Math.hypot(c.x + offset.x - p.x, c.y + offset.y - p.y) <= RADIUS * scaleOf(c));
      if (hit) moveTo(offsetFor(hit), CENTER_MS);
      return;
    }
    if (quick && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) {
      // sideways flick: change page (and put the grid back where it was)
      offset = d.start;
      props.onSwipe(dx < 0 ? 1 : -1);
      draw();
      return;
    }
    snapBackIfLost();
  };

  onSettled(() => {
    ctx = canvas.getContext('2d');
    resize();
    layout(null);
    lastPage = pageNow;
    draw(false);
    const ro = new ResizeObserver(() => { resize(); layout(lastCentered); draw(false); });
    ro.observe(canvas);
    return () => {
      cancelAnimationFrame(anim);
      ro.disconnect();
    };
  });

  return (
    <canvas
      class="aw-grid"
      ref={canvas}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      aria-label="Profiles in this zone. Drag to look around, tap a face to select it."
    />
  );
};
