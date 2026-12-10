// The profile box at the bottom (400 x 260): a quiet zone-name bar, the notification
// (dynamic island), the selected profile + Followings / Messages, Tip / Pulse / Reveal /
// Follow, then Join / Leave / Edit / Check in. Paid users get the white look.
// Free users who got tips see "Sign in with Google to get paid" (receiving is free).
// It grows taller for the Welcome screen, sign-up and editing, then shrinks back.

import { Component, For, Match, Show, Switch, createSignal } from 'solid-js';
import type { ZonePerson } from '../people';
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

const SOON = [
  { emoji: '❤️', label: 'Pulse', cost: '$1' },
  { emoji: '📸', label: 'Reveal', cost: '$5' },
  { emoji: '+', label: 'Follow', cost: '' },
];

export const ProfileSheet: Component<{
  zoneId: string;
  zoneName: string;
  count: number;
  person: ZonePerson | null;
  myKey: string;
  joined: boolean;
  onWatchCheckin: () => void;
}> = (props) => {
  // first visit: the original Welcome screen; signed-up people go straight to the zone
  const [mode, setMode] = createSignal<'welcome' | 'view' | 'signup' | 'edit'>(() => (signedUp() ? 'view' : 'welcome'));
  const [busy, setBusy] = createSignal(false);
  const [tipping, setTipping] = createSignal<ZonePerson | null>(null);
  const [recording, setRecording] = createSignal(false);
  const isMe = () => !!props.person && props.person.key === props.myKey;
  const other = () => (props.person && !isMe() ? props.person : null);
  const checkin = () => (props.person ? clips()[props.person.key]?.checkin ?? null : null);
  // free user with tips waiting: they get paid once they sign in with Google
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
  const tip = () => {
    const p = other();
    if (!p) return;
    if (!isPaid()) return paidActions.openLogin(); // tipping needs the paid login
    setTipping(p);
  };

  return (
    <div class={['sheet', { tall: mode() !== 'view' }]}>
      <div class="sheet-scroll">
        {/* the zone's name, quietly, on top in every mode */}
        <div class="sheet-zone">
          <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
            <path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" />
          </svg>
          <span class="sheet-zone-name">{props.zoneName}</span>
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
            {/* someone tipped you: free users get paid by signing in with Google (free) */}
            <Show when={waiting() > 0}>
              <div class="sheet-payout">
                <span>💸 You got {formatPrice(waiting())} in tips. Sign in with Google to get paid; it's free.</span>
                <button class="sheet-btn primary" onClick={() => tipActions.linkGoogleForPayout()}>Sign in with Google</button>
              </div>
            </Show>

            {/* notification (dynamic island): you · really close to · them */}
            <div class="sheet-island">
              <Face person={{ key: props.myKey || 'me', name: username(), avatar: avatar() }} class={['island-face', { paid: isPaid() }]} />
              <span class="island-text">{other() ? 'really close to' : `${props.count} here`}</span>
              <Show when={other()}>
                {(p) => <Face person={p()} class={['island-face', { paid: p().paid }]} />}
              </Show>
            </div>

            {/* who is selected + Followings / Messages */}
            <div class={['sheet-row', { paid: !!props.person?.paid }]}>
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
                    <Face person={p()} class={['sheet-avatar', { paid: p().paid, checked: !!checkin() }]} />
                    <div class="sheet-card-text">
                      <div class="sheet-card-name">
                        <span class="sheet-name">{p().name}</span>
                        <Show when={p().paid}><PaidBadge test /></Show>
                        <Show when={isMe()}><span class="sheet-you">You</span></Show>
                      </div>
                      <Show
                        when={checkin()}
                        fallback={
                          <div class="sheet-card-bio">
                            {p().bio || (p().joined ? 'No bio yet' : `${p().posts.length} ${p().posts.length === 1 ? 'post' : 'posts'} here`)}
                          </div>
                        }
                      >
                        {(c) => (
                          <button class="sheet-checkin" onClick={() => props.onWatchCheckin()} title="Watch the check-in">
                            ● Checked in today · {agoText(Date.now() - c().createdAt)} <span class="sheet-checkin-play">▶</span>
                          </button>
                        )}
                      </Show>
                    </div>
                  </>
                )}
              </Show>
              <div class="sheet-nav">
                <button class="sheet-nav-btn" disabled title="Coming with the server">Followings</button>
                <button class="sheet-nav-btn" disabled title="Coming with the server">Messages</button>
              </div>
            </div>

            <div class="sheet-actions">
              <button
                class="sheet-action"
                onClick={tip}
                disabled={!other()}
                title={!other() ? 'Pick someone else to tip' : isPaid() ? 'Send a tip (test)' : 'Tipping needs the paid login'}
              >
                <span class="sheet-emoji">💸</span>
                <span>Tip</span>
              </button>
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

            <div class="sheet-join">
              <Switch>
                <Match when={!signedUp()}>
                  <button class="sheet-btn primary wide" onClick={() => setMode('signup')}>Add your profile</button>
                </Match>
                <Match when={!props.joined}>
                  <button class="sheet-btn primary" onClick={join} disabled={busy()}>Join zone</button>
                  <button class="sheet-btn" onClick={() => setMode('edit')}>Edit profile</button>
                </Match>
                <Match when={props.joined}>
                  <button class="sheet-btn" onClick={leave} disabled={busy()}>Leave zone</button>
                  <button class="sheet-btn" onClick={() => setMode('edit')}>Edit profile</button>
                  <button class="sheet-btn primary" onClick={() => setRecording(true)} title="A 3-second clip that shows you're here today">
                    Check in
                  </button>
                </Match>
              </Switch>
            </div>
          </Match>
        </Switch>
      </div>

      <Show when={tipping()}>
        {(p) => <TipDialog to={p()} myKey={props.myKey} onClose={() => setTipping(null)} />}
      </Show>
      <Show when={recording()}>
        <ClipRecorder kind="checkin" onClose={() => setRecording(false)} />
      </Show>
    </div>
  );
};
