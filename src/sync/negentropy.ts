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
export const idOf = (set: string, item: any): string => (set.startsWith('m:') ? item?.key : item?.id) ?? '';

const known = new Map<string, Map<string, Envelope>>();   // set -> id -> what we have (with the server's version)
const pending = new Map<string, Map<string, Envelope>>(); // set -> id -> new from a peer, the server hasn't got it yet
const proofs = new Map<string, Proof>();                  // set -> the server's last signed proof
export interface Proof { count: number; fp: string; at: number; key: string; sig: string }
const owners: { prefix: string; owner: SetOwner }[] = [];
const wanted = new Map<string, string[]>();                // group -> sets
let watching: string[] = [];

/** a store owns every set starting with `prefix` ("a:", "zones", "m:") */
export function ownSets(prefix: string, owner: SetOwner) { owners.push({ prefix, owner }); }
const ownerOf = (set: string) => owners.find((o) => set.startsWith(o.prefix))?.owner;

export function fingerprints(set: string): string[] {
  return fingerprintsOf([...(known.get(set)?.entries() ?? [])]);
}
/** fingerprints of any list of [id, envelope] (to check a copy a phone sent) */
export function fingerprintsOf(list: [string, Envelope][]): string[] {
  const lines: string[][] = Array.from({ length: BUCKETS }, () => []);
  const ids = [...list].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [id, e] of ids) lines[bucketOf(id)].push(`${id}:${e.v}\n`);
  return lines.map((l) => (l.length ? hex(l.join('')).slice(0, 16) : ''));
}

function put(set: string, env: Envelope) {   // from the server: it always wins
  const id = idOf(set, env.item);
  if (!id) return;
  let m = known.get(set);
  if (!m) known.set(set, (m = new Map()));
  const old = m.get(id);
  if (old && old.v === env.v) return;
  m.set(id, env);
  pending.get(set)?.delete(id);
  ownerOf(set)?.put(set, id, env);
}
function del(set: string, id: string) {
  const a = known.get(set)?.delete(id), b = pending.get(set)?.delete(id);
  if (a || b) ownerOf(set)?.del(set, id);
}

/** an item a phone sent us (P2P). Only if we don't have it; checked by its owner like any other.
 *  v = 0 means the server hasn't seen it yet (it isn't counted in our fingerprints). true = new */
export function fromPeer(set: string, env: Envelope): boolean {
  const id = idOf(set, env.item);
  if (!id || holds(set, id) || typeof env.v !== 'number' || env.v < 0) return false;
  let m = (env.v > 0 ? known : pending).get(set);
  if (!m) (env.v > 0 ? known : pending).set(set, (m = new Map()));
  m.set(id, env);
  ownerOf(set)?.put(set, id, env);
  return true;
}

/** do we hold this item (from the server or a peer)? */
export const holds = (set: string, id: string) => !!known.get(set)?.has(id) || !!pending.get(set)?.has(id);
/** the server's last signed proof for a set (phones pass it on with their copy) */
export const proofOf = (set: string) => proofs.get(set) ?? null;
/** the whole-set fingerprint, like the server's (server/app/sync/negentropy.c) */
export const totalOf = (fps: string[]) => hex(fps.map((f) => f + '\n').join('')).slice(0, 32);

// P2P: before asking the server for a set we have nothing of, ask people nearby (p2p/snapshot.ts).
// Then the server only has to say "same".
let beforeSync: ((set: string) => Promise<void>) | null = null;
export const setBeforeSync = (fn: (set: string) => Promise<void>) => { beforeSync = fn; };
async function syncSet(set: string) {
  if (beforeSync && !known.get(set)?.size) await beforeSync(set).catch(() => {});
  send({ t: 'sync', set, fp: fingerprints(set) });
}
function getIds(set: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += MAX_GET) send({ t: 'get', set, ids: ids.slice(i, i + MAX_GET) });
}

onMessage((m) => {
  const set: string = m.set;
  if (!set) return;
  if (m.proof && typeof m.proof.sig === 'string') proofs.set(set, m.proof);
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
      for (const [id, v] of theirs) if (have.get(id)?.v !== v) need.push(id);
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
  for (const s of added) void syncSet(s);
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

/** what we hold for a set right now (confirmed by the server) */
export const itemsOf = (set: string) => known.get(set) ?? new Map<string, Envelope>();
/** every set we want right now */
export const wantedSets = () => watching.slice();
