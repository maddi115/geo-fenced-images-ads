// Sealing chat messages and pokes (and P2P setup messages) so only the other person can read
// them: not the public relays, not our server. Uses the same account key as signing:
// your Ed25519 key turned into an X25519 key, shared secret -> HKDF -> AES-GCM.
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { fromBase64Url, mySecretSeed, toBase64Url } from './keys';

const enc = new TextEncoder();

async function keyWith(theirKey: string): Promise<CryptoKey> {
  const seed = mySecretSeed();
  if (!seed) throw new Error('no account key');
  const mine = ed25519.utils.toMontgomerySecret(seed);
  const theirs = ed25519.utils.toMontgomery(fromBase64Url(theirKey));
  const shared = x25519.getSharedSecret(mine, theirs);
  const raw = hkdf(sha256, shared, enc.encode('gfmap-box-1'), new Uint8Array(0), 32);
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** something only `theirKey` (and you) can open */
export async function seal(theirKey: string, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyWith(theirKey), enc.encode(JSON.stringify(value)));
  const out = new Uint8Array(12 + data.byteLength);
  out.set(iv);
  out.set(new Uint8Array(data), 12);
  return toBase64Url(out);
}

/** opens what `fromKey` sealed for you; null if it wasn't (or was changed) */
export async function open<T = unknown>(fromKey: string, box: string): Promise<T | null> {
  try {
    const raw = fromBase64Url(box);
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await keyWith(fromKey), raw.slice(12));
    return JSON.parse(new TextDecoder().decode(data)) as T;
  } catch {
    return null;
  }
}
