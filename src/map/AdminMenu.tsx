// "Admin" on the map (only for admins, or with ?admin): profile zones, and every post on the
// map (fly to, delete, reset all), in a popover.
import { Component } from 'solid-js';
import { AdminZones } from '../profiles/zones/AdminZones';
import { AdminPosts } from '../posts/AdminPosts';
import type { MapEngine } from './engine/engine';
import { adminDraw, pendingZone } from '../profiles/zones/zones-store';
import { Popover } from './Popover';

export const AdminMenu: Component<{ engine: MapEngine | null }> = (props) => (
  <Popover
    label={<>⚙ Admin</>}
    title="Admin tools: profile zones"
    buttonClass="ui-btn secondary"
    stayOpen={() => !!adminDraw() || !!pendingZone()} // stays open while you draw and name a zone
  >
    <AdminZones />
    <hr class="ui-separator" />
    <AdminPosts engine={props.engine} />
  </Popover>
);
