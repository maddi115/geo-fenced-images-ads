import { Component, For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { posts } from '../../../use-cases/posts/posts-store';
import { LIFETIME_LABEL } from '../../../config-new/constants';
import { zones, openZone, myKey, zoneActions } from '../../../use-cases/profiles/zones-store';
import { peopleInZone } from '../../../use-cases/profiles/people';
import type { Post } from '../../../use-cases/posts/post-schemas';
import { avatarColor } from '../../../infrastructure/identity/profile';
import { Honeycomb } from './Honeycomb';
import './profiles.css';

// Full-screen profiles view for a profile zone. It grows out of the spot you tapped
// (a circle that opens to cover the whole screen) and shrinks back into it when closed.

type Phase = 'closed' | 'enter' | 'open' | 'closing';
const HISTORY_MARK = 'geofence-profiles';

const KIND_LABEL: Record<Post['kind'], string> = { pixel: 'Red pixel', icon: 'Custom icon', zone: 'Zone image' };

function timeAgo(t: number, now = Date.now()) {
  const min = Math.floor((now - t) / 60e3);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

export const ProfilesOverlay: Component = () => {
  const [phase, setPhase] = createSignal<Phase>('closed');
  // what's on screen; stays while the closing animation plays
  const [shown, setShownSignal] = createSignal<{ id: string; from: { x: number; y: number } } | null>(null);
  let showing = false; // plain copy of `shown` for the effect below (effects act on values, not reads)
  const setShown = (v: { id: string; from: { x: number; y: number } } | null) => { showing = !!v; setShownSignal(v); };
  const [selected, setSelected] = createSignal<string | null>(null);
  let root: HTMLDivElement | undefined;
  let closeTimer = 0;

  const zone = createMemo(() => {
    const s = shown();
    return s ? zones.find((z) => z.id === s.id) ?? null : null;
  });
  const people = createMemo(() => {
    const z = zone();
    return z ? peopleInZone(z, posts) : [];
  });
  const person = createMemo(() => people().find((p) => p.key === selected()) ?? null);

  const finishClose = () => {
    clearTimeout(closeTimer);
    setShown(null);
    setSelected(null);
    setPhase('closed');
  };

  // open / close when the store says so
  createEffect(
    () => openZone(),
    (oz) => {
      if (oz) {
        clearTimeout(closeTimer);
        setShown(oz);
        setSelected(null);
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

  // ✕, Esc and the phone's back button all close it (and keep browser history tidy)
  const requestClose = () => {
    if (history.state?.[HISTORY_MARK] === true) history.back(); // popstate below closes it
    else zoneActions.close();
  };

  onSettled(() => {
    const onPop = () => { if (openZone()) zoneActions.close(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !openZone()) return;
      if (selected()) setSelected(null);
      else requestClose();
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
            <header class="profiles-header">
              <button class="profiles-back" onClick={requestClose} aria-label="Back to the map">
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path fill="currentColor" d="M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z" />
                </svg>
                Map
              </button>
              <div class="profiles-title">
                <span class="profiles-live" />
                <span>{zone()?.name ?? 'Zone'}</span>
              </div>
              <div class="profiles-count">
                {people().length} {people().length === 1 ? 'person' : 'people'}
              </div>
            </header>

            <Show
              when={people().length > 0}
              fallback={
                <div class="profiles-empty">
                  <div class="profiles-empty-ring" />
                  <div class="profiles-empty-title">No one here yet</div>
                  <div class="profiles-empty-text">People show up here when they post inside this zone.</div>
                </div>
              }
            >
              <Honeycomb people={people()} selected={selected()} myKey={myKey()} onSelect={setSelected} />
              <div class="profiles-hint">Drag to look around · tap a face</div>
            </Show>

            <Show when={person()}>
              {(p) => (
                <div class="profile-sheet">
                  <button class="profile-sheet-close" onClick={() => setSelected(null)} aria-label="Close profile">✕</button>
                  <div class="profile-sheet-top">
                    <div class="profile-sheet-face" style={{ background: avatarColor(p().key) }}>
                      <Show when={p().avatar} fallback={<span>{p().name.charAt(0).toUpperCase()}</span>}>
                        {(src) => <img src={src()} alt="" />}
                      </Show>
                    </div>
                    <div>
                      <div class="profile-sheet-name">
                        {p().name}
                        <Show when={p().key === myKey()}><span class="profile-you">You</span></Show>
                      </div>
                      <div class="profile-sheet-meta">
                        {p().posts.length} {p().posts.length === 1 ? 'post' : 'posts'} here · last {timeAgo(p().latest)}
                      </div>
                    </div>
                  </div>
                  <ul class="profile-posts">
                    <For each={p().posts.slice(0, 5)}>
                      {(post) => (
                        <li>
                          <span class={['profile-post-kind', post.kind]} />
                          <span class="profile-post-text">{post.comment}</span>
                          <span class="profile-post-time">
                            {timeAgo(post.createdAt)} · {KIND_LABEL[post.kind]} ({LIFETIME_LABEL[post.kind]})
                          </span>
                        </li>
                      )}
                    </For>
                  </ul>
                </div>
              )}
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
};
