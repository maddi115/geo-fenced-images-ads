import { Component, For, Show, createSignal } from 'solid-js';
import {
  zones, isAdmin, adminDraw, pendingZone, adminMessage, myKey, zoneActions,
} from '../../../use-cases/profiles/zones-store';
import { PROFILE_ZONES } from '../../../config-new/constants';

// Admin only: draw, name and delete profile zones. Shown when this browser's key is an
// admin key, or with ?admin in the address (to see your key and set yourself up).
export const AdminZones: Component = () => {
  const [name, setName] = createSignal('');

  const save = async () => {
    if (await zoneActions.savePending(name())) setName('');
  };

  return (
    <div class="admin-card">
      <div class="admin-title">
        Profile zones <span class="admin-badge">admin</span>
      </div>

      <Show
        when={isAdmin()}
        fallback={
          <>
            <div class="admin-text">
              This browser isn't an admin yet. Copy your key, add it to <b>ADMIN_KEYS</b> in
              src/config-new/constants.ts, then rebuild.
            </div>
            <div class="admin-key">{myKey() || 'Making your key…'}</div>
            <div class="admin-row">
              <button class="admin-btn primary" onClick={() => zoneActions.copyMyKey()} disabled={!myKey()}>
                Copy my key
              </button>
            </div>
          </>
        }
      >
        <Show when={zones.length > 0} fallback={<div class="admin-text">No zones yet. Draw one around a busy place.</div>}>
          <ul class="admin-zone-list">
            <For each={zones}>
              {(z) => (
                <li>
                  <span class="admin-zone-name">{z.name}</span>
                  <button
                    class="link-btn danger"
                    onClick={() => { if (confirm(`Delete the zone "${z.name}"?`)) zoneActions.deleteZone(z.id); }}
                  >
                    Delete
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>

        <Show
          when={pendingZone()}
          fallback={
            <div class="admin-row">
              <span class="admin-text">Draw:</span>
              <button
                class={['admin-btn', { active: adminDraw() === 'rect' }]}
                onClick={() => (adminDraw() === 'rect' ? zoneActions.stopDraw() : zoneActions.startDraw('rect'))}
              >
                ▭ Rect
              </button>
              <button
                class={['admin-btn', { active: adminDraw() === 'poly' }]}
                onClick={() => (adminDraw() === 'poly' ? zoneActions.stopDraw() : zoneActions.startDraw('poly'))}
              >
                ⬟ Shape
              </button>
            </div>
          }
        >
          <div class="admin-row">
            <input
              class="admin-input"
              placeholder="Zone name, e.g. Coliseum"
              maxlength={PROFILE_ZONES.NAME_MAX}
              value={name()}
              onInput={(e) => setName(e.currentTarget.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') zoneActions.cancelPending(); }}
            />
            <button class="admin-btn primary" onClick={save}>Save</button>
            <button class="admin-btn" onClick={() => zoneActions.cancelPending()}>Cancel</button>
          </div>
        </Show>

        <div class="admin-row">
          <button class="admin-btn" onClick={() => zoneActions.copyFile()}>Copy zones file</button>
          <button
            class="admin-btn"
            onClick={() => { if (confirm('Throw away changes in this browser and use the published zones?')) zoneActions.resetToFile(); }}
          >
            Use published
          </button>
        </div>
      </Show>

      <Show when={adminMessage()}>
        <div class="admin-message">{adminMessage()}</div>
      </Show>
    </div>
  );
};
