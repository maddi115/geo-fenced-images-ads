import { Component, For, Show, createSignal } from 'solid-js';
import {
  zones, isAdmin, adminDraw, pendingZone, adminMessage, myKey, zoneActions,
} from './zones-store';
import { PROFILE_ZONES } from '../../app/config';
import { markSignedUp } from '../../identity/profile';
import { memberActions, members } from '../members/members-store';
import { tipActions } from '../../payments/tips-store';
import { socialActions } from '../social/social-store';
import './admin-zones.css';

// Admin only: draw, name and delete profile zones. Shown when this browser's key is an
// admin key, or with ?admin in the address (to see your key and set yourself up).
export const AdminZones: Component = () => {
  const [name, setName] = createSignal('');

  const save = async () => {
    if (await zoneActions.savePending(name())) setName('');
  };

  // DEV ONLY (npm run dev): fill every zone with 25 sample profiles + your demo photo = 2 pages.
  // In a real build loadDemo is null, so the demo code (and its avatar library) isn't included.
  const loadDemo = import.meta.env.DEV ? () => import('../../dev/demo-profiles') : null;
  const [demoNote, setDemoNote] = createSignal('');
  const [demoBusy, setDemoBusy] = createSignal(false);
  const fillDemo = async () => {
    if (!loadDemo || !zones.length) return;
    setDemoBusy(true);
    setDemoNote('Making sample profiles…');
    try {
      const demo = await loadDemo();
      let added = 0;
      for (const z of zones) added += await demo.addDemoProfiles(z.id);
      setDemoNote('Getting your photo…');
      const photoError = await demo.useMyDemoPhoto();
      markSignedUp();
      await memberActions.join(zones[zones.length - 1].id); // you, first in the newest zone
      setDemoNote(`Added ${added} sample profiles${photoError ? `. ${photoError}` : ' and your photo'}. Tap a zone.`);
    } catch (e) {
      console.error(e);
      setDemoNote('Something went wrong making the sample profiles (see the console).');
    } finally {
      setDemoBusy(false);
    }
  };
  const clearDemo = async () => {
    if (!loadDemo) return;
    const demo = await loadDemo();
    demo.removeDemoProfiles(myKey());
    setDemoNote('Sample profiles removed');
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
              src/app/config.ts, then rebuild.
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

      <Show when={import.meta.env.DEV && isAdmin()}>
        <div class="admin-demo">
          <div class="admin-text"><b>Demo</b> (only in npm run dev)</div>
          <div class="admin-row">
            <button class="admin-btn" onClick={fillDemo} disabled={demoBusy() || zones.length === 0}>
              Fill zones with demo profiles
            </button>
            <button class="admin-btn" onClick={clearDemo} disabled={demoBusy()}>Remove demo</button>
            <button
              class="admin-btn"
              onClick={() => { tipActions.testTipToMe(myKey()); setDemoNote('Test tip sent to you: open a zone to see the notice.'); }}
              title="See what a free user sees when someone tips them"
            >
              Send me a test tip
            </button>
            <button
              class="admin-btn"
              onClick={() => {
                const someone = members.find((m) => m.key !== myKey());
                socialActions.testPokeToMe(myKey(), someone ? { key: someone.key, name: someone.name, avatar: someone.avatar } : { key: 'test-poker', name: 'Ana#1000', avatar: null });
                setDemoNote('Test poke sent to you: open a zone to see it.');
              }}
              title="See what you see when someone pokes you"
            >
              Get a test poke
            </button>
          </div>
          <Show when={demoNote()}>
            <div class="admin-message">{demoNote()}</div>
          </Show>
        </div>
      </Show>
    </div>
  );
};
