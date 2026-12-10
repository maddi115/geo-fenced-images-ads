// The one live connection to the server (server/app/main.c), like webtorrent-db's tracker link.
// - reconnects by itself (1 s, 2 s, 4 s… up to 30 s), and right away when the phone wakes up,
//   comes back online, or the tab is shown again
// - big messages go in pieces (the server reads 4 KB at a time); big replies come squeezed
// - replies are handled strictly in order, even the squeezed ones
import { createSignal } from 'solid-js';
import { SERVER } from '../app/config';
import { PART_BYTES, PROTO_VERSION, type RecvType, type SendType } from './gen/protocol';

export type ServerMsg = { t: RecvType; [k: string]: any };
export interface Hello { v: number; server: string; now: number; dev: boolean; admins: string[] }

const [online, setOnline] = createSignal(false);
const [hello, setHello] = createSignal<Hello | null>(null);
export { online, hello };
// plain copies for code outside the screens (Solid 2 signals show a new value only after the
// update runs, and these are read right after a reconnect)
let helloNow: Hello | null = null;
let onlineNow = false;
export const serverHello = () => helloNow;
export const isOnline = () => onlineNow;

const listeners = new Set<(m: ServerMsg) => void>();
const onConnect = new Set<() => void>();
/** every message from the server */
export const onMessage = (fn: (m: ServerMsg) => void) => { listeners.add(fn); return () => listeners.delete(fn); };
/** after each (re)connect: send what the server should know again (watch list, catch-up) */
export const onConnected = (fn: () => void) => { onConnect.add(fn); return () => onConnect.delete(fn); };

let ws: WebSocket | null = null;
let tries = 0;
let retryTimer = 0;
let lastTick = Date.now();
let started = false;

function url() {
  if (SERVER.URL) return SERVER.URL;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

// ---------------------------------------------------------------- receiving, in order
let chain: Promise<void> = Promise.resolve();
const parts = new Map<string, Uint8Array[]>();

const fromB64u = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
async function inflate(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

async function handle(data: string | ArrayBuffer) {
  let m: ServerMsg = JSON.parse(typeof data === 'string' ? data : await inflate(new Uint8Array(data)));
  if (m.t === 'part') {
    const list = parts.get(m.id) ?? [];
    list[m.i] = fromB64u(m.d);
    parts.set(m.id, list);
    if (list.filter(Boolean).length < m.n) return;
    parts.delete(m.id);
    const all = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of list) { all.set(p, at); at += p.length; }
    m = JSON.parse(m.z ? await inflate(all) : new TextDecoder().decode(all));
  }
  if (m.t === 'hi') {
    helloNow = { v: m.v, server: m.server, now: m.now, dev: !!m.dev, admins: m.admins ?? [] };
    setHello(helloNow);
    tries = 0;
    onlineNow = true;
    setOnline(true);
    for (const fn of onConnect) fn();
  }
  if (m.t === 'no' && m.why === 'old-app') { location.reload(); return; }   // the server was updated
  for (const fn of listeners) fn(m);
}

// ---------------------------------------------------------------- connecting
function connect() {
  clearTimeout(retryTimer);
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const sock = new WebSocket(url());
  sock.binaryType = 'arraybuffer';
  ws = sock;
  sock.onopen = () => sock.send(JSON.stringify({ t: 'hello', v: PROTO_VERSION }));
  sock.onmessage = (e) => {
    chain = chain.then(() => handle(e.data)).catch((err) => console.warn('server message', err));
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    ws = null;
    onlineNow = false;
    setOnline(false);
    parts.clear();
    const wait = Math.min(SERVER.RECONNECT_MAX_MS, 1000 * 2 ** tries++) * (0.75 + Math.random() * 0.5);
    retryTimer = window.setTimeout(connect, wait);
  };
}

/** try again now (woke up, back online, tab shown) */
function reconnectNow(force = false) {
  if (force && ws) { const old = ws; ws = null; old.onclose = null; old.close(); onlineNow = false; setOnline(false); }
  tries = 0;
  connect();
}

export function startLive() {
  if (started || typeof window === 'undefined') return;
  started = true;
  connect();
  window.addEventListener('online', () => reconnectNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !online()) reconnectNow(); });
  window.addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) reconnectNow(true); });
  // after sleep the old socket can look open but be dead: a big gap in this timer means we slept
  setInterval(() => {
    const now = Date.now();
    if (now - lastTick > 15_000) reconnectNow(true);
    lastTick = now;
  }, 5_000);
}

// ---------------------------------------------------------------- sending
const toB64u = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
};

/** false = not connected (nothing was sent) */
export function send(m: { t: SendType; [k: string]: unknown }): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN || (!onlineNow && m.t !== 'hello')) return false;
  const text = JSON.stringify(m);
  if (text.length <= PART_BYTES) { ws.send(text); return true; }
  const bytes = new TextEncoder().encode(text);
  const piece = Math.floor((PART_BYTES * 3) / 4); // base64 makes it 4/3 bigger
  const n = Math.ceil(bytes.length / piece);
  const id = Math.random().toString(36).slice(2, 10);
  for (let i = 0; i < n; i++) ws.send(JSON.stringify({ t: 'part', id, i, n, d: toB64u(bytes.subarray(i * piece, (i + 1) * piece)) }));
  return true;
}

// ---------------------------------------------------------------- asking (with an answer)
let nextRid = 1;
export type Answer = { ok: true; [k: string]: any } | { ok: false; why: string };

/** sends a request and waits for its ok/no. Waits for the connection first (up to the timeout). */
export function ask(m: { t: SendType; [k: string]: unknown }, timeoutMs: number = SERVER.REQUEST_TIMEOUT_MS): Promise<Answer> {
  return new Promise((resolve) => {
    const rid = nextRid++;
    let done = false;
    const finish = (a: Answer) => { if (done) return; done = true; stop(); stopConn(); clearTimeout(timer); resolve(a); };
    const stop = onMessage((r) => {
      if ((r.t === 'ok' || r.t === 'no') && r.rid === rid) {
        const { t, rid: _r, ...rest } = r;
        finish(t === 'ok' ? { ok: true, ...rest } : { ok: false, why: String(rest.why) });
      }
    });
    const trySend = () => send({ ...m, rid });
    const stopConn = onConnected(() => { trySend(); });   // (re)connected: send it then
    const timer = setTimeout(() => finish({ ok: false, why: onlineNow ? 'no-answer' : 'offline' }), timeoutMs);
    startLive();
    trySend();
  });
}
