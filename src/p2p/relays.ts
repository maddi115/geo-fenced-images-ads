// Finding each other through free public Nostr relays (like webtorrent-db's trackers).
// Relays only pass short "I'm here" notes and sealed setup messages between phones; nothing
// is stored there (we use Nostr's "ephemeral" kinds). Each visit gets a throwaway Nostr key;
// who you really are is proven inside, with your account key.
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { P2P } from '../app/config';

export const KIND_ROOM = 25050;    // "I'm here" in a room (tag t = the room's hashed name)
export const KIND_DIRECT = 25051;  // to one phone (tag p = its Nostr key): setup messages, mail, acks

export interface NostrEvent { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string }
export interface Filter { kinds: number[]; '#t'?: string[]; '#p'?: string[]; since?: number }

const enc = new TextEncoder();
const secret = schnorr.utils.randomSecretKey();
/** this visit's Nostr key (hex) */
export const myNostrKey = bytesToHex(schnorr.getPublicKey(secret));
/** a room's tag on the relays: hashed, so relays don't see zone ids or map squares */
export const roomTag = (room: string) => bytesToHex(sha256(enc.encode(`gfmap-room-1:${room}`))).slice(0, 32);

function makeEvent(kind: number, tags: string[][], content: string): NostrEvent {
  const created_at = Math.floor(Date.now() / 1000);
  const id = bytesToHex(sha256(enc.encode(JSON.stringify([0, myNostrKey, created_at, kind, tags, content]))));
  return { id, pubkey: myNostrKey, created_at, kind, tags, content, sig: bytesToHex(schnorr.sign(hexToBytes(id), secret)) };
}
function eventOk(e: NostrEvent): boolean {
  try {
    const id = bytesToHex(sha256(enc.encode(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));
    return id === e.id && schnorr.verify(hexToBytes(e.sig), hexToBytes(e.id), hexToBytes(e.pubkey));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- relays
interface Sub { id: string; filter: Filter; on: (e: NostrEvent) => void }
const subs = new Map<string, Sub>();
const sockets: { url: string; ws: WebSocket | null; tries: number }[] = [];
const seen = new Set<string>();
let started = false;

const fullUrl = (u: string) => (u.startsWith('/') ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${u}` : u);

function open(r: (typeof sockets)[number]) {
  let ws: WebSocket;
  try { ws = new WebSocket(fullUrl(r.url)); } catch { return; }
  r.ws = ws;
  ws.onopen = () => {
    r.tries = 0;
    for (const s of subs.values()) ws.send(JSON.stringify(['REQ', s.id, s.filter]));
  };
  ws.onmessage = (m) => {
    let msg: unknown[];
    try { msg = JSON.parse(String(m.data)); } catch { return; }
    if (msg[0] !== 'EVENT') return;
    const sub = subs.get(String(msg[1])), e = msg[2] as NostrEvent;
    if (!sub || !e || seen.has(e.id) || e.pubkey === myNostrKey) return;
    if (!eventOk(e)) return;
    seen.add(e.id);
    if (seen.size > 5000) seen.clear();
    sub.on(e);
  };
  ws.onclose = () => {
    if (r.ws !== ws) return;
    r.ws = null;
    setTimeout(() => open(r), Math.min(60_000, 2000 * 2 ** r.tries++));
  };
}

export function startRelays() {
  if (started || typeof window === 'undefined' || !P2P.ENABLED) return;
  started = true;
  for (const url of P2P.RELAYS) { const r = { url, ws: null, tries: 0 }; sockets.push(r); open(r); }
}

/** at least one relay is connected */
export const relaysUp = () => sockets.some((r) => r.ws?.readyState === WebSocket.OPEN);

export function publish(kind: number, tags: string[][], content: string): boolean {
  const e = makeEvent(kind, tags, content);
  let sent = false;
  for (const r of sockets) if (r.ws?.readyState === WebSocket.OPEN) { r.ws.send(JSON.stringify(['EVENT', e])); sent = true; }
  return sent;
}

/** listen for events; returns "stop" */
export function subscribe(filter: Filter, on: (e: NostrEvent) => void): () => void {
  startRelays();
  const id = Math.random().toString(36).slice(2, 12);
  subs.set(id, { id, filter, on });
  for (const r of sockets) if (r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify(['REQ', id, filter]));
  return () => {
    subs.delete(id);
    for (const r of sockets) if (r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify(['CLOSE', id]));
  };
}
