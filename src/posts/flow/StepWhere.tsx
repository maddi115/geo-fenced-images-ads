// Step 2 · Where. The map takes over; this is the thin bar under it.
//   pixel / icon: a pin sits in the middle (map/PickLocation.tsx); move the map under it
//   zone image:   draw a rectangle or a shape on the map
import { Component, Show } from 'solid-js';
import { draft, drawMode, postActions } from '../posts-store';
import { myAt, startLocation } from '../../map/my-location';
import type { MapEngine } from '../../map/engine/engine';

export const StepWhere: Component<{ engine: MapEngine | null }> = (props) => (
  <Show
    when={draft.kind === 'zone'}
    fallback={
      <div class="flow-where">
        <div class="ui-muted">Move the map so the pin is on the spot.</div>
        <button
          class="ui-btn outline sm"
          onClick={() => {
            const me = myAt();
            if (me && props.engine) props.engine.flyTo(me, Math.max(props.engine.zoom, 16));
            else startLocation();
          }}
        >
          ◎ Use my location
        </button>
      </div>
    }
  >
    <div class="flow-where">
      <div class="ui-muted">
        {drawMode() === 'rect'
          ? 'Press and drag on the map.'
          : drawMode() === 'poly'
            ? 'Tap points on the map; tap the first point to finish.'
            : draft.coordinates ? 'Zone drawn ✓' : 'Draw your zone on the map.'}
      </div>
      <div class="flow-toggle" role="group" aria-label="Zone shape">
        <button
          class={['ui-btn', 'sm', { outline: drawMode() !== 'rect' }]}
          onClick={() => (drawMode() === 'rect' ? postActions.stopDraw() : postActions.startDraw('rect'))}
        >
          ▭ {draft.coordinates ? 'Redo rect' : 'Rect'}
        </button>
        <button
          class={['ui-btn', 'sm', { outline: drawMode() !== 'poly' }]}
          onClick={() => (drawMode() === 'poly' ? postActions.stopDraw() : postActions.startDraw('poly'))}
        >
          ⬟ {draft.coordinates ? 'Redo shape' : 'Shape'}
        </button>
      </div>
    </div>
  </Show>
);
