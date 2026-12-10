// Chat messages and pokes, sealed so only the other person can read them (identity/box.ts),
// signed so nobody can fake who sent them. They try the fastest way first:
//   1. a direct link to them (if we're linked)            -> they say "got it"
//   2. the Nostr relays, if they're in one of our rooms   -> they say "got it"
//   3. our server's mailbox (server/app/p2p/mailbox.c)    -> kept until they're back (30 days)
import { getMyKeys, signText } from '../identity/keys';
import { open, seal } from '../identity/box';
import { isOnline, onConnected, onMessage } from '../sync/live';
import { server } from '../sync/server-api';
import { mailOk, mailText, type Mail } from './checks';
import { linkOf, onPeerMessage, onRelayDirect, sendTo } from './peers';
import { KIND_DIRECT, myNostrKey, publish, relaysUp } from './relays';
import { peersOfKey } from './rooms';

export type Payload = { k: 'chat'; text: string; name: string } | { k: 'poke'; name: string };
type Received = { id: string; from: string; at: number; payload: Payload };

const receivers = new Set<(r: Received) => void>();
/** messages and pokes for me (each one once) */
export const onMail = (fn: (r: Received) => void) => { receivers.add(fn); return () => receivers.delete(fn); };

const acks = new Map<string, () => void>();
const gotIds = new Set<string>();
const hex32 = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

const waitAck = (id: string, ms: number) =>
  new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => { acks.delete(id); resolve(false); }, ms);
    acks.set(id, () => { clearTimeout(timer); acks.delete(id); resolve(true); });
  });

/** send a chat message or poke. `id` (32 hex) is kept, so trying again never doubles it.
 *  Returns how it went: 'direct', 'relay', 'server', or false (try again later) */
export async function sendMail(to: string, payload: Payload, id: string = hex32()): Promise<'direct' | 'relay' | 'server' | false> {
  const keys = await getMyKeys();
  const base = { id, from: keys.publicKey, to, at: Date.now(), box: await seal(to, payload) };
  const mail: Mail = { ...base, sig: await signText(mailText(base), keys) };
  const peers = peersOfKey(to);
  // 1. directly
  for (const p of peers)
    if (linkOf(p.peer)?.open && sendTo(p.peer, { t: 'mail', mail }) === 'direct' && (await waitAck(id, 3000))) return 'direct';
  // 2. through the relays, to wherever they are right now
  if (relaysUp())
    for (const p of peers.filter((x) => x.n).slice(0, 2))
      if (publish(KIND_DIRECT, [['p', p.n]], JSON.stringify({ t: 'mail', mail, n: myNostrKey })) && (await waitAck(id, 4000))) return 'relay';
  // 3. the server keeps it for them
  const a = await server.mailPut({ ...mail });
  return a.ok ? 'server' : false;
}

async function receive(mail: unknown, ack: (id: string) => void) {
  const me = (await getMyKeys()).publicKey;
  if (!(await mailOk(mail as Mail))) return;
  const m = mail as Mail;
  if (m.to !== me) return;
  ack(m.id);                               // got it (even a repeat: they may not have heard the first "got it")
  if (gotIds.has(m.id)) return;
  const payload = await open<Payload>(m.from, m.box);
  if (!payload || (payload.k !== 'chat' && payload.k !== 'poke') || typeof payload.name !== 'string') return;
  gotIds.add(m.id);
  for (const fn of receivers) fn({ id: m.id, from: m.from, at: m.at, payload });
}

// 1. directly
onPeerMessage((from, m) => {
  if (m.t === 'mail') void receive(m.mail, (id) => sendTo(from, { t: 'mailack', id }));
  if (m.t === 'mailack' && typeof m.id === 'string') acks.get(m.id)?.();
});
// 2. relays
onRelayDirect((raw, nostrKey) => {
  if (raw?.t === 'mail') void receive(raw.mail, (id) => publish(KIND_DIRECT, [['p', nostrKey]], JSON.stringify({ t: 'mailack', id })));
  if (raw?.t === 'mailack' && typeof raw.id === 'string') acks.get(raw.id)?.();
});
// 3. the server's mailbox: ask when connected; new ones come live after that
let toAck: string[] = [];
let ackTimer = 0;
onMessage((m) => {
  if (m.t !== 'mail' || !Array.isArray(m.items)) return;
  for (const item of m.items)
    void receive(item, (id) => {
      toAck.push(id);
      clearTimeout(ackTimer);
      ackTimer = window.setTimeout(() => { const ids = toAck.splice(0, 500); if (ids.length) void server.mailAck(ids); }, 400);
    });
});
onConnected(() => { setTimeout(() => { if (isOnline()) void server.mailGet(); }, 200); });
