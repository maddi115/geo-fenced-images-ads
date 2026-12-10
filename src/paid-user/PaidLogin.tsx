// "Paid login": the button (on the map and on the profile zone page) and the popup with
// the disclaimer. PLACEHOLDER: "Sign in with Google" pretends and makes a TEST account.
// This is separate from the free profile (name, photo, bio).

import { Component, Show } from 'solid-js';
import { PAID } from '../app/config';
import { account, loginOpen, notice, now, hoursLeft, paidActions } from './paid-store';
import { memberActions } from '../profiles/members/members-store';
import { googleEnabled, renderGoogleButton } from '../identity/google';
import { PaidBadge } from './PaidBadge';
import './paid-user.css';

/** joined profiles carry the paid flag, so re-sign after signing in or out */
const refreshProfile = () => { memberActions.refreshMine().catch(() => {}); };

export const PaidLoginButton: Component<{ theme: 'light' | 'dark' }> = (props) => {
  const left = () => { const a = account(); return a ? hoursLeft(a, now()) : null; };
  return (
    <button
      class={['paid-login-btn', props.theme, { signed: !!account() }]}
      onClick={() => paidActions.openLogin()}
      title={account() ? 'Your paid account' : 'Paid account: for buying ads and services'}
    >
      <Show when={account()} fallback={<>Paid login</>}>
        ★ Paid · TEST
        <Show when={left() !== null}><span class="paid-login-left">{left()}h</span></Show>
      </Show>
    </button>
  );
};

export const PaidLoginPopup: Component = () => {
  const signedIn = async (name?: string, picture?: string | null) => {
    if (await paidActions.signIn({ name, picture })) refreshProfile();
  };
  const googleButton = (el: HTMLDivElement) => {
    renderGoogleButton(el, (p) => signedIn(p.name, p.picture)).catch(() => {});
  };

  return (
    <Show when={loginOpen()}>
      <div class="paid-backdrop" onClick={() => paidActions.closeLogin()}>
        <div class="paid-modal" role="dialog" aria-modal="true" aria-label="Paid account" onClick={(e) => e.stopPropagation()}>
          <div class="paid-title">Paid account <span class="paid-badge-test">TEST</span></div>

          <Show when={notice()}>
            <div class="paid-notice">{notice()}</div>
          </Show>

          <Show
            when={account()}
            fallback={
              <>
                <ul class="paid-rules">
                  <li>To use this you need to <b>pay or buy an ad</b>.</li>
                  <li>It's mostly for <b>buying things</b>: ads, custom icons, zone images, Pulse, Reveal and memberships.</li>
                  <li>This is a <b>separate login</b> from your free profile.</li>
                </ul>
                <div class="paid-warning">
                  ⚠️ If you don't buy an ad, a membership or any service within <b>{PAID.DELETE_AFTER_HOURS} hours</b>,
                  your paid profile is <b>deleted</b>.
                </div>
                <Show
                  when={googleEnabled}
                  fallback={
                    <button class="paid-google" onClick={() => signedIn()}>
                      <span class="paid-g">G</span> Sign in with Google <span class="paid-muted">(test)</span>
                    </button>
                  }
                >
                  <div class="paid-google-real" ref={googleButton} />
                </Show>
                <div class="paid-small">Placeholder: no real Google sign-in yet, nothing is sent anywhere.</div>
                <button class="paid-secondary" onClick={() => paidActions.closeLogin()}>Not now</button>
              </>
            }
          >
            {(a) => (
              <>
                <div class="paid-account">
                  <div class="paid-face">
                    <Show when={a().picture} fallback={<span>{a().name.charAt(0).toUpperCase()}</span>}>
                      {(src) => <img src={src()} alt="" />}
                    </Show>
                  </div>
                  <div class="paid-account-text">
                    <div class="paid-account-name">{a().name} <PaidBadge test={a().test} /></div>
                    <div class="paid-muted">{a().email}</div>
                  </div>
                </div>
                <Show
                  when={hoursLeft(a(), now()) !== null}
                  fallback={<div class="paid-kept">✓ Kept: you bought something.</div>}
                >
                  <div class="paid-warning">
                    Deleted in <b>{hoursLeft(a(), now())} h</b> unless you buy an ad, a membership or any service.
                  </div>
                </Show>
                <div class="paid-buttons">
                  <button class="paid-secondary" onClick={() => { paidActions.signOut(); refreshProfile(); }}>Sign out</button>
                  <button class="paid-primary" onClick={() => paidActions.closeLogin()}>Done</button>
                </div>
              </>
            )}
          </Show>
        </div>
      </div>
    </Show>
  );
};
