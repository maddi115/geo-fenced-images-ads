// The box at the bottom of a profile zone. Everything lives here, nothing on top:
//   ‹ Map · zone name · 💬 Messages, Following
//   the notification ("26 here", "Ana poked you · Poke back", or tips waiting)
//   the selected person (no card): face, name, bio or "Checked in today ▶"; tap yourself = Upload
//   the actions: Message · Poke · Follow · Tip for someone else; Join / Upload for you
// Pulse and Reveal are hidden until payments + the server make them work
// (PROFILE_ZONES.SHOW_COMING_SOON in app/config.ts shows them greyed out).
// It grows taller for the Welcome screen, sign-up and editing, then shrinks back.

import { Component, For, Match, Show, Switch, createSignal } from 'solid-js';
import { PROFILE_ZONES } from '../../app/config';
import type { ZonePerson } from '../people';
import type { ClipKind } from '../clips/clip-types';
import type { ClipStage } from './AppleWatchGrid';
import { memberActions } from '../members/members-store';
import { avatar, signedUp, username } from '../../identity/profile';
import { isPaid, paidActions } from '../../paid-user/paid-store';
import { PaidBadge } from '../../paid-user/PaidBadge';
import { tips, tipsTo, totalCents, payoutLinked, tipActions } from '../../payments/tips-store';
import { formatPrice } from '../../payments/checkout';
import { clips } from '../clips/clips-store';
import { agoText } from '../clips/clip-types';
import { ClipRecorder } from '../clips/ClipRecorder';
import { Face } from './Face';
import { ProfileForm } from './ProfileForm';
import { SignUp } from './SignUp';
import { TipDialog } from './TipDialog';
import { MeSheet } from './MeSheet';
import { ChatPanel } from '../social/ChatPanel';
import { PeopleList } from '../social/PeopleList';
import {
  acknowledged, conversations, follows, isFollowing, myPokeTo, pokeFrom, socialActions, unansweredPoke, type Contact,
} from '../social/social-store';

const SOON = [
  { emoji: '❤️', label: 'Pulse', cost: '$1' },
  { emoji: '📸', label: 'Reveal', cost: '$5' },
];

export const ProfileSheet: Component<{
  zoneId: string;
  zoneName: string;
  count: number;
  person: ZonePerson | null;
  myKey: string;
  joined: boolean;
  onBack: () => void;
  /** what the selected person's face is playing */
  playing: ClipStage;
  onJump: (key: string) => boolean;
  onWatchCheckin: () => void;
}> = (props) => {
  // first visit: the original Welcome screen; signed-up people go straight to the zone
  const [mode, setMode] = createSignal<'welcome' | 'view' | 'signup' | 'edit'>(() => (signedUp() ? 'view' : 'welcome'));
  const [busy, setBusy] = createSignal(false);
  const [tipping, setTipping] = createSignal<ZonePerson | null>(null);
  const [meOpen, setMeOpen] = createSignal(false);
  const [recording, setRecording] = createSignal<ClipKind | null>(null);
  const [chat, setChat] = createSignal<Contact | null>(null);
  const [list, setList] = createSignal<'messages' | 'following' | null>(null);
  const isMe = () => !!props.person && props.person.key === props.myKey;
  const other = () => (props.person && !isMe() ? props.person : null);
  const checkin = () => (props.person ? clips()[props.person.key]?.checkin ?? null : null);
  // free user with tips waiting: they get paid once they sign in with Google (free)
  const waiting = () => {
    tips(); // re-check when tips change
    return isPaid() || payoutLinked() ? 0 : totalCents(tipsTo(props.myKey));
  };

  const join = async () => {
    setBusy(true);
    try { await memberActions.join(props.zoneId); } finally { setBusy(false); }
  };
  const leave = async () => {
    setBusy(true);
    try { await memberActions.leave(props.zoneId); } finally { setBusy(false); }
  };
  const tip = (p: ZonePerson) => {
    if (!isPaid()) return paidActions.openLogin(); // tipping needs the paid login
    setTipping(p);
  };
  /** your face / Upload button: "Upload" (or sign up first) */
  const openMe = () => (signedUp() ? setMeOpen(true) : setMode('signup'));
  const contact = (p: ZonePerson): Contact => ({ key: p.key, name: p.name, avatar: p.avatar });
  const myName = () => username();
  // someone poked me and I haven't poked back
  const poked = () => unansweredPoke(props.myKey);
  const pokeLabel = (p: ZonePerson) => {
    if (acknowledged(props.myKey, p.key) && myPokeTo(props.myKey, p.key)!.at >= (pokeFrom(p.key, props.myKey)?.at ?? 0)) return '👋 Poked';
    return pokeFrom(p.key, props.myKey) ? '👋 Poke back' : '👋 Poke';
  };

  return (
    <div class={['sheet', { tall: mode() !== 'view' }]}>
      <div class="sheet-scroll">
        {/* ‹ Map · zone name · Messages, Following */}
        <div class="sheet-head">
          <button class="sheet-back" onClick={props.onBack} aria-label="Back to the map">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path fill="currentColor" d="M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z" />
            </svg>
            Map
          </button>
          <span class="sheet-zone-name">{props.zoneName}</span>
          <div class="sheet-links">
            <button class="sheet-link" onClick={() => setList('messages')} title="Messages" aria-label="Messages">
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M4 5h16v11H9l-5 4z" />
              </svg>
              <Show when={conversations(props.myKey).length}><span class="sheet-link-count">{conversations(props.myKey).length}</span></Show>
            </button>
            <button class="sheet-link" onClick={() => setList('following')} title="Following" aria-label="Following">
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                <circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8" />
                <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M3.5 19c.8-3.2 3-5 5.5-5s4.7 1.8 5.5 5M16 10.5l2 2 3.5-4" />
              </svg>
              <Show when={follows().length}><span class="sheet-link-count">{follows().length}</span></Show>
            </button>
          </div>
        </div>

        <Switch>
          <Match when={mode() === 'welcome'}>
            <div class="welcome">
              <h1 class="welcome-title">Welcome</h1>
              <p class="welcome-text">Placebook is a local directory that connects people through shared physical spaces.</p>
              <div class="welcome-badge">
                You are entering <span class="welcome-place">{props.zoneName}</span>.
              </div>
              <ul class="welcome-list">
                <li>See who is here</li>
                <li>Discover familiar faces</li>
                <li>Add your profile to this place</li>
              </ul>
              <button class="welcome-enter" onClick={() => setMode('signup')}>Enter</button>
            </div>
          </Match>
          <Match when={mode() === 'signup'}>
            <SignUp zoneId={props.zoneId} zoneName={props.zoneName} onDone={() => setMode('view')} onCancel={() => setMode('view')} />
          </Match>
          <Match when={mode() === 'edit'}>
            <div class="signup-title">Edit profile</div>
            <ProfileForm
              submitLabel="Save"
              onDone={async () => { await memberActions.refreshMine(); setMode('view'); }}
              onCancel={() => setMode('view')}
            />
          </Match>
          <Match when={mode() === 'view'}>
            {/* notification (dynamic island), or tips waiting for a free user */}
            <Show
              when={waiting() > 0}
              fallback={
                <Show
                  when={poked()}
                  fallback={
                <div class="sheet-island">
                  <Face person={{ key: props.myKey || 'me', name: username(), avatar: avatar() }} class={['island-face', { paid: isPaid() }]} />
                  <span class="island-text">{other() ? 'really close to' : `${props.count} here`}</span>
                  <Show when={other()}>
                    {(p) => <Face person={p()} class={['island-face', { paid: p().paid }]} />}
                  </Show>
                </div>
                  }
                >
                  {(pk) => (
                    <button
                      class="sheet-island notice"
                      onClick={() => socialActions.poke(props.myKey, myName(), { key: pk().from, name: pk().name, avatar: null })}
                      title="Poke them back"
                    >
                      👋 {pk().name.split('#')[0]} poked you · Poke back
                    </button>
                  )}
                </Show>
              }
            >
              <button class="sheet-island payout" onClick={() => tipActions.linkGoogleForPayout()} title="Getting paid is free">
                💸 {formatPrice(waiting())} waiting · Sign in with Google
              </button>
            </Show>

            {/* the selected person, no card (tap yourself to upload) */}
            <div
              class={['sheet-person', { mine: isMe() }]}
              onClick={() => { if (isMe()) openMe(); }}
            >
              <Show
                when={props.person}
                fallback={
                  <div class="sheet-card-text">
                    <div class="sheet-card-name">No one here yet</div>
                    <div class="sheet-card-bio">Be the first: add your profile.</div>
                  </div>
                }
              >
                {(p) => (
                  <>
                    <span class={['neon-ring', { on: !!checkin() }]}>
                      <Face person={p()} class={['sheet-avatar', { paid: p().paid }]} />
                    </span>
                    <div class="sheet-card-text">
                      <div class="sheet-card-name">
                        <span class="sheet-name">{p().name}</span>
                        <Show when={p().paid}><PaidBadge test /></Show>
                        <Show when={isMe()}><span class="sheet-you">You</span></Show>
                      </div>
                      <Show when={!isMe() && acknowledged(props.myKey, p().key)}>
                        <div class="sheet-ack">👋 You acknowledged each other</div>
                      </Show>
                      <Show
                        when={checkin()}
                        fallback={
                          <div class="sheet-card-bio">
                            {p().bio || (p().joined ? 'No bio yet' : `${p().posts.length} ${p().posts.length === 1 ? 'post' : 'posts'} here`)}
                          </div>
                        }
                      >
                        {(c) => (
                          <button
                            class="sheet-checkin"
                            onClick={(e) => { e.stopPropagation(); props.onWatchCheckin(); }}
                            title="Watch the check-in"
                          >
                            {props.playing === 'fill' || props.playing === 'checkin'
                              ? '● Checked in today · playing'
                              : props.playing === 'gap' || props.playing === 'preview'
                                ? <span class="sheet-preview-line">▶ Preview video · <u>replay check-in</u></span>
                                : <>● Checked in today · {agoText(Date.now() - c().createdAt)} <span class="sheet-checkin-play">▶</span></>}
                          </button>
                        )}
                      </Show>
                    </div>
                    <Show when={isMe()}><span class="sheet-row-hint">Upload ›</span></Show>
                  </>
                )}
              </Show>
            </div>

            <Show when={PROFILE_ZONES.SHOW_COMING_SOON}>
              <div class="sheet-actions">
                <For each={SOON}>
                  {(a) => (
                    <button class="sheet-action" disabled title="Coming with payments and the server">
                      <span class="sheet-emoji">{a.emoji}</span>
                      <span>{a.label}</span>
                      <Show when={a.cost}><span class="sheet-cost">{a.cost}</span></Show>
                      <span class="sheet-soon">soon</span>
                    </button>
                  )}
                </For>
              </div>
            </Show>

            {/* actions: for someone else Message · Poke · Follow · Tip; for you Join / Upload */}
            <Switch>
              <Match when={!signedUp()}>
                <div class="sheet-buttons">
                  <button class="sheet-btn primary wide" onClick={() => setMode('signup')}>Add your profile</button>
                </div>
              </Match>
              <Match when={other()}>
                {(p) => (
                  <div class="sheet-buttons four">
                    <button class="sheet-btn" onClick={() => setChat(contact(p()))}>💬 Message</button>
                    <button
                      class={['sheet-btn', { on: pokeLabel(p()) === '👋 Poked' }]}
                      onClick={() => socialActions.poke(props.myKey, myName(), contact(p()))}
                    >
                      {pokeLabel(p())}
                    </button>
                    <button
                      class={['sheet-btn', { on: isFollowing(p().key) }]}
                      onClick={() => (isFollowing(p().key) ? socialActions.unfollow(p().key) : socialActions.follow(contact(p())))}
                    >
                      {isFollowing(p().key) ? '✓ Following' : '+ Follow'}
                    </button>
                    <button class="sheet-btn primary" onClick={() => tip(p())}>💸 Tip</button>
                  </div>
                )}
              </Match>
              <Match when={!props.joined}>
                <div class="sheet-buttons">
                  <button class="sheet-btn primary" onClick={join} disabled={busy()}>Join zone</button>
                  <button class="sheet-btn" onClick={openMe}>⬆ Upload</button>
                </div>
              </Match>
              <Match when={props.joined}>
                <div class="sheet-buttons">
                  <button class="sheet-btn primary wide" onClick={openMe}>⬆ Upload</button>
                </div>
              </Match>
            </Switch>

          </Match>
        </Switch>
      </div>

      <Show when={meOpen()}>
        <MeSheet
          myKey={props.myKey}
          joined={props.joined}
          onPick={(kind) => setRecording(kind)}
          onEdit={() => setMode('edit')}
          onLeave={leave}
          onClose={() => setMeOpen(false)}
        />
      </Show>
      <Show when={chat()}>
        {(c) => <ChatPanel me={props.myKey} with={c()} paid={props.person?.key === c().key && !!props.person?.paid} onClose={() => setChat(null)} />}
      </Show>
      <Show when={list()}>
        {(k) => (
          <PeopleList kind={k()} me={props.myKey} onChat={(c) => setChat(c)} onJump={props.onJump} onClose={() => setList(null)} />
        )}
      </Show>
      <Show when={tipping()}>
        {(p) => <TipDialog to={p()} myKey={props.myKey} onClose={() => setTipping(null)} />}
      </Show>
      <Show when={recording()}>
        {(k) => <ClipRecorder kind={k()} onClose={() => setRecording(null)} />}
      </Show>
    </div>
  );
};
