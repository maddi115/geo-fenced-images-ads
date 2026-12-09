// The Apple Watch grid from proximity-profiles-solid, rebuilt for Solid 2 as a list you scroll:
//   * rows of 1 · 3 · 2 · 3 · 2 · 2 (13 per page); you (or the newest person) top center
//   * scroll down with the mouse wheel, trackpad or a finger; it glides and stops at the ends
//   * drag a little left / right (up to 70 px) to look at the side faces; it stays there
//   * paid users get a gold ring
//   * faces grow near the top focus spot (original shrink rule, gentler); that face is selected
//   * tap a face to select it and scroll it up to the focus spot
//   * original circle size, spacing and pastel colors (look.ts); draws only while moving

import { Component, createEffect, onSettled } from 'solid-js';
import type { ZonePerson } from '../people';
import { pastelFor } from './look';
import { PAID } from '../../app/config';

const RADIUS = 55;
const PADDING = 8;
const SCALE_FACTOR = 420; // original 220: gentler, so every row stays readable
const MIN_SCALE = 0.45;
const GLIDE_DECAY_MS = 260;
const SCROLL_TO_MS = 360;
const PAGE_MS = 280;
// how far you can drag sideways: a bit more than half a face, just enough for a side face
// to reach the middle (faces sit 118 px apart), not more
const SIDE_LIMIT = 70;

type Pt = { x: number; y: number };

/** the original honeycomb rows: 1, 3, 2, 3, 2... (x around 0, first row at y = 0) */
function honeycomb(count: number): Pt[] {
  const spacing = RADIUS * 2 + PADDING;
  const rowGap = spacing * 0.866;
  const out: Pt[] = [];
  for (let row = 0; out.length < count; row++) {
    const n = row === 0 ? 1 : row % 2 === 1 ? 3 : 2;
    for (let col = 0; col < n && out.length < count; col++) {
      out.push({ x: (col - (n - 1) / 2) * spacing, y: row * rowGap });
    }
  }
  return out;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export const AppleWatchGrid: Component<{
  people: ZonePerson[];
  myKey: string;
  page: number;
  /** -1 = came from the previous page, 1 = from the next, 0 = no slide */
  pageDir: number;
  onSelect: (key: string | null) => void;
}> = (props) => {
  let canvas!: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  let cssW = 0, cssH = 0, dpr = 1;
  let focus: Pt = { x: 0, y: 0 };     // where the selected face sits (top center)
  let circles: { x: number; y: number; color: string; person: ZonePerson }[] = [];
  let scroll = 0, maxScroll = 0;      // how far down the list you are
  let pan = 0;                         // sideways drag, -SIDE_LIMIT..SIDE_LIMIT
  let slide = 0, fade = 1;            // page change animation
  let pinned: string | null = null;   // a tapped face stays selected until you scroll
  let lastSelected: string | null = null;
  let anim = 0;
  // plain copies of the props, taken in the effect below (effects act on values, not reads)
  let people: ZonePerson[] = [];
  let me = '';
  const images = new Map<string, HTMLImageElement>();

  // ---------------------------------------------------------------- geometry
  const screenOf = (c: Pt) => ({ x: focus.x + c.x + pan + slide, y: focus.y + c.y - scroll });
  const scaleOf = (c: Pt) => {
    const s = screenOf(c);
    return Math.max(MIN_SCALE, 1 - Math.hypot(s.x - slide - focus.x, s.y - focus.y) / SCALE_FACTOR);
  };
  const clampPan = (v: number) => Math.max(-SIDE_LIMIT, Math.min(SIDE_LIMIT, v));
  const onScreen = (c: Pt) => {
    const s = screenOf(c), r = RADIUS * scaleOf(c);
    return s.y + r > 0 && s.y - r < cssH;
  };
  const nearestToFocus = () => {
    let best: (typeof circles)[number] | null = null, bestD = Infinity;
    for (const c of circles) {
      const s = screenOf(c);
      const d = Math.hypot(s.x - slide - focus.x, s.y - focus.y);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  };
  const clamp = (v: number) => Math.max(0, Math.min(maxScroll, v));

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

  /** notify = tell the parent which face is selected (only when the user moved the list) */
  function draw(notify = true) {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const sel = (pinned && circles.find((c) => c.person.key === pinned)) || nearestToFocus();
    ctx.save();
    ctx.globalAlpha = fade;
    const list = circles.filter(onScreen).sort((a, b) => scaleOf(a) - scaleOf(b)); // biggest on top
    for (const c of list) {
      const s = scaleOf(c), p = screenOf(c);
      ctx.save();
      ctx.translate(p.x, p.y);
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
      if (c.person.paid) {
        // paid user: gold ring
        ctx.strokeStyle = PAID.GOLD;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS - 1, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (sel === c) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS + 4, 0, Math.PI * 2);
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

    // "more below": a soft fade at the bottom while the list continues
    if (scroll < maxScroll - 1) {
      const g = ctx.createLinearGradient(0, cssH - 48, 0, cssH);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.9)');
      ctx.fillStyle = g;
      ctx.fillRect(0, cssH - 48, cssW, 48);
    }

    const key = sel ? sel.person.key : null;
    if (key !== lastSelected) {
      lastSelected = key;
      if (notify) props.onSelect(key);
    }
  }

  // ---------------------------------------------------------------- animation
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
  const scrollTo = (target: number, ms = SCROLL_TO_MS, panTarget = pan) => {
    const from = scroll, to = clamp(target), p0 = pan, p1 = clampPan(panTarget);
    animate(ms, (t) => { scroll = from + (to - from) * t; pan = p0 + (p1 - p0) * t; });
  };
  /** keep moving after a flick, slowing down, stopping at the ends */
  function glide(velocity: number) {
    cancelAnimationFrame(anim);
    let v = velocity, last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(40, now - last);
      last = now;
      scroll = clamp(scroll + v * dt);
      v *= Math.exp(-dt / GLIDE_DECAY_MS);
      draw();
      if (Math.abs(v) > 0.02 && scroll > 0 && scroll < maxScroll) anim = requestAnimationFrame(frame);
      else anim = 0;
    };
    anim = requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- layout
  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    cssW = Math.max(1, r.width);
    cssH = Math.max(1, r.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    focus = { x: cssW / 2, y: Math.min(RADIUS + 18, cssH / 2) };
  }

  function layout(keepScroll: boolean) {
    const pos = honeycomb(people.length);
    circles = people.map((person, i) => ({ ...pos[i], color: pastelFor(person.key), person }));
    maxScroll = circles.length ? circles[circles.length - 1].y : 0;
    scroll = keepScroll ? clamp(scroll) : 0;
    if (!keepScroll) { pinned = null; pan = 0; }
  }

  // a new page (or new people on this page): lay out again, slide in on page change.
  // The parent already knows who is selected after a layout (the first face), so these
  // redraws don't report back.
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
      // back to the top on a new page, or when someone new is first (e.g. you joined)
      layout(!(pageChanged || firstChanged));
      if (pageChanged && dir !== 0) {
        animate(PAGE_MS, (t) => { slide = dir * 90 * (1 - t); fade = t; }, () => { slide = 0; fade = 1; });
      } else {
        draw(false);
      }
    },
  );

  // ---------------------------------------------------------------- input
  let drag: {
    id: number; x: number; y: number; start: number; startPan: number; moved: boolean; samples: { t: number; y: number }[];
  } | null = null;
  const onDown = (e: PointerEvent) => {
    if (drag) return;
    cancelAnimationFrame(anim);
    slide = 0; fade = 1;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: scroll, startPan: pan, moved: false, samples: [{ t: performance.now(), y: e.clientY }] };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 6) { drag.moved = true; pinned = null; }
    if (!drag.moved) return;
    scroll = clamp(drag.start - dy);
    pan = clampPan(drag.startPan + dx); // a little sideways, it stays where you leave it
    const now = performance.now();
    drag.samples.push({ t: now, y: e.clientY });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 100) drag.samples.shift();
    draw();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) {
      // tap: select that face and bring its row up to the top
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const hit = circles.filter(onScreen).find((c) => {
        const s = screenOf(c);
        return Math.hypot(s.x - x, s.y - y) <= RADIUS * scaleOf(c);
      });
      if (hit) {
        pinned = hit.person.key;
        draw();
        scrollTo(hit.y, SCROLL_TO_MS, -hit.x); // bring it up, and toward the middle as far as allowed
      }
      return;
    }
    const a = d.samples[0], b = d.samples[d.samples.length - 1];
    const v = b.t > a.t ? -(b.y - a.y) / (b.t - a.t) : 0; // px per ms, down the list = positive
    if (Math.abs(v) > 0.15) glide(v);
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    pinned = null;
    const k = e.deltaMode === 1 ? 32 : 1;
    cancelAnimationFrame(anim);
    slide = 0; fade = 1;
    scroll = clamp(scroll + e.deltaY * k);
    pan = clampPan(pan - e.deltaX * k); // trackpads scroll sideways too
    draw();
  };

  onSettled(() => {
    ctx = canvas.getContext('2d');
    resize();
    layout(false);
    lastPage = pageNow;
    draw(false);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    const ro = new ResizeObserver(() => { resize(); layout(true); draw(false); });
    ro.observe(canvas);
    return () => {
      cancelAnimationFrame(anim);
      canvas.removeEventListener('wheel', onWheel);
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
      aria-label="Profiles on this page. Scroll down for more, tap a face to select it."
    />
  );
};
