// Paid account state: sign in (placeholder Google), sign out, the 24-hour rule
// (no purchase in 24 h = the paid account is deleted), and "bought something".
// Runs on this device only for now; the server will enforce it for everyone later.

import { createSignal } from 'solid-js';
import { PAID } from '../app/config';
import { PaidAccountSchema, type PaidAccount } from './paid-types';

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

  /** PLACEHOLDER Google sign-in: makes a TEST account (optionally with a name/photo from Google) */
  signIn(from?: { name?: string; picture?: string | null }) {
    const t = Date.now();
    const n = 1 + Math.floor(Math.random() * 9000);
    const a: PaidAccount = {
      id: crypto.randomUUID(),
      name: from?.name?.trim() || `Paid user ${n}`,
      email: `paiduser${n}@example.com`,
      picture: from?.picture ?? null,
      test: true,
      signedInAt: t,
      deleteAt: t + PAID.DELETE_AFTER_HOURS * HOUR,
      boughtAt: null,
    };
    save(a);
    setAccount(a);
    setNow(t);
    setNotice('');
    keepTime();
  },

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
