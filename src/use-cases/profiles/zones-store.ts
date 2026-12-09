import { createSignal, createStore, snapshot } from 'solid-js';
import type { LatLng } from '../../domain/geo/geo-schemas';
import { PROFILE_ZONES } from '../../config-new/constants';
import { getMyKeys, signText, verifyText } from '../../infrastructure/identity/keys';
import { ProfileZoneSchema, roundCoords, zoneSignedText, type ProfileZone } from './zone-schemas';
import { postActions } from '../posts/posts-store';

// Profile zones: everyone sees them, only the admin can change them.
//
// Where they come from (until the server exists):
//   everyone  -> public/profile-zones.json, checked: signed by an admin key
//   the admin -> their own working copy in this browser. "Copy zones file" puts it on the
//                clipboard; paste it into public/profile-zones.json and deploy.

const LOCAL_KEY = 'geofence-studio:admin-zones:v1';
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
  const keys: string[] = [...PROFILE_ZONES.ADMIN_KEYS];
  // local testing only: `npm run dev` + ?admin makes this browser admin. Never in a real build.
  if (import.meta.env.DEV && adminRequested && me) keys.push(me);
  return keys;
}

/** keep only zones that are well formed and signed by an admin key */
async function verified(raws: unknown, me: string): Promise<ProfileZone[]> {
  if (!Array.isArray(raws)) return [];
  const allowed = allowedKeys(me);
  const out: ProfileZone[] = [];
  const seen = new Set<string>();
  for (const raw of raws) {
    const r = ProfileZoneSchema.safeParse(raw);
    if (!r.success) continue;
    const z = r.data;
    if (seen.has(z.id) || !allowed.includes(z.admin)) continue;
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

function loadLocal(): unknown | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveLocal(list: ProfileZone[] | null) {
  try {
    if (list) localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
    else localStorage.removeItem(LOCAL_KEY);
  } catch {
    // still works until the page closes
  }
}

function replaceZones(list: ProfileZone[]) {
  setZones(() => list);
}

async function init() {
  let me = '';
  try {
    me = (await getMyKeys()).publicKey;
  } catch {
    // no signing key in this browser: can still see zones signed by the admin
  }
  setMyKey(me);
  const admin = !!me && allowedKeys(me).includes(me);
  setIsAdmin(admin);
  const local = admin ? loadLocal() : null;
  replaceZones(await verified(local ?? (await loadFile()), me));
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
    try {
      const keys = await getMyKeys();
      const id = crypto.randomUUID().replaceAll('-', '');
      const unsigned = { id, name: clean.slice(0, PROFILE_ZONES.NAME_MAX), coordinates: coords, createdAt: Date.now(), admin: keys.publicKey };
      const zone: ProfileZone = { ...unsigned, sig: await signText(zoneSignedText(unsigned), keys) };
      const next = [...snapshot(zones), zone];
      saveLocal(next);
      replaceZones(next);
      setPendingZone(null);
      setAdminMessage(`Saved "${zone.name}". Copy the zones file to publish it.`);
      return true;
    } catch (e) {
      console.error(e);
      setAdminMessage("This browser can't sign. Try an up-to-date Chrome, Safari or Firefox.");
      return false;
    }
  },

  deleteZone(id: string) {
    if (!isAdmin()) return;
    const next = snapshot(zones).filter((z) => z.id !== id);
    saveLocal(next);
    replaceZones(next);
    if (openZone()?.id === id) setOpenZone(null);
    setAdminMessage('Zone deleted. Copy the zones file to publish it.');
  },

  /** puts the working copy on the clipboard, ready to paste into public/profile-zones.json */
  async copyFile() {
    const text = JSON.stringify(snapshot(zones), null, 2) + '\n';
    try {
      await navigator.clipboard.writeText(text);
      setAdminMessage(`Copied. Paste it into public/${PROFILE_ZONES.FILE} and deploy.`);
    } catch {
      console.log(text);
      setAdminMessage('Copy failed; the file was printed in the browser console instead.');
    }
  },

  async copyMyKey() {
    try {
      await navigator.clipboard.writeText(myKey());
      setAdminMessage('Key copied. Paste it into ADMIN_KEYS in src/config-new/constants.ts');
    } catch {
      setAdminMessage(`Your key: ${myKey()}`);
    }
  },

  /** throw away this browser's working copy and use the published file again */
  async resetToFile() {
    saveLocal(null);
    replaceZones(await verified(await loadFile(), myKey()));
    setAdminMessage('Back to the published zones file');
  },

  open(id: string, from: { x: number; y: number }) {
    setOpenZone({ id, from });
  },

  close() {
    setOpenZone(null);
  },
};
