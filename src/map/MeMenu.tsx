// "Me" on the map: your free profile (name + photo shown on your posts, your preview
// video), your paid account status, and your posts. Opens from your photo, left of the paid login at the bottom.
import { Component, Show, createSignal } from 'solid-js';
import { PROFILE } from '../app/config';
import { username, avatar, setName, setAvatarFile, removeAvatar, shortName, avatarColor } from '../identity/profile';
import { myKey, isAdmin } from '../profiles/zones/zones-store';
import { online } from '../sync/live';
import { memberActions } from '../profiles/members/members-store';
import { posts, postActions } from '../posts/posts-store';
import { PaidLoginButton } from '../paid-user/PaidLogin';
import { ChangePhoto } from '../identity/ChangePhoto';
import { SaveAccount } from '../identity/SaveAccount';
import { Popover } from './Popover';
import { clips, clipActions } from '../profiles/clips/clips-store';
import { CLIP_RULES, leftText } from '../profiles/clips/clip-types';
import { ClipRecorder } from '../profiles/clips/ClipRecorder';

/** keep a joined profile in a zone up to date after changing the name or photo */
const refresh = () => { memberActions.refreshMine().catch(() => {}); };

const MeFace: Component<{ size: number }> = (props) => (
  <span class="me-face" style={{ width: `${props.size}px`, height: `${props.size}px`, background: avatarColor(myKey() || 'me') }}>
    <Show when={avatar()} fallback={<span>{username().charAt(0).toUpperCase()}</span>}>
      {(src) => <img src={src()} alt="" />}
    </Show>
  </span>
);

export const MeMenu: Component = () => {
  const [editing, setEditing] = createSignal(false);
  const [text, setText] = createSignal('');
  const [error, setError] = createSignal('');
  const [recording, setRecording] = createSignal(false);
  const preview = () => clips()[myKey()]?.preview ?? null;

  const save = () => {
    const err = setName(text());
    if (err) return setError(err);
    setError('');
    setEditing(false);
    refresh();
  };

  return (
    <Popover label={<MeFace size={30} />} title="Me: your name, photo and account" buttonClass="ui-btn secondary me-btn" up>
      <div class="me-menu">
        <div class="me-head">
          <label class="me-photo" title="Change photo">
            <MeFace size={48} />
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const err = await setAvatarFile(e.currentTarget.files?.[0]);
                setError(err ?? '');
                e.currentTarget.value = '';
                if (!err) refresh();
              }}
            />
          </label>
          <div class="me-who">
            <Show
              when={editing()}
              fallback={<div class="me-name">{username()}</div>}
            >
              <input
                class="ui-input"
                maxlength={PROFILE.NAME_MAX_LETTERS}
                value={text()}
                placeholder="Name (letters)"
                onInput={(e) => {
                  const next = e.currentTarget.value.replace(/[^A-Za-z]/g, '');
                  e.currentTarget.value = next;
                  setText(next);
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }}
              />
            </Show>
            <div class="ui-muted">Free profile · shows on your posts</div>
          </div>
        </div>

        <div class="me-actions">
          <Show
            when={editing()}
            fallback={
              <>
                <button class="ui-btn outline sm" onClick={() => { setText(shortName(username()).slice(0, PROFILE.NAME_MAX_LETTERS)); setEditing(true); }}>
                  Edit name
                </button>
                <ChangePhoto onChanged={refresh} label={avatar() ? 'Change photo' : 'Add photo'} />
                <Show when={avatar()}>
                  <button class="ui-btn ghost sm" onClick={() => { removeAvatar(); refresh(); }}>Remove photo</button>
                </Show>
              </>
            }
          >
            <button class="ui-btn sm" onClick={save}>Save</button>
            <button class="ui-btn ghost sm" onClick={() => { setEditing(false); setError(''); }}>Cancel</button>
          </Show>
        </div>
        <Show when={error()}><div class="me-error">{error()}</div></Show>

        <hr class="ui-separator" />
        <div class="me-clip">
          <div class="me-clip-text">
            <span class="ui-label">Preview video</span>
            <span class="ui-muted">
              {preview()
                ? `Plays when people look at you · ${leftText(preview()!.expiresAt - Date.now())}`
                : `Up to ${CLIP_RULES.preview.seconds} s · plays when people look at you in a zone · stays ${CLIP_RULES.preview.life}`}
            </span>
          </div>
          <Show
            when={preview()}
            fallback={<button class="ui-btn outline sm" onClick={() => setRecording(true)}>● Add</button>}
          >
            {(c) => (
              <div class="me-clip-have">
                <video class="me-clip-video" src={c().url} muted playsinline autoplay loop />
                <button class="ui-btn ghost sm" onClick={() => setRecording(true)}>Change</button>
                <button class="ui-btn ghost sm" onClick={() => clipActions.remove('preview')}>Remove</button>
              </div>
            )}
          </Show>
        </div>
        <Show when={recording()}>
          <ClipRecorder kind="preview" onClose={() => setRecording(false)} />
        </Show>

        <hr class="ui-separator" />
        <div class="me-row me-row-col">
          <span class="ui-label">Your free account</span>
          <span class="ui-muted">Made for you on this device: no email, no password.</span>
          <SaveAccount />
        </div>

        <hr class="ui-separator" />
        <div class="me-row">
          <span class="ui-label">Paid account</span>
          <PaidLoginButton theme="dark" />
        </div>

        <hr class="ui-separator" />
        <div class="me-row">
          <span class="ui-muted">{posts.length} post{posts.length === 1 ? '' : 's'} nearby · <Show when={online()} fallback={<>offline</>}>live</Show></span>
          <Show when={posts.length > 0 && isAdmin()}>
            <button class="link-btn danger" onClick={() => { if (confirm('Delete ALL posts for everyone?')) postActions.clearAll(); }}>
              Clear all
            </button>
          </Show>
        </div>
      </div>
    </Popover>
  );
};
