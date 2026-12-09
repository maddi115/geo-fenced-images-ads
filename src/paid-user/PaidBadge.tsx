// The gold "PAID" badge that marks paid users (bottom box, notification, map button).
// The grid draws the same gold as a ring around their face (PAID.GOLD in app/config.ts).
import { Component, Show } from 'solid-js';
import './paid-user.css';

export const PaidBadge: Component<{ test?: boolean }> = (props) => (
  <span class="paid-badge" title={props.test ? 'Paid account (test)' : 'Paid account'}>
    ★ PAID<Show when={props.test}><span class="paid-badge-test">TEST</span></Show>
  </span>
);
