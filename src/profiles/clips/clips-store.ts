// Profile video clips, saved on this device (IndexedDB: videos are too big for localStorage).
// Until the server exists, only your own clips are here. Each clip has a play-ready URL
// and disappears on its own when its time is up.

import { createSignal } from 'solid-js';
import { CLIPS } from '../../app/config';
import { getMyKeys } from '../../identity/keys';
import { CLIP_RULES, type Clip, type ClipKind } from './clip-types';

export interface ClipView {
  url: string;       // object URL for <video>
  createdAt: number;
  expiresAt: number;
}
export type ProfileClips = Partial<Record<ClipKind, ClipView>>;

const DB = 'geofence-studio-clips';
const STORE = 'clips';

// owner key -> their clips (a new object on every change, so readers update)
const [clips, setClips] = createSignal<Record<string, ProfileClips>>({});
export { clips };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = work(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const urls = new Map<string, string>(); // clip id -> object URL (freed when replaced)

function show(list: Clip[]) {
  const next: Record<string, ProfileClips> = {};
  const keep = new Set<string>();
  for (const c of list) {
    let url = urls.get(c.id + c.createdAt);
    if (!url) { url = URL.createObjectURL(c.blob); urls.set(c.id + c.createdAt, url); }
    keep.add(c.id + c.createdAt);
    (next[c.owner] ??= {})[c.kind] = { url, createdAt: c.createdAt, expiresAt: c.expiresAt };
  }
  for (const [k, u] of urls) if (!keep.has(k)) { URL.revokeObjectURL(u); urls.delete(k); }
  setClips(next);
}

async function load() {
  try {
    const all = (await run<Clip[]>('readonly', (s) => s.getAll())) ?? [];
    const now = Date.now();
    const live = all.filter((c) => c.expiresAt > now);
    for (const c of all) if (c.expiresAt <= now) await run('readwrite', (s) => s.delete(c.id));
    show(live);
  } catch {
    // no IndexedDB (private mode on some browsers): clips just aren't available
  }
}

if (typeof window !== 'undefined' && 'indexedDB' in window) {
  load();
  setInterval(load, 60_000); // drop clips whose time is up
}

/** how long a video file is, in seconds */
export function videoSeconds(blob: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const url = URL.createObjectURL(blob);
    const done = (n: number) => { URL.revokeObjectURL(url); resolve(n); };
    v.onloadedmetadata = () => {
      // some recorded webm files report Infinity until you seek to the end
      if (Number.isFinite(v.duration)) return done(v.duration);
      v.ontimeupdate = () => { v.ontimeupdate = null; done(v.duration); };
      v.currentTime = 1e9;
    };
    v.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That video can't be played here")); };
    v.src = url;
  });
}

export const clipActions = {
  /** save my preview or check-in (replaces the old one). Returns an error message, or null. */
  async save(kind: ClipKind, blob: Blob, recorded = false): Promise<string | null> {
    const rule = CLIP_RULES[kind];
    if (!blob.type.startsWith('video/')) return 'Pick a video';
    if (blob.size > CLIPS.MAX_MB * 1024 * 1024) return `Videos can be up to ${CLIPS.MAX_MB} MB`;
    if (!recorded) {
      const secs = await videoSeconds(blob).catch(() => NaN);
      if (!Number.isFinite(secs)) return "That video can't be played here";
      if (secs > rule.seconds + 0.3) return `Keep it to ${rule.seconds} seconds (or record one here)`;
    }
    try {
      const owner = (await getMyKeys()).publicKey;
      const now = Date.now();
      const clip: Clip = { id: `${kind}:${owner}`, owner, kind, blob, createdAt: now, expiresAt: now + rule.lifeMs };
      await run('readwrite', (s) => s.put(clip));
      await load();
      return null;
    } catch {
      return "Couldn't save the video on this device";
    }
  },

  async remove(kind: ClipKind) {
    try {
      const owner = (await getMyKeys()).publicKey;
      await run('readwrite', (s) => s.delete(`${kind}:${owner}`));
      await load();
    } catch {
      // nothing saved
    }
  },
};
