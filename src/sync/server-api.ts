// Every request the app makes to the server, in one place. The signed ones carry the time and
// your key, signed with your key (src/identity/keys.ts); the server checks the signature and
// that the time is within 5 minutes. The texts match server/app/ exactly.
import { getMyKeys, signText, verifyText } from '../identity/keys';
import { SERVER } from '../app/config';
import { ask, serverHello, type Answer } from './live';
import type { Stamp } from './negentropy';

async function signed(head: string, ...middle: (string | number)[]) {
  const keys = await getMyKeys();
  const at = Date.now();
  const sig = await signText([head, ...middle, at, keys.publicKey].join('\n'), keys);
  return { at, key: keys.publicKey, sig };
}

export const server = {
  post: (post: Record<string, unknown>) => ask({ t: 'post', post }),
  zone: (zone: Record<string, unknown>) => ask({ t: 'zone', zone }),
  member: (member: Record<string, unknown>) => ask({ t: 'member', member }),
  deletePost: async (id: string) => ask({ t: 'delete', id, ...(await signed('gfmap-delete-1', id)) }),
  wipePosts: async () => ask({ t: 'wipe', ...(await signed('gfmap-wipe-1')) }),
  deleteZone: async (id: string) => ask({ t: 'zone_delete', id, ...(await signed('gfmap-zone-delete-1', id)) }),
  leave: async (zoneId: string) => ask({ t: 'leave', zoneId, ...(await signed('gfmap-leave-1', zoneId)) }),
  // ----- P2P helpers: the mailbox for people we can't reach directly (server/app/p2p/mailbox.c)
  mailPut: (mail: Record<string, unknown>) => ask({ t: 'mail_put', mail }),
  mailGet: async () => ask({ t: 'mail_get', ...(await signed('gfmap-mail-get-1')) }),
  mailAck: async (ids: string[]) => ask({ t: 'mail_ack', ids, ...(await signed('gfmap-mail-ack-1', ids.join(','))) }),
  // ----- paid: only the server can make something paid (server/app/paid/README.md)
  paidSignIn: async () => ask({ t: 'paid_signin', ...(await signed('gfmap-paid-signin-1')) }),
  checkout: async (postId: string, kind: 'icon' | 'zone', cents: number) =>
    ask({ t: 'checkout', postId, kind, cents, ...(await signed('gfmap-checkout-1', postId, kind, cents)) }),
};

/** the server's key: pinned in config once deployed, else the one it told us */
export const serverKey = () => SERVER.KEY || serverHello()?.server || '';

/** a paid ad's stamp: signed by the server for this post */
export async function adStampOk(post: { id: string; kind: string }, s: Stamp | undefined): Promise<boolean> {
  if (!s || s.t !== 'ad' || s.postId !== post.id || s.kind !== post.kind || !serverKey()) return false;
  const text = `gfmap-paid-ad-1\n${post.id}\n${post.kind}\n${s.cents}\n${s.at}\n${s.test ? 1 : 0}`;
  return verifyText(serverKey(), s.sig, text);
}

/** a paid account's stamp: signed by the server for this key, still running */
export async function accountStampOk(key: string, s: Stamp | undefined, now = Date.now()): Promise<boolean> {
  if (!s || s.t !== 'account' || s.key !== key || typeof s.until !== 'number' || s.until <= now || !serverKey()) return false;
  return verifyText(serverKey(), s.sig, `gfmap-paid-account-1\n${key}\n${s.until}\n${s.test ? 1 : 0}`);
}

/** short, plain words for the server's reasons */
export function whyText(a: Answer): string {
  if (a.ok) return '';
  const words: Record<string, string> = {
    offline: 'No connection to the server. Try again in a moment.',
    'no-answer': 'The server did not answer. Try again.',
    'too-fast': 'Slow down: 10 posts a minute at most',
    'taken-over': 'A paid ad already covers that spot',
    'not-paid': 'That needs a paid account',
    'no-account': 'Sign in to the paid login again',
    'bad-price': 'The price changed. Reload the page.',
    'not-admin': 'Only the admin can do that',
    'not-yours': 'You can only delete your own posts',
    deleted: 'That was deleted',
    expired: 'That has run out',
    'from-future': "Your device's clock is wrong",
    'bad-signature': "Your device's clock may be wrong (or the signature failed)",
    'too-big': 'That is too big',
    'no-zone': 'That zone is gone',
    old: 'Out of date. Try again.',
  };
  return words[a.why] ?? `The server said no (${a.why})`;
}
