import { createSignal, createStore, snapshot } from 'solid-js';
import type { LatLng } from '../../map/geo-types';
import { PROFILE_ZONES } from '../../app/config';
import { getMyKeys, signText, verifyText } from '../../identity/keys';
import { ProfileZoneSchema, roundCoords, zoneSignedText, type ProfileZone } from './zone-types';
import { postActions } from '../../posts/posts-store';
import { ownSets, want, itemsOf } from '../../sync/negentropy';
import { serverHello, isOnline } from '../../sync/live';
import { server, whyText } from '../../sync/server-api';
import { wantRooms } from '../../p2p/rooms';

// Profile zones: everyone sees them, only the admin can change them.
//
// Where they come from: the server (set "zones"), each one checked: signed by an admin key
// (ADMIN_KEYS in config.ts, or the admin keys the server names). If the server can't be
// reached at start, public/profile-zones.json is shown instead.

export type ZoneDrawMode = 'rect' | 'poly' | null;

/** ?admin in the address: shows the admin setup row (and in `npm run dev`, makes you admin) */
export const adminRequested = typeof location !== 'undefined' && new URLSearchParams(location.search).has('admin');

const [zones, setZones] = createStore<ProfileZone[]>([]);
const [myKey, setMyKey] = createSignal('');
const [isAdmin, setIsAdmin] = createSignal(false);
const [adminDraw, setAdminDraw] = createSignal<ZoneDrawMode>(null);
const [pendingZone, setPendingZone] = createSignal<LatLng[] | null>(null); // drawn, not named yet
const [adminMessage, setAdminMessage] = createSignal('');
// the zone whose profiles are on screen, and the screen point it opened from (css px)
const [openZone, setOpenZone] = createSignal<{ id: string; from: { x: number; y: number } } | null>(null);

export { zones, myKey, isAdmin, adminDraw, pendingZone, adminMessage, openZone };

function allowedKeys(me: string): string[] {
  const keys: string[] = [...PROFILE_ZONES.ADMIN_KEYS, ...(serverHello()?.admins ?? [])];
  // local testing only: `npm run dev` + ?admin makes this browser admin. Never in a real build.
  if (import.meta.env.DEV && adminRequested && me) keys.push(me);
  return keys;
}

/** keep only zones that are well formed and signed by an admin key */
async function verified(raws: unknown, me: string): Promise<ProfileZone[]> {
  if (!Array.isArray(raws)) return [];
  const allowed = allowedKeys(me);
  // `npm run dev`: the server runs with --dev (every key is admin there), so trust its zones
  const devServer = import.meta.env.DEV && !!serverHello()?.dev;
  const out: ProfileZone[] = [];
  const seen = new Set<string>();
  for (const raw of raws) {
    const r = ProfileZoneSchema.safeParse(raw);
    if (!r.success) continue;
    const z = r.data;
    if (seen.has(z.id) || (!devServer && !allowed.includes(z.admin))) continue;
    if (!(await verifyText(z.admin, z.sig, zoneSignedText(z)))) continue;
    seen.add(z.id);
    out.push(z);
  }
  return out;
}

async function loadFile(): Promise<unknown> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}${PROFILE_ZONES.FILE}`, { cache: 'no-cache' });
    return res.ok ? await res.json() : [];
  } catch {
    return [];
  }
}

function replaceZones(list: ProfileZone[]) {
  // nothing changed (same zones, same signatures): leave the store alone
  const now = snapshot(zones);
  if (now.length === list.length && now.every((z, i) => z.id === list[i].id && z.sig === list[i].sig)) return;
  // change the store in place, zone by zone (the store tracks each zone)
  setZones((s) => {
    const keep = new Map(list.map((z) => [z.id, z]));
    for (let i = s.length - 1; i >= 0; i--) if (keep.get(s[i].id)?.sig !== s[i].sig) s.splice(i, 1);
    const have = new Set(s.map((z) => z.id));
    for (const z of list) if (!have.has(z.id)) s.push(z);
    s.sort((a, b) => a.createdAt - b.createdAt);
  });
}

let fromServer = false;
let meNow = ''; // (a plain copy: Solid 2 signals show a new value only after the update runs)
function refreshAdmin() {
  setIsAdmin(!!meNow && allowedKeys(meNow).includes(meNow));
}

// zones from the server: checked one by one, then the whole list is rebuilt
let chain: Promise<void> = Promise.resolve();
const rebuild = () => {
  chain = chain.then(async () => {
    fromServer = true;
    refreshAdmin();
    const list = await verified([...itemsOf('zones').values()].map((e) => e.item), meNow);
    replaceZones(list.sort((a, b) => a.createdAt - b.createdAt));
    // follow everyone's joined profiles in every zone (zones are few)
    want('members', list.slice(0, 24).map((z) => `m:${z.id}`));
  });
};
ownSets('zones', { put: rebuild, del: rebuild, synced: rebuild });

async function init() {
  let me = '';
  try {
    me = (await getMyKeys()).publicKey;
  } catch {
    // no signing key in this browser: can still see zones signed by the admin
  }
  meNow = me;
  setMyKey(me);
  refreshAdmin();
  rebuild(); // (zones may have arrived before the key was ready)
  want('zones', ['zones']);
  // no server after 3 seconds: show the published file for now
  setTimeout(async () => {
    if (!fromServer && !isOnline()) replaceZones(await verified(await loadFile(), me));
  }, 3000);
}
if (typeof window !== 'undefined') init();

export const zoneActions = {
  startDraw(mode: Exclude<ZoneDrawMode, null>) {
    if (!isAdmin()) return;
    postActions.stopMapTools(); // one map tool at a time
    setPendingZone(null);
    setAdminDraw(mode);
    setAdminMessage(mode === 'rect' ? 'Press and drag on the map' : 'Click points on the map. Click the first point to finish.');
  },

  stopDraw() {
    setAdminDraw(null);
    setAdminMessage('');
  },

  /** called by the map when the admin finishes drawing */
  setPending(coords: LatLng[]) {
    setAdminDraw(null);
    setPendingZone(roundCoords(coords));
    setAdminMessage('Name the zone, then save it');
  },

  cancelPending() {
    setPendingZone(null);
    setAdminMessage('');
  },

  async savePending(name: string): Promise<boolean> {
    const coords = pendingZone();
    const clean = name.trim();
    if (!isAdmin() || !coords) return false;
    if (!clean) { setAdminMessage('Give the zone a name'); return false; }
    let zone: ProfileZone;
    try {
      const keys = await getMyKeys();
      const id = crypto.randomUUID().replaceAll('-', '');
      const unsigned = { id, name: clean.slice(0, PROFILE_ZONES.NAME_MAX), coordinates: coords, createdAt: Date.now(), admin: keys.publicKey };
      zone = { ...unsigned, sig: await signText(zoneSignedText(unsigned), keys) };
    } catch (e) {
      console.error(e);
      setAdminMessage("This browser can't sign. Try an up-to-date Chrome, Safari or Firefox.");
      return false;
    }
    setAdminMessage('Saving…');
    const a = await server.zone(zone);
    if (!a.ok) { setAdminMessage(whyText(a)); return false; }
    replaceZones([...snapshot(zones).filter((z) => z.id !== zone.id), zone]);
    setPendingZone(null);
    setAdminMessage(`Saved "${zone.name}" for everyone.`);
    return true;
  },

  async deleteZone(id: string) {
    if (!isAdmin()) return;
    const a = await server.deleteZone(id);
    if (!a.ok) { setAdminMessage(whyText(a)); return; }
    replaceZones(snapshot(zones).filter((z) => z.id !== id));
    if (openZone()?.id === id) setOpenZone(null);
    setAdminMessage('Zone deleted for everyone.');
  },

  /** a backup of the zones (the file shown when the server can't be reached) */
  async copyFile() {
    const text = JSON.stringify(snapshot(zones), null, 2) + '\n';
    try {
      await navigator.clipboard.writeText(text);
      setAdminMessage(`Copied. Paste it into public/${PROFILE_ZONES.FILE} as the offline backup.`);
    } catch {
      console.log(text);
      setAdminMessage('Copy failed; the file was printed in the browser console instead.');
    }
  },

  async copyMyKey() {
    try {
      await navigator.clipboard.writeText(myKey());
      setAdminMessage('Key copied. Paste it into ADMIN_KEYS in src/app/config.ts');
    } catch {
      setAdminMessage(`Your key: ${myKey()}`);
    }
  },

  /** load the zones from the server again */
  async resetToFile() {
    want('zones', []);
    want('zones', ['zones']);
    setAdminMessage('Zones reloaded from the server');
  },

  open(id: string, from: { x: number; y: number }) {
    setOpenZone({ id, from });
    wantRooms('zone', [`zone:${id}`]); // P2P: this zone page is a room (presence, chat, sharing)
  },

  close() {
    setOpenZone(null);
    wantRooms('zone', []);
  },
};
