// Step 4 · Check and post: everything in one place, then Post (free) or Pay & post.
import { Component, Show } from 'solid-js';
import { draft, draftAddress, message, posts, PRICE_BY_KIND } from '../posts-store';
import { pixelsUnder } from '../takeover';
import { formatPrice } from '../../payments/checkout';
import { LIFETIME_LABEL } from '../../app/config';
import { KINDS } from './steps';

export const StepCheck: Component = () => {
  const kind = () => KINDS.find((k) => k.kind === draft.kind)!;
  const price = () => PRICE_BY_KIND[draft.kind];
  // an ad deletes the free red pixels under it
  const replaces = () => (draft.kind === 'pixel' ? 0 : pixelsUnder(draft, posts).length);
  const place = () =>
    draftAddress() === 'loading' ? 'Finding cross streets…' : draftAddress() || (draft.kind === 'zone' ? 'Zone drawn' : 'Pin placed');
  return (
    <div class="flow-check">
      <div class="flow-check-row">
        <span class="flow-kind-icon">{kind().icon}</span>
        <div>
          <div class="flow-kind-title">{kind().title}</div>
          <div class="ui-muted">📍 {place()}</div>
        </div>
        <Show when={draft.previewUrl}>{(src) => <img class="flow-check-img" src={src()} alt="" />}</Show>
      </div>
      <div class="flow-check-comment">“{draft.comment.trim()}”</div>
      <div class="ui-muted">
        Shows for {LIFETIME_LABEL[draft.kind]} · {price() > 0 ? `${formatPrice(price())} (test mode)` : 'Free'}
      </div>
      <Show when={replaces() > 0}>
        <div class="ui-muted">Takes over this spot: {replaces()} free post{replaces() === 1 ? '' : 's'} here will be removed.</div>
      </Show>
      <Show when={message()}>
        <div class="flow-message">{message()}</div>
      </Show>
    </div>
  );
};
