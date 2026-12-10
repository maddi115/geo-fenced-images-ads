// "Add your profile" (free): pick a name and photo, add a bio, then Join the zone.
// Google sign-in is only for the separate paid account (paid-user/), not for this.
import { Component, Show, createSignal } from 'solid-js';
import { markSignedUp } from '../../identity/profile';
import { memberActions } from '../members/members-store';
import { ProfileForm } from './ProfileForm';

export const SignUp: Component<{ zoneId: string; zoneName: string; onDone: () => void; onCancel: () => void }> = (props) => {
  const [step, setStep] = createSignal<'start' | 'form'>('start');
  const [note, setNote] = createSignal('');

  const join = async () => {
    markSignedUp();
    if (await memberActions.join(props.zoneId)) props.onDone();
    else setNote("This browser can't sign. Try an up-to-date Chrome, Safari or Firefox.");
  };

  return (
    <div class="signup">
      <Show
        when={step() === 'form'}
        fallback={
          <>
            <div class="signup-title">Add your profile to {props.zoneName}</div>
            <div class="signup-text">Free. People in this zone will see your photo, name and bio.</div>
            <div class="signup-account">
              ✓ A free account was made for you on this device. No email, no password. Your name, photo
              and posts are signed with it. Keep it safe with <b>Save my account</b> in the Me menu.
            </div>
            <button class="sheet-btn primary wide" onClick={() => setStep('form')}>Sign up (free)</button>
            <button class="sheet-btn wide" onClick={props.onCancel}>Not now</button>
          </>
        }
      >
        <ProfileForm submitLabel={`Join ${props.zoneName}`} onDone={join} onCancel={() => setStep('start')} />
      </Show>
      <Show when={note()}>
        <div class="pf-error">{note()}</div>
      </Show>
    </div>
  );
};
