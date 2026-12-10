// Everything that comes from another phone is checked here first: "I'm here" notes, the
// server's proofs, chat mail, and how much one phone may send. Posts, zones and profiles are
// checked by their stores like everything else (signature, anti-spam puzzle, expiry), and a
// paid ad or ★ PAID profile without the server's stamp is dropped there: phones can never
// make something paid.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { isPublicKey, isSignature, verifyText } from '../identity/keys';
import { fingerprintsOf, idOf, totalOf, type Envelope, type Proof } from '../sync/negentropy';
import { serverKey } from '../sync/server-api';

export interface Announce { room: string; peer: string; key: string; n: string; at: number; sig: string; seed?: boolean }
export const announceText = (a: Omit<Announce, 'sig'>) => `gfmap-peer-1\n${a.room}\n${a.peer}\n${a.n}\n${a.at}\n${a.key}`;

const roomOk = (r: unknown) => typeof r === 'string' && /^(zone:[0-9a-f]{32}|area:a:\d{1,4},\d{1,4})$/.test(r);
export const setOk = (s: unknown) => typeof s === 'string' && /^(zones|m:[0-9a-f]{32}|a:\d{1,4},\d{1,4})$/.test(s);
export const peerIdOk = (p: unknown) => typeof p === 'string' && /^[A-Za-z0-9_-]{8,24}$/.test(p);

/** a signed "I'm here", at most 2 minutes old */
export async function announceOk(a: Partial<Announce> | null): Promise<boolean> {
  if (!a || !roomOk(a.room) || !peerIdOk(a.peer) || !isPublicKey(a.key) || !isSignature(a.sig)) return false;
  if (typeof a.n !== 'string' || !/^[0-9a-f]{0,64}$/.test(a.n) || typeof a.at !== 'number') return false;
  if (Math.abs(Date.now() - a.at) > 120_000) return false;
  return verifyText(a.key, a.sig, announceText(a as Announce));
}

/** a copy of a set from a phone: is it exactly what the server signed? (then it's complete) */
export async function copyMatchesProof(set: string, envs: Envelope[], proof: Proof | null): Promise<boolean> {
  if (!proof || !serverKey() || typeof proof.sig !== 'string') return false;
  if (proof.key && proof.key !== serverKey()) return false;
  const text = `gfmap-proof-1\n${set}\n${proof.count}\n${proof.fp}\n${proof.at}`;
  if (!(await verifyText(serverKey(), proof.sig, text))) return false;
  const list = envs.map((e) => [idOf(set, e.item), e] as [string, Envelope]);
  return proof.count === list.length && totalOf(fingerprintsOf(list)) === proof.fp;
}

export interface Mail { id: string; from: string; to: string; at: number; box: string; sig: string }
export const mailText = (m: Omit<Mail, 'sig'>) =>
  `gfmap-mail-1\n${m.id}\n${m.from}\n${m.to}\n${m.at}\n${bytesToHex(sha256(new TextEncoder().encode(m.box)))}`;
/** chat mail signed by who it says it's from (same text the server checks) */
export async function mailOk(m: Partial<Mail> | null): Promise<boolean> {
  if (!m || typeof m.id !== 'string' || !/^[0-9a-f]{32}$/.test(m.id) || !isPublicKey(m.from) || !isPublicKey(m.to)) return false;
  if (typeof m.box !== 'string' || m.box.length > 6000 || typeof m.at !== 'number' || !isSignature(m.sig)) return false;
  return verifyText(m.from, m.sig, mailText(m as Mail));
}

/** a shaped envelope for a set */
export const envelopeOk = (set: unknown, e: any): e is Envelope =>
  setOk(set) && !!e && typeof e === 'object' && typeof e.v === 'number' && !!e.item && typeof e.item === 'object';

// each phone may send about 60 messages a second (bursts of 200); more and it's ignored
const buckets = new Map<string, { t: number; tokens: number }>();
export function peerAllows(peer: string, cost = 1): boolean {
  const now = Date.now();
  const b = buckets.get(peer) ?? { t: now, tokens: 200 };
  b.tokens = Math.min(200, b.tokens + ((now - b.t) / 1000) * 60);
  b.t = now;
  buckets.set(peer, b);
  if (b.tokens < cost) return false;
  b.tokens -= cost;
  return true;
}
