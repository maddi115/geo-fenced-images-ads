import { Component, Repeat, Show } from 'solid-js';

// Pages of 13 profiles: arrows + dots. (Swiping sideways on the grid works too.)
export const Pager: Component<{ page: number; pages: number; onPage: (page: number) => void }> = (props) => (
  <Show when={props.pages > 1}>
    <div class="aw-pager" role="navigation" aria-label="Pages">
      <button class="aw-pager-arrow" disabled={props.page <= 0} onClick={() => props.onPage(props.page - 1)} aria-label="Previous page">‹</button>
      <div class="aw-pager-dots">
        <Repeat count={props.pages}>
          {(i) => (
            <button
              class={['aw-pager-dot', { active: i === props.page }]}
              onClick={() => props.onPage(i)}
              aria-label={`Page ${i + 1}`}
              aria-current={i === props.page ? 'page' : undefined}
            />
          )}
        </Repeat>
      </div>
      <button class="aw-pager-arrow" disabled={props.page >= props.pages - 1} onClick={() => props.onPage(props.page + 1)} aria-label="Next page">›</button>
    </div>
  </Show>
);
