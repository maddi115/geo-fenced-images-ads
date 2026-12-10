// Paid account state: sign in (placeholder Google), sign out, the 24-hour rule
// (no purchase in 24 h = the paid account is deleted), and "bought something".
// The SERVER keeps the real account (server/app/paid/accounts.c) and signs a stamp for it:
// that stamp is what shows your ★ PAID badge to others. This file keeps a copy for the screens.

import { createSignal } from 'solid-js';
import { PAID } from '../app/config';
import { PaidAccountSchema, type PaidAccount } from './paid-types';
import { server, whyText } from '../sync/server-api';
import { onConnected } from '../sync/live';

const KEY = 'geofence-studio:paid-account:v1';
const HOUR = 60 * 60 * 1000;

const [account, setAccount] = createSignal<PaidAccount | null>(null);
const [loginOpen, setLoginOpen] = createSignal(false);
const [notice, setNotice] = createSignal(''); // e.g. "your paid account was deleted"
const [now, setNow] = createSignal(Date.now()); // ticks once a minute while a countdown runs

export { account, loginOpen, notice, now };

function save(a: PaidAccount | null) {
  try {
    if (a) localStorage.setItem(KEY, JSON.stringify(a));
    else localStorage.removeItem(KEY);
  } catch {
    // still works until the page closes
  }
}

/** the 24-hour rule: nothing bought in time = deleted */
function expired(a: PaidAccount, t = Date.now()) {
  return a.boughtAt === null && t >= a.deleteAt;
}

function deleteForNoPurchase() {
  save(null);
  setAccount(null);
  setNotice(`Your paid account was deleted: nothing was bought within ${PAID.DELETE_AFTER_HOURS} hours.`);
}

// one small timer, only while a countdown is running
let timer = 0;
function keepTime() {
  clearInterval(timer);
  const a = account();
  if (!a || a.boughtAt !== null) return;
  timer = window.setInterval(() => {
    const t = Date.now();
    setNow(t);
    const cur = account();
    if (!cur || cur.boughtAt !== null) clearInterval(timer);
    else if (expired(cur, t)) { clearInterval(timer); deleteForNoPurchase(); }
  }, 60_000);
}

function init() {
  try {
    const r = PaidAccountSchema.safeParse(JSON.parse(localStorage.getItem(KEY) || 'null'));
    if (!r.success) return;
    if (expired(r.data)) return deleteForNoPurchase();
    setAccount(r.data);
    keepTime();
  } catch {
    // nothing saved
  }
}
if (typeof window !== 'undefined') init();

/** the server's copy of my paid account (makes it there if it's only on this device, e.g. made
 *  before the server existed); keeps this device's countdown in step with the server */
async function confirmWithServer(): Promise<boolean> {
  const a = account();
  if (!a) return false;
  const r = await server.paidSignIn();
  if (!r.ok || !r.account) return false;
  const until: number = r.account.until;
  const next = until >= Number.MAX_SAFE_INTEGER
    ? { ...a, boughtAt: a.boughtAt ?? Date.now() }
    : { ...a, deleteAt: until, boughtAt: null };
  save(next);
  setAccount(next);
  keepTime();
  return true;
}
if (typeof window !== 'undefined') onConnected(() => { setTimeout(() => { confirmWithServer().catch(() => {}); }, 300); });

/** signed in to a paid account right now */
export const isPaid = () => account() !== null;

/** whole hours left before deletion, or null if they bought something */
export function hoursLeft(a: PaidAccount, t: number): number | null {
  if (a.boughtAt !== null) return null;
  return Math.max(0, Math.ceil((a.deleteAt - t) / HOUR));
}

export const paidActions = {
  openLogin() { setLoginOpen(true); },
  closeLogin() { setLoginOpen(false); setNotice(''); }, // the "deleted" message shows until closed

  /** PLACEHOLDER Google sign-in: the server makes a TEST account (signed with your key) */
  async signIn(from?: { name?: string; picture?: string | null }): Promise<boolean> {
    setNotice('Signing in…');
    const r = await server.paidSignIn();
    if (!r.ok || !r.account) {
      setNotice(r.ok ? 'The server did not make an account' : whyText(r));
      return false;
    }
    const until: number = r.account.until;
    const t = Date.now();
    const n = 1 + Math.floor(Math.random() * 9000);
    const forever = until >= Number.MAX_SAFE_INTEGER;
    const a: PaidAccount = {
      id: crypto.randomUUID(),
      name: from?.name?.trim() || `Paid user ${n}`,
      email: `paiduser${n}@example.com`,
      picture: from?.picture ?? null,
      test: !!r.account.test,
      signedInAt: t,
      deleteAt: forever ? t + PAID.DELETE_AFTER_HOURS * HOUR : until,
      boughtAt: forever ? t : null,
    };
    save(a);
    setAccount(a);
    setNow(t);
    setNotice('');
    keepTime();
    return true;
  },

  /** the server lost or never had my paid account: make it again (used when buying fails) */
  confirmWithServer,

  signOut() {
    save(null);
    setAccount(null);
    clearInterval(timer);
  },

  /** a purchase (paid post, ad, membership…) keeps the paid account */
  markBought() {
    const a = account();
    if (!a || a.boughtAt !== null) return;
    const next = { ...a, boughtAt: Date.now() };
    save(next);
    setAccount(next);
    clearInterval(timer);
  },
};
