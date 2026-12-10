// Loading from people first: before asking the server for a set we have nothing of (a map
// square, the zones, a zone's profiles), ask a linked phone (seeders first) for its copy. If
// the copy matches the server's signed proof it's complete; either way every item is checked
// by its store, and then the server only has to answer "same" (a few bytes).
import { P2P } from '../app/config';
import { fromPeer, itemsOf, proofOf, setBeforeSync, type Envelope } from '../sync/negentropy';
import { copyMatchesProof, envelopeOk, setOk } from './checks';
import { onLinkOpen, onPeerMessage, openLinks, sendTo } from './peers';
import { myRooms, peerById, peersIn } from './rooms';
import { maySendCopy } from './seeding';

const waiting = new Map<string, (m: any) => void>();
export const stats = { fromPeers: 0, complete: 0 };
const startedAt = Date.now();

function pickPeer(): string | null {
  const open = openLinks();
  return open.find((p) => peerById(p)?.seed) ?? open[0] ?? null;
}

async function askPeers(set: string): Promise<void> {
  if (!P2P.ENABLED) return;
  let peer = pickPeer();
  if (!peer) {
    // people are in our rooms but links are still opening (or the page just opened and we
    // don't know yet): wait a moment for a link
    if (!myRooms().some((r) => peersIn(r).length) && Date.now() - startedAt > 4000) return;
    peer = await new Promise<string | null>((resolve) => {
      const stop = onLinkOpen((p) => { stop(); resolve(p); });
      setTimeout(() => { stop(); resolve(null); }, P2P.SNAPSHOT_WAIT_MS);
    });
    if (!peer) return;
  }
  const rid = Math.random().toString(36).slice(2, 10);
  const reply = await new Promise<any>((resolve) => {
    waiting.set(rid, resolve);
    if (!sendTo(peer!, { t: 'snap?', set, rid })) resolve(null);
    setTimeout(() => resolve(null), P2P.SNAPSHOT_WAIT_MS);
  });
  waiting.delete(rid);
  if (!reply || !Array.isArray(reply.items)) return;
  const items = (reply.items as unknown[]).filter((e): e is Envelope => envelopeOk(set, e) && (e as Envelope).v > 0);
  if (await copyMatchesProof(set, items, reply.proof)) stats.complete++;
  for (const e of items) fromPeer(set, e);
  stats.fromPeers += items.length;
}
setBeforeSync(askPeers);

onPeerMessage((from, m) => {
  if (m.t === 'snap' && typeof m.rid === 'string') { waiting.get(m.rid)?.(m); return; }
  if (m.t !== 'snap?' || !setOk(m.set) || typeof m.rid !== 'string') return;
  const items = [...itemsOf(m.set).values()];
  if (!items.length || !maySendCopy()) { sendTo(from, { t: 'snap', rid: m.rid, set: m.set, items: [] }); return; }
  sendTo(from, { t: 'snap', rid: m.rid, set: m.set, items: items.slice(0, 2000), proof: proofOf(m.set) });
});
