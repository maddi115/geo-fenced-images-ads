import { Component, Show, createSignal } from 'solid-js';
import { googleEnabled, renderGoogleButton, fetchPicture, type GoogleProfile } from '../../../infrastructure/identity/google';
import { setName, setAvatarFile, lettersFrom, markSignedUp } from '../../../infrastructure/identity/profile';
import { memberActions } from '../../../use-cases/profiles/members-store';
import { ProfileForm } from './ProfileForm';

// "Add your profile": sign up (Google, or a name + photo), add a bio, then Join the zone.
export const SignUp: Component<{ zoneId: string; zoneName: string; onDone: () => void; onCancel: () => void }> = (props) => {
  const [step, setStep] = createSignal<'start' | 'form'>('start');
  const [note, setNote] = createSignal('');

  const fromGoogle = async (p: GoogleProfile) => {
    const letters = lettersFrom(p.givenName || p.name);
    if (letters) setName(letters);
    if (p.picture) {
      const blob = await fetchPicture(p.picture);
      if (blob) await setAvatarFile(blob);
    }
    setStep('form');
  };

  const googleButton = (el: HTMLDivElement) => {
    renderGoogleButton(el, fromGoogle).catch(() => setNote("Couldn't reach Google. You can continue without it."));
  };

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
            <div class="signup-text">People in this zone will see your photo, name and bio.</div>
            <Show when={googleEnabled}>
              <div class="signup-google" ref={googleButton} />
              <div class="signup-or"><span>or</span></div>
            </Show>
            <button class="sheet-btn primary wide" onClick={() => setStep('form')}>
              {googleEnabled ? 'Continue without Google' : 'Sign up'}
            </button>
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
