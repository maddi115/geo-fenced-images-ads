import { Component, Show, createEffect, createMemo, createSignal, onSettled, untrack } from 'solid-js';
import { posts } from '../../posts/posts-store';
import { PROFILE_ZONES } from '../../app/config';
import { zones, openZone, myKey, zoneActions } from '../zones/zones-store';
import { members, myMemberIn } from '../members/members-store';
import { peopleInZone } from '../people';
import { AppleWatchGrid } from './AppleWatchGrid';
import { Pager } from './Pager';
import { hereNow } from '../../p2p/presence';
import { ProfileSheet } from './ProfileSheet';
import type { ClipStage } from './AppleWatchGrid';
import { clips } from '../clips/clips-store';
import { follows } from '../social/social-store';
import './profiles.css';

// Full-screen profiles view for a profile zone (the look of proximity-profiles-solid):
// the Apple Watch grid (13 per page, scroll down; pull and hold at the ends to change page),
// one quiet line with the page numbers and the count, and the box at the bottom, which holds
// everything else (‹ Map, your photo → Upload, the selected person, one main button).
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
  const [checkinRequest, setCheckinRequest] = createSignal(0);
  const [jumpTo, setJumpTo] = createSignal<{ key: string; n: number } | null>(null);
  // what the selected face is playing right now (the box line follows it)
  const [clipStage, setClipStage] = createSignal<{ key: string | null; stage: ClipStage }>({ key: null, stage: 'idle' });
  const following = createMemo(() => follows().map((f) => f.who));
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
        setClipStage({ key: null, stage: 'idle' });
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
  // (reads only the page count, so writing the page doesn't make it run again)
  createEffect(
    () => pages(),
    (n) => { if (untrack(page) > n - 1) { setPageDir(-1); setPage(n - 1); } },
  );

  /** from the Following / Messages lists: go to that person (their page, then select them) */
  const jump = (key: string) => {
    const i = people().findIndex((p) => p.key === key);
    if (i < 0) return false; // not in this zone
    const target = Math.floor(i / PER_PAGE);
    const n = (jumpTo()?.n ?? 0) + 1;
    if (target !== page()) {
      goPage(target);
      window.setTimeout(() => setJumpTo({ key, n }), 450); // after the page slides in
    } else setJumpTo({ key, n });
    setPicked({ key, first: people()[target * PER_PAGE]?.key ?? null });
    return true;
  };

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
                  pages={pages()}
                  clips={clips()}
                  checkinRequest={checkinRequest()}
                  following={following()}
                  jumpTo={jumpTo()}
                  onSelect={(key) => setPicked({ key, first: pagePeople()[0]?.key ?? null })}
                  onPage={goPage}
                  onStage={(key, stage) => setClipStage({ key, stage })}
                />
              </Show>
            </div>

            <Pager page={page()} pages={pages()} count={people().length} here={hereNow(zone()?.id ?? '', myKey()).length} onPage={goPage} />

            <ProfileSheet
              zoneId={zone()?.id ?? ''}
              zoneName={zone()?.name ?? 'this zone'}
              count={people().length}
              person={person()}
              myKey={myKey()}
              joined={joined()}
              onBack={requestClose}
              playing={clipStage().key === person()?.key ? clipStage().stage : 'idle'}
              onJump={jump}
              onWatchCheckin={() => setCheckinRequest(checkinRequest() + 1)}
            />
          </div>
        </div>
      )}
    </Show>
  );
};
