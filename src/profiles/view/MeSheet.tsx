// "Upload": slides up when you tap your own profile (your face and name in the box, or the
// Upload button). Two big choices, Preview video and Check in, then the quieter things:
// Change photo, Edit profile, Leave zone, your paid account.

import { Component, Show } from 'solid-js';
import { avatar, username } from '../../identity/profile';
import { isPaid } from '../../paid-user/paid-store';
import { PaidLoginButton } from '../../paid-user/PaidLogin';
import { clips } from '../clips/clips-store';
import { CLIP_RULES, agoText, leftText, type ClipKind } from '../clips/clip-types';
import { Face } from './Face';
import { ChangePhoto } from '../../identity/ChangePhoto';
import { memberActions } from '../members/members-store';
import { SlideSheet } from './SlideSheet';

export const MeSheet: Component<{
  myKey: string;
  joined: boolean;
  onPick: (kind: ClipKind) => void;
  onEdit: () => void;
  onLeave: () => void;
  onClose: () => void;
}> = (props) => {
  const mine = () => clips()[props.myKey] ?? {};

  const previewNote = () => {
    const p = mine().preview;
    return p ? `${leftText(p.expiresAt - Date.now())}` : `Any video · we clip ${CLIP_RULES.preview.seconds} s · ${CLIP_RULES.preview.life}`;
  };
  const checkinNote = () => {
    if (!props.joined) return 'Join the zone first';
    const c = mine().checkin;
    return c ? `Checked in ${agoText(Date.now() - c.createdAt)}` : `${CLIP_RULES.checkin.seconds} s with the camera · shows today`;
  };

  return (
    <SlideSheet label="Upload" onClose={props.onClose}>
      {(close) => (
      <>
        <div class="me-sheet-head">
          <Face person={{ key: props.myKey || 'me', name: username(), avatar: avatar() }} class={['me-sheet-face', { paid: isPaid() }]} />
          <div class="me-sheet-who">
            <div class="me-sheet-title">Upload</div>
            <div class="ui-muted">{username()}</div>
          </div>
          <button class="ui-btn ghost icon sm" onClick={() => close()} aria-label="Close">✕</button>
        </div>

        <div class="me-sheet-tiles">
          <button class={['me-tile', { has: !!mine().preview }]} onClick={() => close(() => props.onPick('preview'))}>
            <Show when={mine().preview} fallback={<span class="me-tile-icon">🎞️</span>}>
              {(p) => <video class="me-tile-video" src={p().url} muted playsinline autoplay loop />}
            </Show>
            <span class="me-tile-title">Preview video</span>
            <span class="me-tile-note">{previewNote()}</span>
          </button>
          <button
            class={['me-tile', { has: !!mine().checkin, checkin: true }]}
            onClick={() => close(() => props.onPick('checkin'))}
            disabled={!props.joined}
          >
            <span class="me-tile-icon">●</span>
            <span class="me-tile-title">Check in</span>
            <span class="me-tile-note">{checkinNote()}</span>
          </button>
        </div>

        <div class="me-sheet-rows">
          <div class="me-sheet-row static">
            Your photo
            <ChangePhoto class="ui-btn outline sm" onChanged={() => { memberActions.refreshMine().catch(() => {}); }} label={avatar() ? 'Change photo' : 'Add photo'} />
          </div>
          <button class="me-sheet-row" onClick={() => close(props.onEdit)}>Edit profile <span>›</span></button>
          <Show when={props.joined}>
            <button class="me-sheet-row" onClick={() => close(props.onLeave)}>Leave zone <span>›</span></button>
          </Show>
          <div class="me-sheet-row static">
            Paid account
            <PaidLoginButton theme="dark" />
          </div>
        </div>
      </>
      )}
    </SlideSheet>
  );
};
