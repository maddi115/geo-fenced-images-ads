// Rooms: a zone page ("zone:<id>") or the map square in the middle of the screen
// ("area:a:x,y"). Phones say "I'm here" (signed) on the Nostr relays AND to our server
// (which also uses it to pick seeders). From the people in a room we pick a few to link
// with directly: everyone is split in pages of 13, linked in a ring both ways, plus 2 shortcuts.
import { createSignal } from 'solid-js';
import { P2P } from '../app/config';
import { getMyKeys, signText } from '../identity/keys';
import { isOnline, onConnected, onMessage, send } from '../sync/live';
import { announceOk, announceText, type Announce } from './checks';
import { KIND_ROOM, myNostrKey, publish, roomTag, subscribe } from './relays';
import { ensureLinks } from './peers';
import { setSeeding } from './seeding';

export interface Peer extends Announce { seen: number; viaServer: boolean }

/** this visit's id (a new one each time the page opens) */
export const myPeerId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join('');

const rooms = new Map<string, Map<string, Peer>>();   // room -> peer id -> peer
const stops = new Map<string, () => void>();          // room -> stop listening on the relays
const wanted = new Map<string, string[]>();           // group -> rooms
const lastReply = new Map<string, number>();          // room -> when we last answered a newcomer
const [version, setVersion] = createSignal(0);
const changed = () => { setVersion((v) => v + 1); relink(); };
/** goes up whenever someone comes or goes (for screens) */
export { version as roomsVersion };

export const peersIn = (room: string): Peer[] => [...(rooms.get(room)?.values() ?? [])];
/** any peer we know by its id, in any room */
export function peerById(id: string): Peer | null {
  for (const r of rooms.values()) { const p = r.get(id); if (p) return p; }
  return null;
}
/** the peers of a person (their account key), newest first */
export const peersOfKey = (key: string): Peer[] =>
  [...rooms.values()].flatMap((r) => [...r.values()]).filter((p) => p.key === key).sort((a, b) => b.seen - a.seen);
export const myRooms = () => [...rooms.keys()];

async function announce(room: string) {
  const keys = await getMyKeys();
  const a = { room, peer: myPeerId, key: keys.publicKey, n: myNostrKey, at: Date.now() };
  const sig = await signText(announceText(a), keys);
  publish(KIND_ROOM, [['t', roomTag(room)]], JSON.stringify({ ...a, sig }));
  send({ t: 'room_join', ...a, sig });
}

function upsert(a: Announce, viaServer: boolean) {
  if (a.peer === myPeerId) return;
  let r = rooms.get(a.room);
  if (!r) return;                                 // a room we're not in
  const old = r.get(a.peer);
  r.set(a.peer, { ...a, seen: Date.now(), viaServer: viaServer || !!old?.viaServer, seed: a.seed ?? old?.seed });
  if (old) return;
  changed();
  // someone new: say "I'm here" back soon, so they don't wait for our next one
  if (!viaServer && Date.now() - (lastReply.get(a.room) ?? 0) > 5000) {
    lastReply.set(a.room, Date.now());
    setTimeout(() => { if (rooms.has(a.room)) void announce(a.room); }, 200 + Math.random() * 800);
  }
}

function join(room: string) {
  rooms.set(room, new Map());
  stops.set(room, subscribe({ kinds: [KIND_ROOM], '#t': [roomTag(room)], since: Math.floor(Date.now() / 1000) - 60 }, async (e) => {
    let a: Partial<Announce> | null = null;
    try { a = JSON.parse(e.content); } catch { return; }
    if (a?.room === room && a.n === e.pubkey && (await announceOk(a))) upsert(a as Announce, false);
  }));
  void announce(room);
}
function leave(room: string) {
  stops.get(room)?.();
  stops.delete(room);
  rooms.delete(room);
  setSeeding(room, false);
  send({ t: 'room_leave', room });
  changed();
}

/** the rooms one part of the app wants (the open zone page, the map's middle square) */
export function wantRooms(group: string, list: string[]) {
  if (!P2P.ENABLED) return;
  wanted.set(group, list);
  const all = new Set([...wanted.values()].flat());
  for (const r of [...rooms.keys()]) if (!all.has(r)) leave(r);
  for (const r of all) if (!rooms.has(r)) join(r);
}

// who to link with directly: pages of PAGE_SIZE, ring both ways + shortcuts
function relink() {
  const want = new Map<string, Peer>();
  for (const [room, r] of rooms) {
    const ids = [...r.keys(), myPeerId].sort();
    const me = ids.indexOf(myPeerId), size = P2P.PAGE_SIZE;
    const page = Math.floor(me / size), start = page * size, inPage = ids.slice(start, start + size);
    const at = me - start, pick: string[] = [];
    if (inPage.length > 1) {
      pick.push(inPage[(at + 1) % inPage.length], inPage[(at - 1 + inPage.length) % inPage.length]);
      if (inPage.length > 4) pick.push(inPage[(at + Math.floor(inPage.length / 2)) % inPage.length]);
    }
    const next = ids[(page + 1) * size + at] ?? ids[(page + 1) * size];   // shortcut to the next page
    if (next) pick.push(next);
    for (const id of pick.slice(0, P2P.MAX_LINKS)) if (id !== myPeerId && r.get(id)) want.set(id, { ...r.get(id)!, room });
  }
  ensureLinks(want);
}

// the server's list (it checked the signatures) and its seeding requests
onMessage((m) => {
  if (m.t === 'room' && rooms.has(m.room)) {
    for (const p of m.peers ?? []) upsert({ ...p, room: m.room }, true);
    let gone = false;
    for (const id of m.gone ?? []) gone = rooms.get(m.room)!.delete(id) || gone;
    if (gone) changed();
  }
  if (m.t === 'seed' && rooms.has(m.room)) setSeeding(m.room, !!m.on);
});
// after a reconnect, tell the server our rooms again
onConnected(() => { for (const r of rooms.keys()) void announce(r); });

// "still here" now and then; forget people not heard from
if (typeof window !== 'undefined')
  setInterval(() => {
    for (const r of rooms.keys()) void announce(r);
    const now = Date.now();
    let gone = false;
    for (const r of rooms.values())
      for (const [id, p] of r) if (!p.viaServer && now - p.seen > P2P.GONE_AFTER_MS) { r.delete(id); gone = true; }
      else if (p.viaServer && !isOnline() && now - p.seen > P2P.GONE_AFTER_MS) { r.delete(id); gone = true; }
    if (gone) changed();
  }, P2P.ANNOUNCE_MS);
