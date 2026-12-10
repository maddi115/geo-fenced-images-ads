// Tip someone in the zone (paid users only, TEST money). If they're a free user, they'll be
// asked to sign in with Google to get it; receiving is free, they never pay anything.
import { Component, For, Show, createSignal } from 'solid-js';
import type { ZonePerson } from '../people';
import { TIPS } from '../../app/config';
import { formatPrice } from '../../payments/checkout';
import { tipActions } from '../../payments/tips-store';
import { paidActions } from '../../paid-user/paid-store';
import { Face } from './Face';

export const TipDialog: Component<{ to: ZonePerson; myKey: string; onClose: () => void }> = (props) => {
  const [cents, setCents] = createSignal<number>(TIPS.AMOUNTS[1]);
  const [busy, setBusy] = createSignal(false);
  const [sent, setSent] = createSignal(false);

  const send = async () => {
    setBusy(true);
    try {
      if (await tipActions.send(props.myKey, props.to.key, props.to.name, cents())) {
        paidActions.markBought(); // a tip is a purchase: keeps the paid account (24-hour rule)
        setSent(true);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="tip-backdrop" onClick={props.onClose}>
      <div class="tip-card ui-card" role="dialog" aria-modal="true" aria-label="Send a tip" onClick={(e) => e.stopPropagation()}>
        <div class="tip-head">
          <Face person={props.to} class={['tip-face', { paid: props.to.paid }]} />
          <div>
            <div class="tip-title">Tip {props.to.name}</div>
            <div class="ui-muted">Test mode · no real money</div>
          </div>
        </div>
        <Show
          when={!sent()}
          fallback={
            <>
              <div class="tip-done">Sent {formatPrice(cents())} ✓</div>
              <Show when={!props.to.paid}>
                <div class="ui-muted">
                  {props.to.name} has a free profile, so they'll be asked to sign in with Google to get it.
                  Getting paid is free for them.
                </div>
              </Show>
              <button class="ui-btn wide" onClick={props.onClose}>Done</button>
            </>
          }
        >
          <div class="tip-amounts" role="group" aria-label="Amount">
            <For each={TIPS.AMOUNTS}>
              {(a) => (
                <button class={['ui-btn', { outline: cents() !== a }]} onClick={() => setCents(a)}>{formatPrice(a)}</button>
              )}
            </For>
          </div>
          <Show when={!props.to.paid}>
            <div class="ui-muted tip-note">They'll sign in with Google to get paid. Receiving is free.</div>
          </Show>
          <div class="tip-buttons">
            <button class="ui-btn outline" onClick={props.onClose}>Cancel</button>
            <button class="ui-btn wide" onClick={send} disabled={busy()}>{busy() ? 'Sending…' : `Send ${formatPrice(cents())}`}</button>
          </div>
        </Show>
      </div>
    </div>
  );
};
