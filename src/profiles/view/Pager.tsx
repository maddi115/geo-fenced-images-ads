// Page buttons under the grid: ‹ Prev · 1 2 3 · Next ›  (13 profiles per page).
import { Component, Repeat, Show } from 'solid-js';

export const Pager: Component<{ page: number; pages: number; onPage: (page: number) => void }> = (props) => (
  <Show when={props.pages > 1}>
    <nav class="aw-pager" aria-label="Pages">
      <button class="aw-pager-step" disabled={props.page <= 0} onClick={() => props.onPage(props.page - 1)}>‹ Prev</button>
      <div class="aw-pager-numbers">
        <Repeat count={props.pages}>
          {(i) => (
            <button
              class={['aw-pager-number', { active: i === props.page }]}
              onClick={() => props.onPage(i)}
              aria-label={`Page ${i + 1}`}
              aria-current={i === props.page ? 'page' : undefined}
            >
              {i + 1}
            </button>
          )}
        </Repeat>
      </div>
      <button class="aw-pager-step" disabled={props.page >= props.pages - 1} onClick={() => props.onPage(props.page + 1)}>Next ›</button>
    </nav>
  </Show>
);
