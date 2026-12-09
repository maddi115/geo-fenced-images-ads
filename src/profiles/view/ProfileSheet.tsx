// The compact profile sheet at the bottom (400 x 200): the selected profile, Followings /
// Messages, Pulse / Reveal / Follow (greyed out until payments + the server), Join / Leave / Edit.
// It grows taller for the Welcome screen, sign-up and editing, then shrinks back.

import { Component, For, Match, Show, Switch, createSignal } from 'solid-js';
import type { ZonePerson } from '../people';
import { memberActions } from '../members/members-store';
import { signedUp } from '../../identity/profile';
import { Face } from './Face';
import { ProfileForm } from './ProfileForm';
import { SignUp } from './SignUp';

const ACTIONS = [
  { emoji: '❤️', label: 'Pulse', cost: '$1' },
  { emoji: '📸', label: 'Reveal', cost: '$5' },
  { emoji: '+', label: 'Follow', cost: '' },
];

export const ProfileSheet: Component<{
  zoneId: string;
  zoneName: string;
  person: ZonePerson | null;
  myKey: string;
  joined: boolean;
}> = (props) => {
  // first visit: the original Welcome screen; signed-up people go straight to the zone
  const [mode, setMode] = createSignal<'welcome' | 'view' | 'signup' | 'edit'>(() => (signedUp() ? 'view' : 'welcome'));
  const [busy, setBusy] = createSignal(false);
  const isMe = () => !!props.person && props.person.key === props.myKey;

  const join = async () => {
    setBusy(true);
    try { await memberActions.join(props.zoneId); } finally { setBusy(false); }
  };
  const leave = async () => {
    setBusy(true);
    try { await memberActions.leave(props.zoneId); } finally { setBusy(false); }
  };

  return (
    <div class={['sheet', { tall: mode() !== 'view' }]}>
      <div class="sheet-scroll">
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
            {/* who is selected + Followings / Messages */}
            <div class="sheet-row">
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
                    <Face person={p()} class="sheet-avatar" />
                    <div class="sheet-card-text">
                      <div class="sheet-card-name">
                        <span class="sheet-name">{p().name}</span>
                        <Show when={isMe()}><span class="sheet-you">You</span></Show>
                      </div>
                      <div class="sheet-card-bio">
                        {p().bio || (p().joined ? 'No bio yet' : `${p().posts.length} ${p().posts.length === 1 ? 'post' : 'posts'} here`)}
                      </div>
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
              <For each={ACTIONS}>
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
                </Match>
              </Switch>
            </div>
          </Match>
        </Switch>
      </div>
    </div>
  );
};
