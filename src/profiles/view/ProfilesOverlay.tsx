import { Component, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { posts } from '../../posts/posts-store';
import { PROFILE_ZONES } from '../../app/config';
import { zones, openZone, myKey, zoneActions } from '../zones/zones-store';
import { members, myMemberIn } from '../members/members-store';
import { peopleInZone } from '../people';
import { avatar, username } from '../../identity/profile';
import { Face } from './Face';
import { AppleWatchGrid } from './AppleWatchGrid';
import { Pager } from './Pager';
import { ProfileSheet } from './ProfileSheet';
import './profiles.css';

// Full-screen profiles view for a profile zone (the look of proximity-profiles-solid):
// top bar (Live at …, dynamic island, page label), the Apple Watch grid (13 per page, scroll
// down), page buttons, and the compact profile sheet at the bottom.
// It grows out of the spot you tapped on the map and shrinks back into it when closed.

type Phase = 'closed' | 'enter' | 'open' | 'closing';
type Shown = { id: string; from: { x: number; y: number } };
const HISTORY_MARK = 'geofence-profiles';
const PER_PAGE = PROFILE_ZONES.PER_PAGE;

export const ProfilesOverlay: Component = () => {
  const [phase, setPhase] = createSignal<Phase>('closed');
  // what's on screen; stays while the closing animation plays
  const [shown, setShownSignal] = createSignal<Shown | null>(null);
  let showing = false; // plain copy of `shown` for the effect below (effects act on values, not reads)
  const setShown = (v: Shown | null) => { showing = !!v; setShownSignal(v); };
  const [page, setPage] = createSignal(0);
  const [pageDir, setPageDir] = createSignal(0);
  // the face the user moved to the middle, and who was first then (so it resets when you join)
  const [picked, setPicked] = createSignal<{ key: string | null; first: string | null } | null>(null);
  let root: HTMLDivElement | undefined;
  let closeTimer = 0;

  const zone = createMemo(() => {
    const s = shown();
    return s ? zones.find((z) => z.id === s.id) ?? null : null;
  });
  const people = createMemo(() => {
    const z = zone();
    return z ? peopleInZone(z, posts, members, myKey()) : [];
  });
  const pages = createMemo(() => Math.max(1, Math.ceil(people().length / PER_PAGE)));
  const pagePeople = createMemo(() => people().slice(page() * PER_PAGE, page() * PER_PAGE + PER_PAGE));
  // "Page 1 of 2 · 13 per page · 1–13 of 26 people"
  const pageLabel = createMemo(() => {
    const n = people().length;
    if (n === 0) return '13 per page';
    const from = page() * PER_PAGE + 1, to = Math.min(n, from + PER_PAGE - 1);
    return `Page ${page() + 1} of ${pages()} · ${PER_PAGE} per page · ${from}–${to} of ${n} ${n === 1 ? 'person' : 'people'}`;
  });
  // selected profile: the one the user picked if it's still on this page, otherwise the first one
  const selected = createMemo(() => {
    const list = pagePeople();
    const p = picked();
    const first = list[0]?.key ?? null;
    return p && p.first === first && list.some((x) => x.key === p.key) ? p.key : first;
  });
  const person = createMemo(() => people().find((p) => p.key === selected()) ?? null);
  const joined = createMemo(() => {
    const z = zone();
    members.length; // re-check when members change
    return !!z && !!myMemberIn(z.id, myKey());
  });

  const goPage = (next: number) => {
    const n = Math.max(0, Math.min(pages() - 1, next));
    if (n === page()) return;
    setPageDir(n > page() ? 1 : -1);
    setPage(n);
  };

  const finishClose = () => {
    clearTimeout(closeTimer);
    setShown(null);
    setPicked(null);
    setPhase('closed');
  };

  // open / close when the store says so
  createEffect(
    () => openZone(),
    (oz) => {
      if (oz) {
        clearTimeout(closeTimer);
        setShown(oz);
        setPicked(null);
        setPage(0);
        setPageDir(0);
        setPhase('enter');
        // two frames: the browser paints the small circle first, then animates it open
        requestAnimationFrame(() => requestAnimationFrame(() => setPhase('open')));
        if (history.state?.[HISTORY_MARK] !== true) history.pushState({ [HISTORY_MARK]: true }, '');
      } else if (showing) {
        setPhase('closing');
        closeTimer = window.setTimeout(finishClose, 700); // in case transitionend never fires
      }
    },
  );

  // fewer people than before (someone left): stay on a page that exists
  createEffect(
    () => (page() > pages() - 1 ? pages() - 1 : -1),
    (last) => { if (last >= 0) { setPageDir(-1); setPage(last); } },
  );

  // Map button, Esc and the phone's back button all close it (and keep browser history tidy)
  const requestClose = () => {
    if (history.state?.[HISTORY_MARK] === true) history.back(); // popstate below closes it
    else zoneActions.close();
  };

  onSettled(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement;
    const onPop = () => { if (openZone()) zoneActions.close(); };
    const onKey = (e: KeyboardEvent) => {
      if (!openZone()) return;
      if (e.key === 'Escape') requestClose();
      else if (e.key === 'ArrowRight' && !typing(e.target)) goPage(page() + 1);
      else if (e.key === 'ArrowLeft' && !typing(e.target)) goPage(page() - 1);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(closeTimer);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  });

  return (
    <Show when={shown()}>
      {(s) => (
        <div
          class={['profiles-overlay', { 'is-open': phase() === 'open', 'is-closing': phase() === 'closing' }]}
          ref={(el) => (root = el)}
          style={{
            '--x': `${s().from.x}px`,
            '--y': `${s().from.y}px`,
            // just big enough to cover the farthest corner, so the whole grow is visible
            '--r': `${Math.ceil(Math.hypot(
              Math.max(s().from.x, window.innerWidth - s().from.x),
              Math.max(s().from.y, window.innerHeight - s().from.y),
            )) + 2}px`,
          }}
          role="dialog"
          aria-modal="true"
          aria-label={zone()?.name ?? 'Profiles'}
          onTransitionEnd={(e) => { if (e.target === root && phase() === 'closing') finishClose(); }}
        >
          <div class="profiles-content">
            <header class="profiles-top">
              <div class="profiles-top-row">
                <button class="profiles-back" onClick={requestClose} aria-label="Back to the map">
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                    <path fill="currentColor" d="M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z" />
                  </svg>
                  Map
                </button>
                <div class="profiles-place">Live at {zone()?.name ?? 'this zone'}</div>
                {/* dynamic island: you · really close to · them */}
                <div class="sheet-island">
                  <Face person={{ key: myKey() || 'me', name: username(), avatar: avatar() }} class="island-face" />
                  <span class="island-text">
                    {person() && person()!.key !== myKey() ? 'really close to' : `${people().length} here`}
                  </span>
                  <Show when={person() && person()!.key !== myKey() ? person() : null}>
                    {(p) => <Face person={p()} class="island-face" />}
                  </Show>
                </div>
              </div>
              <div class="profiles-page-label" aria-live="polite">{pageLabel()}</div>
            </header>

            <div class="profiles-grid-area">
              <Show
                when={people().length > 0}
                fallback={
                  <div class="profiles-empty">
                    <div class="profiles-empty-ring" />
                    <div class="profiles-empty-text">No one here yet</div>
                  </div>
                }
              >
                <AppleWatchGrid
                  people={pagePeople()}
                  myKey={myKey()}
                  page={page()}
                  pageDir={pageDir()}
                  onSelect={(key) => setPicked({ key, first: pagePeople()[0]?.key ?? null })}
                />
              </Show>
            </div>

            <Pager page={page()} pages={pages()} onPage={goPage} />

            <ProfileSheet
              zoneId={zone()?.id ?? ''}
              zoneName={zone()?.name ?? 'this zone'}
              person={person()}
              myKey={myKey()}
              joined={joined()}
            />
          </div>
        </div>
      )}
    </Show>
  );
};
