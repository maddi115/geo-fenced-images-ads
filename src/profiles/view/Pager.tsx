// One quiet line under the grid: the page numbers (if there's more than one page) and how
// many people are here, e.g.  1 2 · 26 people.  Tap a number to switch page.
import { Component, Repeat, Show } from 'solid-js';

export const Pager: Component<{ page: number; pages: number; count: number; onPage: (page: number) => void }> = (props) => (
  <nav class="aw-pager" aria-label="Pages">
    <Show when={props.pages > 1}>
      <Repeat count={props.pages}>
        {(i) => (
          <button
            class={['aw-pager-number', { active: i === props.page }]}
            onClick={() => props.onPage(i)}
            aria-label={`Page ${i + 1} of ${props.pages}`}
            aria-current={i === props.page ? 'page' : undefined}
          >
            {i + 1}
          </button>
        )}
      </Repeat>
      <span class="aw-pager-dot" aria-hidden="true">·</span>
    </Show>
    <span class="aw-pager-count" aria-live="polite">
      {props.count} {props.count === 1 ? 'person' : 'people'}
    </span>
  </nav>
);
