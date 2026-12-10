// Catching up with the server, set by set (server/app/sync/negentropy.c does the other half):
// this phone sends one short fingerprint per bucket (16 buckets), the server answers "same",
// or lists only the buckets that differ, and we fetch just what's missing.
// Live changes ("put" / "del") come in between. Each kind of set has one owner (a store)
// that gets told what was added and what is gone.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { BUCKETS, MAX_GET, MAX_WATCH } from './gen/protocol';
import { onConnected, onMessage, send, startLive } from './live';

export interface Stamp { t: 'ad' | 'account'; sig: string; [k: string]: unknown }
export interface Envelope { v: number; item: any; stamp?: Stamp }
export interface SetOwner {
  put(set: string, id: string, env: Envelope): void;
  del(set: string, id: string): void;
  /** this set is up to date with the server (first time, or again after a reconnect) */
  synced?(set: string): void;
}

const enc = new TextEncoder();
const hex = (s: string) => bytesToHex(sha256(enc.encode(s)));
export const bucketOf = (id: string) => parseInt(hex(id)[0], 16);

/** the id an item is kept under in its set (members: their key) */
const idOf = (set: string, item: any): string => (set.startsWith('m:') ? item?.key : item?.id) ?? '';

const known = new Map<string, Map<string, Envelope>>();   // set -> id -> what we have
const owners: { prefix: string; owner: SetOwner }[] = [];
const wanted = new Map<string, string[]>();                // group -> sets
let watching: string[] = [];

/** a store owns every set starting with `prefix` ("a:", "zones", "m:") */
export function ownSets(prefix: string, owner: SetOwner) { owners.push({ prefix, owner }); }
const ownerOf = (set: string) => owners.find((o) => set.startsWith(o.prefix))?.owner;

export function fingerprints(set: string): string[] {
  const lines: string[][] = Array.from({ length: BUCKETS }, () => []);
  const ids = [...(known.get(set)?.entries() ?? [])].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [id, e] of ids) lines[bucketOf(id)].push(`${id}:${e.v}\n`);
  return lines.map((l) => (l.length ? hex(l.join('')).slice(0, 16) : ''));
}

function put(set: string, env: Envelope) {
  const id = idOf(set, env.item);
  if (!id) return;
  let m = known.get(set);
  if (!m) known.set(set, (m = new Map()));
  const old = m.get(id);
  if (old && old.v >= env.v) return;
  m.set(id, env);
  ownerOf(set)?.put(set, id, env);
}
function del(set: string, id: string) {
  if (!known.get(set)?.delete(id)) return;
  ownerOf(set)?.del(set, id);
}

function syncSet(set: string) { send({ t: 'sync', set, fp: fingerprints(set) }); }
function getIds(set: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += MAX_GET) send({ t: 'get', set, ids: ids.slice(i, i + MAX_GET) });
}

onMessage((m) => {
  const set: string = m.set;
  if (!set) return;
  if (m.t === 'put') return put(set, { v: m.v, item: m.item, stamp: m.stamp });
  if (m.t === 'del') return del(set, m.id);
  if (m.t === 'same') return ownerOf(set)?.synced?.(set);
  if (m.t === 'items') {
    if (m.full) {                     // the whole set: anything else we had is gone
      const ids = new Set(m.items.map((e: Envelope) => idOf(set, e.item)));
      for (const id of [...(known.get(set)?.keys() ?? [])]) if (!ids.has(id)) del(set, id);
    }
    for (const e of m.items as Envelope[]) put(set, e);
    for (const id of m.gone ?? []) del(set, id);
    if (m.more?.length) getIds(set, m.more);
    else ownerOf(set)?.synced?.(set);
    return;
  }
  if (m.t === 'diff') {
    const need: string[] = [];
    const have = known.get(set) ?? new Map<string, Envelope>();
    for (const [b, lines] of Object.entries(m.buckets as Record<string, string[]>)) {
      const theirs = new Map(lines.map((l) => { const i = l.lastIndexOf(':'); return [l.slice(0, i), Number(l.slice(i + 1))] as const; }));
      for (const id of [...have.keys()]) if (bucketOf(id) === Number(b) && !theirs.has(id)) del(set, id);
      for (const [id, v] of theirs) if ((have.get(id)?.v ?? -1) < v) need.push(id);
    }
    if (need.length) getIds(set, need);
    else ownerOf(set)?.synced?.(set);
  }
});

function rewatch() {
  const all = [...new Set([...wanted.values()].flat())].slice(0, MAX_WATCH);
  const added = all.filter((s) => !watching.includes(s));
  watching = all;
  if (!send({ t: 'watch', sets: all })) return;
  for (const s of added) syncSet(s);
}

/** the sets one part of the app wants live (the map's squares, zones, zone profiles) */
export function want(group: string, sets: string[]) {
  const before = (wanted.get(group) ?? []).join(' ');
  if (before === sets.join(' ')) return;
  wanted.set(group, sets);
  startLive();
  rewatch();
}

// after a reconnect (or waking up): tell the server what we watch, catch up on everything
onConnected(() => {
  watching = [];
  rewatch();
});

/** what we hold for a set right now */
export const itemsOf = (set: string) => known.get(set) ?? new Map<string, Envelope>();
