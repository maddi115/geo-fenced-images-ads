// Step 1 · What kind: three big cards. Paid kinds ask for the paid login right here,
// before anything else is filled in.
import { Component, For, Show } from 'solid-js';
import type { PostKind } from '../post-types';
import { draft } from '../posts-store';
import { isPaid } from '../../paid-user/paid-store';
import { KINDS } from './steps';

export const StepKind: Component<{ onPick: (kind: PostKind) => void }> = (props) => (
  <div class="flow-kinds">
    <For each={KINDS}>
      {(k) => (
        <button class={['flow-kind', { active: draft.kind === k.kind }]} onClick={() => props.onPick(k.kind)}>
          <span class="flow-kind-icon">{k.icon}</span>
          <span class="flow-kind-text">
            <span class="flow-kind-title">{k.title}</span>
            <span class="ui-muted">{k.detail}</span>
          </span>
          <Show when={k.paid && !isPaid()}>
            <span class="ui-badge paid-needed">Paid login</span>
          </Show>
        </button>
      )}
    </For>
  </div>
);
