import { Component, For, Match, Show, Switch, createSignal } from 'solid-js';
import type { ZonePerson } from '../../../use-cases/profiles/people';
import { memberActions } from '../../../use-cases/profiles/members-store';
import { avatar, signedUp, username } from '../../../infrastructure/identity/profile';
import { pastelFor } from './look';
import { ProfileForm } from './ProfileForm';
import { SignUp } from './SignUp';

// The bottom sheet from proximity-profiles-solid: the Welcome screen (until you sign up),
// then "Live at …", the selected profile, the dynamic island, Followings / Messages,
// the action buttons, plus Join / Leave / Edit.

const ACTIONS = [
  { emoji: '❤️', label: 'Pulse', cost: '$1' },
  { emoji: '📸', label: 'Reveal', cost: '$5' },
  { emoji: '👋', label: 'Slap', cost: 'Free' },
  { emoji: '+', label: 'Follow', cost: '' },
];

const Face: Component<{ person: { key: string; name: string; avatar: string | null }; class: string }> = (props) => (
  <div class={props.class} style={{ background: pastelFor(props.person.key) }}>
    <Show when={props.person.avatar} fallback={<span>{props.person.name.charAt(0).toUpperCase()}</span>}>
      {(src) => <img src={src()} alt="" />}
    </Show>
  </div>
);

export const ProfileSheet: Component<{
  zoneId: string;
  zoneName: string;
  count: number;
  person: ZonePerson | null;
  myKey: string;
  joined: boolean;
}> = (props) => {
  // first visit: the original Welcome screen; signed-up people go straight to the zone
  const [mode, setMode] = createSignal<'welcome' | 'view' | 'signup' | 'edit'>(() => (signedUp() ? 'view' : 'welcome'));
  const [busy, setBusy] = createSignal(false);
  const isMe = () => !!props.person && props.person.key === props.myKey;
  const me = () => ({ key: props.myKey || 'me', name: username(), avatar: avatar() });

  const join = async () => {
    setBusy(true);
    try { await memberActions.join(props.zoneId); } finally { setBusy(false); }
  };
  const leave = async () => {
    setBusy(true);
    try { await memberActions.leave(props.zoneId); } finally { setBusy(false); }
  };

  return (
    <div class="sheet">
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
            <div class="sheet-location">
              Live at {props.zoneName} · {props.count} {props.count === 1 ? 'person' : 'people'}
            </div>

            <div class="sheet-nav">
              <button class="sheet-nav-btn" disabled title="Coming with the server">Followings</button>
              <button class="sheet-nav-btn" disabled title="Coming with the server">Messages</button>
            </div>

            <div class="sheet-top">
              <Show
                when={props.person}
                fallback={
                  <div class="sheet-card">
                    <div class="sheet-card-text">
                      <div class="sheet-card-name">No one here yet</div>
                      <div class="sheet-card-bio">Be the first: add your profile.</div>
                    </div>
                  </div>
                }
              >
                {(p) => (
                  <div class="sheet-card">
                    <Face person={p()} class="sheet-avatar" />
                    <div class="sheet-card-text">
                      <div class="sheet-card-name">
                        {p().name}
                        <Show when={isMe()}><span class="sheet-you">You</span></Show>
                      </div>
                      <div class="sheet-card-bio">
                        {p().bio || (p().joined ? 'No bio yet' : `${p().posts.length} ${p().posts.length === 1 ? 'post' : 'posts'} here`)}
                      </div>
                    </div>
                  </div>
                )}
              </Show>

              {/* dynamic island: you · really close to · them */}
              <div class="sheet-island">
                <Face person={me()} class="island-face" />
                <span class="island-text">{props.person && !isMe() ? 'really close to' : `${props.count} here`}</span>
                <Show when={props.person && !isMe() ? props.person : null}>
                  {(p) => <Face person={p()} class="island-face" />}
                </Show>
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
