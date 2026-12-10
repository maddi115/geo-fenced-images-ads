// Gossip: a new post spreads from phone to phone (up to 4 hops), even with the server down.
// Each phone checks it first (signature, puzzle, expiry). A phone that IS connected to the
// server hands it on, so a post made offline reaches the server through someone else.
import { P2P } from '../app/config';
import { checkPost } from '../posts/post-signing';
import { isOnline } from '../sync/live';
import { fromPeer, holds, idOf, type Envelope } from '../sync/negentropy';
import { server } from '../sync/server-api';
import { envelopeOk } from './checks';
import { onPeerMessage, openLinks, sendTo } from './peers';

const seen = new Set<string>();
const handedOn = new Set<string>();

/** spread a post to the phones we're linked with */
export function spread(set: string, env: Envelope, hops = 0, except = '') {
  const id = idOf(set, env.item);
  seen.add(`${set}|${id}`);
  for (const p of openLinks()) if (p !== except) sendTo(p, { t: 'gossip', set, env, hops });
}

onPeerMessage(async (from, m) => {
  if (m.t !== 'gossip' || typeof m.set !== 'string' || !m.set.startsWith('a:') || !envelopeOk(m.set, m.env)) return;
  const hops = Number(m.hops) || 0, id = idOf(m.set, m.env.item), tag = `${m.set}|${id}`;
  if (seen.has(tag) || hops >= P2P.MAX_HOPS) return;
  seen.add(tag);
  if (seen.size > 5000) seen.clear();
  if (holds(m.set, id)) return;
  if ('reason' in (await checkPost(m.env.item))) return;     // not passed on unless it checks out
  const env: Envelope = { v: m.env.v > 0 ? m.env.v : 0, item: m.env.item, stamp: m.env.stamp };
  fromPeer(m.set, env);
  spread(m.set, env, hops + 1, from);
  // the server hasn't got it yet and we can reach the server: hand it on (it checks again)
  if (env.v === 0 && isOnline() && !handedOn.has(id)) { handedOn.add(id); void server.post(env.item); }
});
