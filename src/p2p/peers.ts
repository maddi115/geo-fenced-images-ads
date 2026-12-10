// Direct phone-to-phone links (WebRTC data channels). The setup messages are sealed for the
// other phone (identity/box.ts) and go through the Nostr relays, or our server if the relays
// are down (server/app/p2p/intro.c). Free Google STUN servers help phones find a way through;
// if no direct way works (strict networks), messages go through our server instead
// (server/app/p2p/fallback.c), which is the last resort.
import { P2P } from '../app/config';
import { getMyKeys } from '../identity/keys';
import { open, seal } from '../identity/box';
import { isOnline, onMessage, send as sendServer } from '../sync/live';
import { peerAllows, peerIdOk } from './checks';
import { KIND_DIRECT, myNostrKey, publish, relaysUp, subscribe } from './relays';
import { myPeerId, peerById, type Peer } from './rooms';

export type PeerMsg = { t: string; [k: string]: any };
interface Link { peer: string; key: string; room: string; pc: RTCPeerConnection; dc: RTCDataChannel; open: boolean; failed: boolean; ice: RTCIceCandidateInit[]; remoteSet: boolean }

const links = new Map<string, Link>();
const handlers = new Set<(from: string, m: PeerMsg, key: string) => void>();
const MAX_OPEN = 10;
const CHUNK = 15_000;

/** every message from another phone (direct, or passed on by the server) */
export const onPeerMessage = (fn: (from: string, m: PeerMsg, key: string) => void) => { handlers.add(fn); return () => handlers.delete(fn); };
/** peers with an open direct link */
export const openLinks = () => [...links.values()].filter((l) => l.open).map((l) => l.peer);
export const linkOf = (peer: string) => links.get(peer) ?? null;

// ---------------------------------------------------------------- setup messages
async function sendSignal(p: Peer, data: unknown) {
  const keys = await getMyKeys();
  const payload = { from: myPeerId, key: keys.publicKey, room: p.room, n: myNostrKey, box: await seal(p.key, data) };
  if (relaysUp() && p.n && publish(KIND_DIRECT, [['p', p.n]], JSON.stringify({ t: 'sig', ...payload }))) return;
  sendServer({ t: 'signal', room: p.room, to: p.peer, data: JSON.stringify(payload) });
}

async function onSignal(raw: any) {
  if (!raw || !peerIdOk(raw.from) || typeof raw.box !== 'string' || typeof raw.key !== 'string' || !peerAllows(raw.from, 2)) return;
  const data = await open<any>(raw.key, raw.box);   // opens only if it really came from that account
  if (!data) return;
  const p = peerById(raw.from);
  if (!p || p.key !== raw.key) return;               // only people in our rooms
  if (data.t === 'hi') { if (myPeerId < p.peer && !links.has(p.peer)) void connect(p); return; }
  let l = links.get(p.peer);
  if (data.t === 'offer') {
    if (l && myPeerId < p.peer) return;              // we offered too: ours wins (lower id)
    if (l) close(p.peer);
    if (links.size >= MAX_OPEN) return;
    l = makeLink(p);
    await l.pc.setRemoteDescription(data.sdp);
    l.remoteSet = true;
    for (const c of l.ice.splice(0)) await l.pc.addIceCandidate(c).catch(() => {});
    await l.pc.setLocalDescription(await l.pc.createAnswer());
    void sendSignal(p, { t: 'answer', sdp: l.pc.localDescription });
  } else if (data.t === 'answer' && l && !l.remoteSet) {
    await l.pc.setRemoteDescription(data.sdp);
    l.remoteSet = true;
    for (const c of l.ice.splice(0)) await l.pc.addIceCandidate(c).catch(() => {});
  } else if (data.t === 'ice' && l) {
    if (l.remoteSet) await l.pc.addIceCandidate(data.c).catch(() => {});
    else l.ice.push(data.c);
  }
}

// ---------------------------------------------------------------- links
const parts = new Map<string, string[]>();
function deliver(from: string, text: string, key: string) {
  let m: PeerMsg;
  try { m = JSON.parse(text); } catch { return; }
  if (m.t === 'chunk') {
    const list = parts.get(m.id) ?? [];
    list[m.i] = m.d;
    parts.set(m.id, list);
    if (list.filter((x) => x !== undefined).length < m.n || m.n > 300) return;
    parts.delete(m.id);
    return deliver(from, list.join(''), key);
  }
  if (!peerAllows(from)) return;
  for (const fn of handlers) fn(from, m, key);
}

function makeLink(p: Peer): Link {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: [...P2P.STUN] }] });
  const dc = pc.createDataChannel('gfmap', { negotiated: true, id: 0, ordered: true });
  const l: Link = { peer: p.peer, key: p.key, room: p.room, pc, dc, open: false, failed: false, ice: [], remoteSet: false };
  links.set(p.peer, l);
  pc.onicecandidate = (e) => { if (e.candidate) void sendSignal(p, { t: 'ice', c: e.candidate.toJSON() }); };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed') { l.failed = true; close(p.peer); failedPeers.add(p.peer); }
    if (pc.connectionState === 'closed' || pc.connectionState === 'disconnected') l.open = false;
  };
  dc.onopen = () => { l.open = true; for (const fn of openHandlers) fn(p.peer); };
  dc.onclose = () => { l.open = false; };
  dc.onmessage = (e) => deliver(p.peer, String(e.data), p.key);
  return l;
}

async function connect(p: Peer) {
  if (links.has(p.peer) || links.size >= MAX_OPEN) return;
  const l = makeLink(p);
  await l.pc.setLocalDescription(await l.pc.createOffer());
  void sendSignal(p, { t: 'offer', sdp: l.pc.localDescription });
}

function close(peer: string) {
  const l = links.get(peer);
  if (!l) return;
  links.delete(peer);
  try { l.dc.close(); l.pc.close(); } catch { /* already closed */ }
}

const failedPeers = new Set<string>();   // no direct way: use the server for these
const openHandlers = new Set<(peer: string) => void>();
/** a direct link just opened (e.g. to ask for a copy right away) */
export const onLinkOpen = (fn: (peer: string) => void) => { openHandlers.add(fn); return () => openHandlers.delete(fn); };

/** keep exactly these links (rooms.ts decides). The lower id makes the offer. */
export function ensureLinks(want: Map<string, Peer>) {
  for (const id of [...links.keys()]) if (!want.has(id)) close(id);
  for (const [id, p] of want) {
    if (links.has(id) || failedPeers.has(id)) continue;
    if (myPeerId < id) void connect(p);
    else void sendSignal(p, { t: 'hi' });
  }
}

/** send to one phone: directly if linked, else through our server (if we share a room).
 *  Returns how it went: 'direct', 'server' or false. */
export function sendTo(peer: string, m: PeerMsg): 'direct' | 'server' | false {
  const text = JSON.stringify(m);
  const l = links.get(peer);
  if (l?.open && l.dc.readyState === 'open') {
    if (text.length <= CHUNK) l.dc.send(text);
    else {
      const id = Math.random().toString(36).slice(2, 10), n = Math.ceil(text.length / CHUNK);
      for (let i = 0; i < n; i++) l.dc.send(JSON.stringify({ t: 'chunk', id, i, n, d: text.slice(i * CHUNK, (i + 1) * CHUNK) }));
    }
    return 'direct';
  }
  const p = peerById(peer);
  if (p && isOnline() && text.length <= 60_000 && sendServer({ t: 'relay', room: p.room, to: peer, data: text })) return 'server';
  return false;
}

// setup messages from the relays (to this visit's Nostr key) and from the server
if (typeof window !== 'undefined' && P2P.ENABLED) {
  subscribe({ kinds: [KIND_DIRECT], '#p': [myNostrKey], since: Math.floor(Date.now() / 1000) - 10 }, (e) => {
    let raw: any;
    try { raw = JSON.parse(e.content); } catch { return; }
    if (raw?.t === 'sig') void onSignal(raw);
    else for (const fn of directHandlers) fn(raw, e.pubkey);
  });
}
onMessage((m) => {
  if (m.t === 'signal') { try { void onSignal(JSON.parse(m.data)); } catch { /* broken */ } }
  if (m.t === 'relay' && peerIdOk(m.from)) {
    const p = peerById(m.from);
    if (p) deliver(m.from, String(m.data), p.key);
  }
});

// other direct relay messages (mail, acks), for messages.ts
const directHandlers = new Set<(raw: any, nostrKey: string) => void>();
export const onRelayDirect = (fn: (raw: any, nostrKey: string) => void) => { directHandlers.add(fn); return () => directHandlers.delete(fn); };
