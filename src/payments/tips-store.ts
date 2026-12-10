// Tips (PLACEHOLDER until Stripe and the server): a paid user sends money to someone in a
// zone. Free users get paid by signing in with Google; receiving is always free, they
// never have to pay anything. For now everything stays on this device, test money only.

import { createSignal } from 'solid-js';
import { z } from 'zod';
import { startCheckout, formatPrice } from './checkout';

const TipSchema = z.object({
  id: z.string(),
  from: z.string(), // sender's signing key
  to: z.string(),   // receiver's signing key
  toName: z.string(),
  cents: z.number().int().positive(),
  at: z.number().int(),
  paymentId: z.string(),
});
export type Tip = z.infer<typeof TipSchema>;

const TIPS_KEY = 'geofence-studio:tips:v1';
const PAYOUT_KEY = 'geofence-studio:payout-google:v1'; // "this free user linked Google to get paid"

function read<T>(key: string, parse: (v: unknown) => T, fallback: T): T {
  try { return parse(JSON.parse(localStorage.getItem(key) || 'null')); } catch { return fallback; }
}

const [tips, setTips] = createSignal<Tip[]>(read(TIPS_KEY, (v) => z.array(TipSchema).parse(v), []));
const [payoutLinked, setPayoutLinked] = createSignal<boolean>(read(PAYOUT_KEY, (v) => v === true, false));
export { tips, payoutLinked };

function save(list: Tip[]) {
  setTips(list);
  try { localStorage.setItem(TIPS_KEY, JSON.stringify(list)); } catch { /* until the page closes */ }
}

/** tips someone has received */
export const tipsTo = (key: string) => tips().filter((t) => t.to === key);
export const totalCents = (list: Tip[]) => list.reduce((n, t) => n + t.cents, 0);

export const tipActions = {
  /** pay (test checkout) and send. Returns true when sent. */
  async send(from: string, to: string, toName: string, cents: number): Promise<boolean> {
    const paymentId = await startCheckout(`Tip for ${toName} · ${formatPrice(cents)}`, cents);
    if (!paymentId) return false;
    save([...tips(), { id: crypto.randomUUID(), from, to, toName, cents, at: Date.now(), paymentId }]);
    return true;
  },

  /** free user: "Sign in with Google to get paid" (placeholder: pretends, nothing is sent) */
  linkGoogleForPayout() {
    setPayoutLinked(true);
    try { localStorage.setItem(PAYOUT_KEY, 'true'); } catch { /* until the page closes */ }
  },

  /** dev helper: pretend someone tipped me, to see the free user's notice */
  testTipToMe(me: string) {
    save([...tips(), { id: crypto.randomUUID(), from: 'test-sender', to: me, toName: 'you', cents: 500, at: Date.now(), paymentId: 'test' }]);
  },
};
