// "Admin" on the map (only for admins, or with ?admin): the profile zones panel in a popover.
import { Component } from 'solid-js';
import { AdminZones } from '../profiles/zones/AdminZones';
import { adminDraw, pendingZone } from '../profiles/zones/zones-store';
import { Popover } from './Popover';

export const AdminMenu: Component = () => (
  <Popover
    label={<>⚙ Admin</>}
    title="Admin tools: profile zones"
    buttonClass="ui-btn secondary"
    stayOpen={() => !!adminDraw() || !!pendingZone()} // stays open while you draw and name a zone
  >
    <AdminZones />
  </Popover>
);
