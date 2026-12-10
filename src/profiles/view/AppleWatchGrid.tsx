// The Apple Watch grid from proximity-profiles-solid, rebuilt for Solid 2 as a list you scroll:
//   * rows of 1 · 3 · 2 · 3 · 2 · 2 (13 per page); you (or the newest person) top center
//   * scroll down with the mouse wheel, trackpad or a finger; it glides and stops at the ends
//   * drag left / right (up to 160 px) to look at the side faces; it stays there
//   * pull past the bottom and hold = next page; past the top and hold = previous page
//   * paid users get a white ring; a check-in today gets a neon orange-red-blood-orange ring;
//     people you follow get a small white mark
//   * the selected face: their photo first (1.5 s); if they checked in today, the neon color
//     sweeps around and fills the photo, then the check-in plays once (once per person each
//     visit; "Checked in today ▶" replays it) with a thin progress line and a TODAY tag; a short
//     fade back to the photo; then the preview fades in and loops with a PREVIEW tag (the ring
//     calms down so you can tell which clip is playing)
//   * faces grow near the top focus spot (original shrink rule, gentler); that face is selected
//   * tap a face to select it and scroll it up to the focus spot
//   * original circle size, spacing and pastel colors (look.ts); draws only while moving

import { Component, createEffect, onSettled } from 'solid-js';
import type { ZonePerson } from '../people';
import type { ProfileClips } from '../clips/clips-store';
import { pastelFor } from './look';
import { PAID } from '../../app/config';

const RADIUS = 55;
const PADDING = 8;
const SCALE_FACTOR = 420; // original 220: gentler, so every row stays readable
const MIN_SCALE = 0.45;
const GLIDE_DECAY_MS = 260;
const SCROLL_TO_MS = 360;
const PAGE_MS = 280;
// how far you can drag sideways: far enough to bring the side faces well past the middle
const SIDE_LIMIT = 160;
// room above the selected face, so its rings are never cut off
const TOP_ROOM = 34;
// pull-and-hold to change page
const PULL_PX = 70;        // pull this far past the end...
const HOLD_MS = 325;       // ...and hold this long
const WHEEL_PULL = 350;    // mouse wheel: keep scrolling this much past the end
const SELECT_RING = '#3f3f46'; // selected face: a dark, quiet ring
// checked in today: a neon gradient, orange -> red -> blood orange
const CHECKIN_COLORS = ['#ff9f1c', '#ff3b30', '#c8361a', '#ff9f1c'];
const CHECKIN_GLOW = 'rgba(214, 64, 22, 0.8)';
// the selected face: photo first, then (check-in) the color fill, then the clip
const THUMB_MS = 1500;
const FILL_MS = 700;
const GAP_MS = 550;      // between the check-in and the preview: back to the photo
const FADE_IN_MS = 300;  // a clip fades in over the photo

type Pt = { x: number; y: number };
export type ClipStage = 'thumb' | 'fill' | 'checkin' | 'gap' | 'preview' | 'idle';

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
  pages: number;
  /** each person's clips (preview video, check-in) */
  clips: Record<string, ProfileClips>;
  /** bumps when someone asks to watch the selected person's check-in */
  checkinRequest: number;
  /** people I follow (a small mark on their face) */
  following: string[];
  /** select this face and bring it up (from the Following / Messages lists) */
  jumpTo: { key: string; n: number } | null;
  onSelect: (key: string | null) => void;
  onPage: (page: number) => void;
  /** what the selected face is playing (the box shows it too) */
  onStage?: (key: string | null, stage: ClipStage) => void;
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
  let stretch = 0;                    // rubber band past the ends while pulling
  let pull: { dir: 1 | -1; since: number; progress: number } | null = null;
  let pullFrame = 0;
  let wheelPull = 0, wheelTimer = 0;
  let arriveAtEnd = false;            // went back a page by pulling: start at its bottom
  let pages = 1;
  let clipsNow: Record<string, ProfileClips> = {};
  let followingNow = new Set<string>();
  // the selected face's video (preview loops; a check-in plays once)
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  let videoFor = '';                  // `${key}:${kind}` playing now
  let videoFrame = 0;
  // what the selected face is doing: photo -> fill -> check-in -> preview
  let seqKey: string | null = null;
  let seqClips = '';                  // that person's clip URLs, to notice a new clip
  let seqT0 = 0;
  let stage: ClipStage = 'idle';
  let clipStartAt = 0;                // when the playing clip started (for its fade-in)
  /** change stage and tell the parent (the box line follows it) */
  const setStage = (st: ClipStage) => {
    if (st === stage) return;
    stage = st;
    props.onStage?.(seqKey, st);
  };
  let fillP = 0;
  let seqFrame = 0;
  const seenCheckin = new Set<string>(); // check-ins already played this visit
  // plain copies of the props, taken in the effect below (effects act on values, not reads)
  let people: ZonePerson[] = [];
  let me = '';
  const images = new Map<string, HTMLImageElement>();

  // ---------------------------------------------------------------- geometry
  const screenOf = (c: Pt) => ({ x: focus.x + c.x + pan + slide, y: focus.y + c.y - scroll - stretch });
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

  // ---------------------------------------------------------------- the selected face's clips
  const clipSig = (key: string | null) => {
    const c = key ? clipsNow[key] : undefined;
    return `${c?.checkin?.url ?? ''}|${c?.preview?.url ?? ''}`;
  };
  function stopVideo() {
    cancelAnimationFrame(videoFrame);
    video.pause();
    video.removeAttribute('src');
    video.load();
    videoFor = '';
  }
  function playClip(kind: 'checkin' | 'preview') {
    const c = seqKey ? clipsNow[seqKey] : undefined;
    const clip = c?.[kind];
    if (!seqKey || !clip) { setStage('idle'); return; }
    const id = `${seqKey}:${kind}`;
    videoFor = id;
    clipStartAt = performance.now();
    video.src = clip.url;
    video.loop = kind === 'preview';
    video.currentTime = 0;
    video.play().catch(() => {});
    cancelAnimationFrame(videoFrame);
    const frame = () => {
      draw(false);
      if (videoFor === id && !video.ended) videoFrame = requestAnimationFrame(frame);
    };
    videoFrame = requestAnimationFrame(frame);
  }
  /** start over for this face: photo first (skipPhoto = straight to the check-in fill) */
  function startSequence(key: string | null, skipPhoto = false, replay = false) {
    if (replay && key) seenCheckin.delete(key);
    cancelAnimationFrame(seqFrame);
    stopVideo();
    seqKey = key;
    seqClips = clipSig(key);
    fillP = 0;
    stage = key ? 'thumb' : 'idle';
    if (!key) return;
    seqT0 = performance.now() - (skipPhoto ? THUMB_MS : 0);
    const step = (now: number) => {
      if (seqKey !== key) return;
      const c = clipsNow[key];
      const t = now - seqT0;
      if (stage === 'thumb' && t >= THUMB_MS) {
        if (c?.checkin && !seenCheckin.has(key)) setStage('fill');
        else if (c?.preview) { setStage('preview'); playClip('preview'); return; }
        else { setStage('idle'); return; }
      }
      if (stage === 'fill') {
        fillP = Math.min(1, (t - THUMB_MS) / FILL_MS);
        draw(false);
        if (fillP >= 1) { setStage('checkin'); seenCheckin.add(key); playClip('checkin'); return; }
      }
      seqFrame = requestAnimationFrame(step);
    };
    seqFrame = requestAnimationFrame(step);
  }
  video.onended = () => {
    // the check-in played once: now the preview (if there is one)
    if (stage !== 'checkin') return;
    if (seqKey && clipsNow[seqKey]?.preview) {
      // a short break: back to the photo, then the preview fades in
      stopVideo();
      setStage('gap');
      const key = seqKey, t0 = performance.now();
      const step = (now: number) => {
        if (seqKey !== key || stage !== 'gap') return;
        draw(false);
        if (now - t0 >= GAP_MS) { setStage('preview'); playClip('preview'); return; }
        seqFrame = requestAnimationFrame(step);
      };
      seqFrame = requestAnimationFrame(step);
    } else { setStage('idle'); stopVideo(); draw(false); }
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
      const mineNow = sel === c && seqKey === c.person.key;
      const playing = mineNow && (stage === 'checkin' || stage === 'preview') && videoFor.startsWith(`${c.person.key}:`) && video.readyState >= 2;
      const vidAlpha = playing ? Math.min(1, (performance.now() - clipStartAt) / FADE_IN_MS) : 0;
      if (vidAlpha >= 1) {
        // the clip covers the photo fully
      } else if (img) {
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
      if (playing) {
        // the clip, fading in over the photo
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = vidAlpha;
        const vw = video.videoWidth || 1, vh = video.videoHeight || 1;
        const k = Math.max((RADIUS * 2) / vw, (RADIUS * 2) / vh);
        ctx.drawImage(video, (-vw * k) / 2, (-vh * k) / 2, vw * k, vh * k);
        ctx.restore();
      }
      if (c.person.paid) {
        // paid user: white ring
        ctx.strokeStyle = PAID.COLOR;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS - 1, 0, Math.PI * 2);
        ctx.stroke();
      }
      // check-in coming: the neon color sweeps around and fills the photo, then the clip starts
      if (mineNow && (stage === 'fill' || (stage === 'checkin' && !playing))) {
        const p = stage === 'fill' ? fillP : 1;
        const g = ctx.createConicGradient(-Math.PI / 2, 0, 0);
        CHECKIN_COLORS.forEach((col, i) => g.addColorStop(i / (CHECKIN_COLORS.length - 1), col));
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = 0.92;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, RADIUS + 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
        ctx.closePath();
        ctx.fill();
        if (p >= 1) {
          // "play" mark while the clip loads
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.moveTo(-9, -12);
          ctx.lineTo(13, 0);
          ctx.lineTo(-9, 12);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      // TODAY (the check-in) / PREVIEW tag at the bottom of the face, so you know which clip it is
      if (mineNow && ((stage === 'fill' && fillP > 0.5) || stage === 'checkin' || (stage === 'preview' && playing))) {
        const today = stage !== 'preview';
        const label = today ? 'TODAY' : 'PREVIEW';
        ctx.save();
        ctx.font = '700 10px Inter, -apple-system, sans-serif';
        const track = 1.2;
        const g2 = ctx;
        const tw = [...label].reduce((n, ch) => n + g2.measureText(ch).width + track, -track);
        const w = tw + 16, h = 18, x = -w / 2, y = RADIUS - h - 9;
        ctx.globalAlpha = stage === 'fill' ? Math.min(1, (fillP - 0.5) * 2) : stage === 'preview' ? vidAlpha : 1;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, h / 2);
        if (today) {
          const lg = ctx.createLinearGradient(x, 0, x + w, 0);
          lg.addColorStop(0, '#ff9f1c');
          lg.addColorStop(0.5, '#ff3b30');
          lg.addColorStop(1, '#c8361a');
          ctx.fillStyle = lg;
        } else ctx.fillStyle = 'rgba(250, 250, 250, 0.94)';
        ctx.fill();
        ctx.fillStyle = today ? '#ffffff' : '#09090b';
        ctx.textBaseline = 'middle';
        let tx = -tw / 2;
        for (const ch of label) { ctx.fillText(ch, tx, y + h / 2 + 0.5); tx += ctx.measureText(ch).width + track; }
        ctx.restore();
      }
      if (sel === c) {
        ctx.strokeStyle = SELECT_RING;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (clipsNow[c.person.key]?.checkin) {
        // checked in today (31 hours): a neon orange-red-blood-orange ring with a soft glow
        const g = ctx.createConicGradient(-Math.PI / 2, 0, 0);
        CHECKIN_COLORS.forEach((col, i) => g.addColorStop(i / (CHECKIN_COLORS.length - 1), col));
        // while the color fills the photo, the ring draws itself around it too
        const sweep = sel === c && seqKey === c.person.key && stage === 'fill' ? fillP : 1;
        // during the preview the ring calms down (dimmer, no glow): the bright ring = the check-in
        const calm = sel === c && seqKey === c.person.key && (stage === 'preview' || stage === 'gap');
        ctx.save();
        ctx.strokeStyle = g;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.globalAlpha = calm ? 0.4 : 1;
        ctx.shadowColor = CHECKIN_GLOW;
        ctx.shadowBlur = calm ? 0 : 14;
        ctx.beginPath();
        ctx.arc(0, 0, RADIUS + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sweep);
        ctx.stroke();
        ctx.restore();
        // the check-in playing: a thin white line runs around the ring (its 3 seconds)
        if (sel === c && seqKey === c.person.key && stage === 'checkin' && video.duration > 0) {
          const t = Math.min(1, video.currentTime / video.duration);
          ctx.save();
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.lineWidth = 2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, RADIUS + 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * t);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (c.person.key !== me && followingNow.has(c.person.key)) {
        // someone I follow: a small white check at the bottom right
        const r = 10, x = RADIUS * 0.72, y = RADIUS * 0.72;
        ctx.fillStyle = '#fafafa';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fill();
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(x - 4.2, y + 0.2);
        ctx.lineTo(x - 1.2, y + 3.2);
        ctx.lineTo(x + 4.4, y - 3);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();

    // pull-and-hold hint: "Keep holding · page 2" with a filling bar
    if (pull) {
      const target = pageNow + pull.dir;
      const label = `Keep holding · page ${target + 1}`;
      ctx.font = '600 12px Inter, -apple-system, sans-serif';
      const w = Math.max(150, ctx.measureText(label).width + 28), h = 30;
      const x = cssW / 2 - w / 2, y = pull.dir === 1 ? cssH - h - 10 : 8;
      ctx.fillStyle = 'rgba(24, 24, 27, 0.95)';
      ctx.strokeStyle = '#27272a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(250, 250, 250, 0.12)';
      ctx.fillRect(x, y, w * pull.progress, h);
      ctx.restore();
      ctx.fillStyle = '#fafafa';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cssW / 2, y + h / 2 + 0.5);
    }

    const key = sel ? sel.person.key : null;
    if (key !== lastSelected) {
      lastSelected = key;
      if (notify) props.onSelect(key);
    }
    if (key !== seqKey) startSequence(key);
  }

  // ---------------------------------------------------------------- pull and hold = change page
  const canPage = (dir: 1 | -1) => (dir === 1 ? pageNow < pages - 1 : pageNow > 0);
  function setPull(dir: 1 | -1 | 0, amount: number) {
    if (!dir || !canPage(dir) || amount < PULL_PX) {
      if (pull) { pull = null; cancelAnimationFrame(pullFrame); }
      return;
    }
    if (pull && pull.dir === dir) return; // already holding: the frame loop fills the bar
    pull = { dir, since: performance.now(), progress: 0 };
    const frame = (now: number) => {
      if (!pull) return;
      pull.progress = Math.min(1, (now - pull.since) / HOLD_MS);
      draw(false);
      if (pull.progress >= 1) return turnPage(pull.dir);
      pullFrame = requestAnimationFrame(frame);
    };
    pullFrame = requestAnimationFrame(frame);
  }
  function turnPage(dir: 1 | -1) {
    pull = null;
    cancelAnimationFrame(pullFrame);
    stretch = 0;
    wheelPull = 0;
    if (drag) drag.paged = true; // no second page turn until the finger lets go
    arriveAtEnd = dir === -1;
    props.onPage(pageNow + dir);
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
    focus = { x: cssW / 2, y: Math.min(RADIUS + TOP_ROOM, cssH / 2) };
  }

  function layout(keepScroll: boolean) {
    const pos = honeycomb(people.length);
    circles = people.map((person, i) => ({ ...pos[i], color: pastelFor(person.key), person }));
    maxScroll = circles.length ? circles[circles.length - 1].y : 0;
    scroll = keepScroll ? clamp(scroll) : arriveAtEnd ? maxScroll : 0;
    arriveAtEnd = false;
    if (!keepScroll) { pinned = null; pan = 0; }
  }

  // a new page (or new people on this page): lay out again, slide in on page change.
  // The parent already knows who is selected after a layout (the first face), so these
  // redraws don't report back.
  let lastPage = -1;
  let pageNow = 0;
  createEffect(
    () => ({ page: props.page, dir: props.pageDir, list: props.people, myKey: props.myKey, pages: props.pages }),
    ({ page, dir, list, myKey, pages: count }) => {
      pages = count;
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

  // new clips (someone recorded or a clip ran out): redraw and pick the right video
  createEffect(
    () => props.clips,
    (c) => {
      clipsNow = c;
      // the selected person got a new clip: start their sequence over (the store re-sends the
      // same clips every minute, so compare the URLs)
      if (seqKey && clipSig(seqKey) !== seqClips) startSequence(seqKey);
      if (ctx) draw(false);
    },
  );
  // "Watch check-in": play the selected person's check-in once
  createEffect(
    () => props.following,
    (list) => { followingNow = new Set(list); if (ctx) draw(false); },
  );
  // jump to someone picked in a list: select them and bring them up
  let lastJump = 0;
  createEffect(
    () => props.jumpTo,
    (j) => {
      if (!j || j.n === lastJump) return;
      lastJump = j.n;
      const c = circles.find((x) => x.person.key === j.key);
      if (!c || !ctx) return;
      pinned = c.person.key;
      draw();
      scrollTo(c.y, SCROLL_TO_MS, -c.x);
    },
  );
  let lastRequest = 0;
  createEffect(
    () => props.checkinRequest,
    (n) => {
      if (n === lastRequest) return;
      lastRequest = n;
      if (!lastSelected || !clipsNow[lastSelected]?.checkin) return;
      startSequence(lastSelected, true, true); // straight to the fill, then the check-in
      if (ctx) draw(false);
    },
  );

  // ---------------------------------------------------------------- input
  let drag: {
    id: number; x: number; y: number; start: number; startPan: number; moved: boolean; paged: boolean; samples: { t: number; y: number }[];
  } | null = null;
  const onDown = (e: PointerEvent) => {
    if (drag) return;
    cancelAnimationFrame(anim);
    slide = 0; fade = 1;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: scroll, startPan: pan, moved: false, paged: false, samples: [{ t: performance.now(), y: e.clientY }] };
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 6) { drag.moved = true; pinned = null; }
    if (!drag.moved) return;
    const raw = drag.start - dy;
    scroll = clamp(raw);
    pan = clampPan(drag.startPan + dx); // sideways, it stays where you leave it
    // past the end: stretch a little, and holding there turns the page
    const over = raw > maxScroll ? raw - maxScroll : raw < 0 ? raw : 0;
    stretch = Math.sign(over) * Math.min(48, Math.abs(over) * 0.35);
    if (!drag.paged) setPull(over > 0 ? 1 : over < 0 ? -1 : 0, Math.abs(over));
    const now = performance.now();
    drag.samples.push({ t: now, y: e.clientY });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 100) drag.samples.shift();
    draw();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    setPull(0, 0);
    if (stretch) { const s0 = stretch; animate(220, (t) => { stretch = s0 * (1 - t); }); }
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
    const raw = scroll + e.deltaY * k;
    scroll = clamp(raw);
    pan = clampPan(pan - e.deltaX * k); // trackpads scroll sideways too
    // keep scrolling past the end = change page
    const over = raw > maxScroll ? raw - maxScroll : raw < 0 ? raw : 0;
    if (over && Math.sign(over) === Math.sign(wheelPull || over)) wheelPull += over;
    else wheelPull = 0;
    clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => { wheelPull = 0; pull = null; draw(false); }, 350);
    const dir = wheelPull > 0 ? 1 : -1;
    if (wheelPull && canPage(dir)) {
      pull = { dir, since: 0, progress: Math.min(1, Math.abs(wheelPull) / WHEEL_PULL) };
      if (pull.progress >= 1) { clearTimeout(wheelTimer); turnPage(dir); return; }
    }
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
      cancelAnimationFrame(pullFrame);
      cancelAnimationFrame(videoFrame);
      cancelAnimationFrame(seqFrame);
      clearTimeout(wheelTimer);
      video.pause();
      video.removeAttribute('src');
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
