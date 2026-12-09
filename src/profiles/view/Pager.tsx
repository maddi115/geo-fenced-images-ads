// Page numbers under the grid: 1 2 3 (13 profiles per page). The current page is highlighted.
import { Component, Repeat, Show } from 'solid-js';

export const Pager: Component<{ page: number; pages: number; onPage: (page: number) => void }> = (props) => (
  <Show when={props.pages > 1}>
    <nav class="aw-pager" aria-label="Pages">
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
    </nav>
  </Show>
);
