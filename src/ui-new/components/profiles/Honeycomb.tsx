import { Component, For, Show, createEffect, createMemo, onSettled } from 'solid-js';
import type { ZonePerson } from '../../../use-cases/profiles/people';
import { avatarColor, shortName } from '../../../infrastructure/identity/profile';

// "Apple Watch" grid of profile circles: the circle nearest the middle is the biggest,
// circles shrink toward the edges. Layout and scale rule come from proximity-profiles-solid,
// rebuilt with plain HTML (no canvas loop): nothing runs until you scroll.

const R = 46;       // circle radius (css px)
const PAD = 12;     // space between circles
const FALLOFF = 230; // px from the middle where a circle reaches its smallest size
const MIN_SCALE = 0.35;

/** rows of 1, 3, 2, 3, 2... like a honeycomb (newest person on top) */
function honeycomb(count: number) {
  const spacing = R * 2 + PAD;
  const rowGap = spacing * 0.866;
  const out: { x: number; y: number }[] = [];
  for (let row = 0; out.length < count; row++) {
    const n = row === 0 ? 1 : row % 2 === 1 ? 3 : 2;
    for (let col = 0; col < n && out.length < count; col++) {
      out.push({ x: (col - (n - 1) / 2) * spacing, y: row * rowGap });
    }
  }
  return out;
}

export const Honeycomb: Component<{
  people: ZonePerson[];
  selected: string | null;
  myKey: string;
  onSelect: (key: string) => void;
}> = (props) => {
  let scroller!: HTMLDivElement;
  let inner!: HTMLDivElement;
  const bubbles: HTMLElement[] = [];
  let raf = 0;

  const layout = createMemo(() => {
    const pos = honeycomb(props.people.length);
    const xs = pos.map((p) => p.x), ys = pos.map((p) => p.y);
    const minX = Math.min(0, ...xs) - R, minY = Math.min(0, ...ys) - R;
    return {
      items: props.people.map((person, i) => ({ person, x: pos[i].x - minX, y: pos[i].y - minY })),
      w: Math.max(0, ...xs) + R - minX,
      h: Math.max(0, ...ys) + R - minY,
    };
  });

  // size the inner area so any circle can be scrolled to the middle
  const fit = () => {
    const L = layout();
    const padX = Math.max(0, scroller.clientWidth / 2 - R);
    const padY = Math.max(0, scroller.clientHeight / 2 - R);
    inner.style.width = `${L.w + padX * 2}px`;
    inner.style.height = `${L.h + padY * 2}px`;
    inner.style.setProperty('--pad-x', `${padX}px`);
    inner.style.setProperty('--pad-y', `${padY}px`);
  };

  // scale every circle by its distance from the middle of the screen
  const rescale = () => {
    raf = 0;
    const cx = scroller.scrollLeft + scroller.clientWidth / 2;
    const cy = scroller.scrollTop + scroller.clientHeight / 2;
    for (const el of bubbles.slice(0, layout().items.length)) {
      if (!el) continue;
      const x = el.offsetLeft, y = el.offsetTop;
      const d = Math.hypot(x - cx, y - cy);
      const s = Math.max(MIN_SCALE, 1 - d / FALLOFF);
      el.style.transform = `translate(-50%, -50%) scale(${s.toFixed(3)})`;
      el.style.setProperty('--label', s > 0.72 ? '1' : '0');
    }
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(rescale); };

  const centerOn = (index: number, smooth: boolean) => {
    const el = bubbles[index];
    if (!el) return;
    scroller.scrollTo({
      left: el.offsetLeft - scroller.clientWidth / 2,
      top: el.offsetTop - scroller.clientHeight / 2,
      behavior: smooth ? 'smooth' : 'auto',
    });
    schedule();
  };

  // mouse: drag to move around (touch and trackpads scroll on their own)
  let drag: { x: number; y: number; left: number; top: number; moved: boolean } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    scroller.scrollLeft = drag.left - dx;
    scroller.scrollTop = drag.top - dy;
  };
  const onPointerUp = () => { setTimeout(() => (drag = null)); };

  // more or fewer people: resize the area and rescale
  createEffect(() => layout().items.length, () => { fit(); schedule(); }, { defer: true });

  onSettled(() => {
    fit();
    centerOn(0, false);
    const onResize = () => { fit(); schedule(); };
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  });

  return (
    <div class="honeycomb" ref={scroller} onScroll={schedule} onPointerDown={onPointerDown}>
      <div class="honeycomb-inner" ref={inner}>
        <For each={layout().items}>
          {(item, i) => (
            <button
              class={['bubble', { selected: props.selected === item.person.key, me: item.person.key === props.myKey }]}
              ref={(el) => (bubbles[i()] = el)}
              style={{
                left: `calc(var(--pad-x, 0px) + ${item.x}px)`,
                top: `calc(var(--pad-y, 0px) + ${item.y}px)`,
                '--face': avatarColor(item.person.key),
              }}
              onClick={() => {
                if (drag?.moved) return;
                props.onSelect(item.person.key);
                centerOn(i(), true);
              }}
              aria-label={item.person.name}
            >
              <Show
                when={item.person.avatar}
                fallback={<span class="bubble-letter">{item.person.name.charAt(0).toUpperCase()}</span>}
              >
                {(src) => <img src={src()} alt="" draggable={false} />}
              </Show>
              <span class="bubble-name">{item.person.key === props.myKey ? 'You' : shortName(item.person.name)}</span>
            </button>
          )}
        </For>
      </div>
    </div>
  );
};
