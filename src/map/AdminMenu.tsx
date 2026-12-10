// "Admin" on the map (only for admins, or with ?admin): a live zoom readout on the button, and
// in the popover: what the map shows at this zoom, profile zones, and every post on the map.
import { Component, Show } from 'solid-js';
import { AdminZones } from '../profiles/zones/AdminZones';
import { AdminPosts } from '../posts/AdminPosts';
import type { MapEngine } from './engine/engine';
import { adminDraw, pendingZone } from '../profiles/zones/zones-store';
import { detailAt } from './detail-levels';
import { Popover } from './Popover';

export const AdminMenu: Component<{ engine: MapEngine | null; zoom: number }> = (props) => {
  const detail = () => detailAt(props.zoom);
  return (
    <Popover
      label={<>⚙ Admin <span class="admin-zoom-chip">z{props.zoom.toFixed(1)}</span></>}
      title="Admin tools: zoom, profile zones, posts"
      buttonClass="ui-btn secondary"
      stayOpen={() => !!adminDraw() || !!pendingZone()} // stays open while you draw and name a zone
    >
      <div class="admin-card admin-zoom">
        <div class="admin-title">
          Map zoom <span class="admin-zoom-value">{props.zoom.toFixed(2)}</span>
        </div>
        <div class="admin-text">
          Showing up to: {detail().latest}
          <Show when={detail().next}>{(n) => <> · {n().what} at {n().from}</>}</Show>
        </div>
      </div>
      <hr class="ui-separator" />
      <AdminZones />
      <hr class="ui-separator" />
      <AdminPosts engine={props.engine} />
    </Popover>
  );
};
