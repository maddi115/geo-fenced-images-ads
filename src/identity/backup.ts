// "Save my account": your account is a key made in this browser (no email, no password).
// Clearing the browser loses it, so this gives you a code to keep. Paste it on another device
// (or after clearing) to get the same account back: same name on your posts, same profile.
import { fromBase64Url, restoreAccount, savedAccount, toBase64Url } from './keys';
import { username } from './profile';

const PREFIX = 'gfmap-account-1:';

/** the code to keep somewhere safe (it IS your account: don't share it) */
export function backupCode(): string | null {
  const a = savedAccount();
  if (!a) return null;
  // (names can have emoji, so encode the text as UTF-8 first)
  return PREFIX + toBase64Url(new TextEncoder().encode(JSON.stringify({ k: a.privateKey, p: a.publicKey, n: username() })));
}

/** use a saved code: true = done (reload the page) */
export async function useBackupCode(code: string): Promise<{ ok: boolean; why?: string; name?: string }> {
  const t = code.trim();
  if (!t.startsWith(PREFIX)) return { ok: false, why: "That isn't an account code" };
  try {
    const v = JSON.parse(new TextDecoder().decode(fromBase64Url(t.slice(PREFIX.length).replace(/\s+/g, ''))));
    if (!(await restoreAccount(String(v.k), String(v.p)))) return { ok: false, why: "That code doesn't work" };
    if (typeof v.n === 'string') {
      try { localStorage.setItem('geofence-studio:username:v1', v.n); } catch { /* the name can be set again */ }
    }
    return { ok: true, name: v.n };
  } catch {
    return { ok: false, why: "That code is broken (copy all of it)" };
  }
}
