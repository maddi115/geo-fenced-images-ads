import { Component, Show, createSignal } from 'solid-js';
import { PROFILE } from '../../app/config';
import {
  username, avatar, bio, setName, setBio, cleanBio, shortName, setAvatarFile, removeAvatar,
} from '../../identity/profile';
import { pastelFor } from './look';
import { myKey } from '../zones/zones-store';
import { clips, clipActions } from '../clips/clips-store';
import { CLIP_RULES, leftText } from '../clips/clip-types';
import { ClipRecorder } from '../clips/ClipRecorder';

// Name, photo, bio and the preview video (5 s, stays 14 days), with a preview of how others
// will see you.
// Used by sign-up (then "Join") and by "Edit profile" (then "Save").
export const ProfileForm: Component<{
  submitLabel: string;
  onDone: () => void | Promise<void>;
  onCancel: () => void;
}> = (props) => {
  // start from the saved name and bio (Solid 2: a signal seeded from other signals)
  const [name, setNameText] = createSignal(() => shortName(username()));
  const [about, setAbout] = createSignal(() => bio());
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [recording, setRecording] = createSignal(false);
  const preview = () => clips()[myKey()]?.preview ?? null;

  const previewName = () => (name() === shortName(username()) ? username() : `${name() || '…'}#····`);

  const submit = async () => {
    if (busy()) return;
    if (name() !== shortName(username())) {
      const err = setName(name());
      if (err) { setError(err); return; }
    }
    setBio(about());
    setError('');
    setBusy(true);
    try {
      await props.onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="pf">
      <div class="pf-row">
        <label class="pf-photo" style={{ background: pastelFor(myKey() || 'me') }} title="Choose a photo">
          <Show when={avatar()} fallback={<span>{(name() || 'U').charAt(0).toUpperCase()}</span>}>
            {(src) => <img src={src()} alt="" />}
          </Show>
          <input
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const err = await setAvatarFile(e.currentTarget.files?.[0]);
              setError(err ?? '');
              e.currentTarget.value = '';
            }}
          />
        </label>
        <div class="pf-fields">
          <label class="pf-label" for="pf-name">Name <span class="pf-muted">(1–{PROFILE.NAME_MAX_LETTERS} letters)</span></label>
          <input
            id="pf-name"
            class="pf-input"
            maxlength={PROFILE.NAME_MAX_LETTERS}
            value={name()}
            placeholder="Name"
            onInput={(e) => {
              const next = e.currentTarget.value.replace(/[^A-Za-z]/g, '');
              e.currentTarget.value = next;
              setNameText(next);
            }}
          />
          <div class="pf-photo-actions">
            <span class="pf-muted">Tap the circle to add a photo</span>
            <Show when={avatar()}>
              <button class="pf-link" onClick={() => removeAvatar()}>Remove photo</button>
            </Show>
          </div>
        </div>
      </div>

      <label class="pf-label" for="pf-bio">
        Bio <span class="pf-muted">{about().length}/{PROFILE.BIO_MAX}</span>
      </label>
      <textarea
        id="pf-bio"
        class="pf-input pf-bio"
        maxlength={PROFILE.BIO_MAX}
        rows={2}
        placeholder="A few words about you"
        value={about()}
        onInput={(e) => setAbout(e.currentTarget.value.replace(/\n/g, ' '))}
      />

      <div class="pf-label">
        Preview video <span class="pf-muted">(up to {CLIP_RULES.preview.seconds} s · plays when people look at you · stays {CLIP_RULES.preview.life})</span>
      </div>
      <div class="pf-clip">
        <Show
          when={preview()}
          fallback={<button class="sheet-btn" onClick={() => setRecording(true)}>● Record or upload</button>}
        >
          {(c) => (
            <>
              <video class="pf-clip-video" src={c().url} muted playsinline autoplay loop />
              <span class="pf-muted">{leftText(c().expiresAt - Date.now())}</span>
              <button class="pf-link" onClick={() => setRecording(true)}>Change</button>
              <button class="pf-link" onClick={() => clipActions.remove('preview')}>Remove</button>
            </>
          )}
        </Show>
      </div>

      <div class="pf-label">How others see you</div>
      <div class="sheet-card pf-preview">
        <div class="sheet-avatar" style={{ background: pastelFor(myKey() || 'me') }}>
          <Show when={avatar()} fallback={<span>{(name() || 'U').charAt(0).toUpperCase()}</span>}>
            {(src) => <img src={src()} alt="" />}
          </Show>
        </div>
        <div class="sheet-card-text">
          <div class="sheet-card-name">{previewName()}</div>
          <div class="sheet-card-bio">{cleanBio(about()) || 'No bio yet'}</div>
        </div>
      </div>

      <Show when={error()}>
        <div class="pf-error">{error()}</div>
      </Show>

      <Show when={recording()}>
        <ClipRecorder kind="preview" onClose={() => setRecording(false)} />
      </Show>

      <div class="pf-buttons">
        <button class="sheet-btn" onClick={props.onCancel}>Cancel</button>
        <button class="sheet-btn primary" onClick={submit} disabled={busy() || !name()}>
          {busy() ? 'Saving…' : props.submitLabel}
        </button>
      </div>
    </div>
  );
};
