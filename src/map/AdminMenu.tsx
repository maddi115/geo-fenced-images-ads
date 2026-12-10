// "Admin" on the map (only for admins, or with ?admin): the profile zones panel in a popover.
import { Component } from 'solid-js';
import { AdminZones } from '../profiles/zones/AdminZones';
import { Popover } from './Popover';

export const AdminMenu: Component = () => (
  <Popover label={<>⚙ Admin</>} title="Admin tools: profile zones" buttonClass="ui-btn secondary">
    <AdminZones />
  </Popover>
);
