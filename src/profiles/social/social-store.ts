// Chat, Follow and Poke between people in profile zones. All free.
// Until the server exists (Phase 4a) everything stays on this device: messages you send are
// marked "delivers when the server is live", and nobody else sees your follows or pokes yet.

import { createSignal } from 'solid-js';
import { z } from 'zod';

const MessageSchema = z.object({
  id: z.string(),
  from: z.string(), // signing keys
  to: z.string(),
  text: z.string().max(500),
  at: z.number().int(),
  delivered: z.boolean(), // false until the server carries it
});
const PokeSchema = z.object({ from: z.string(), to: z.string(), at: z.number().int(), name: z.string() });
const FollowSchema = z.object({ who: z.string(), name: z.string(), avatar: z.string().nullable(), at: z.number().int() });

export type Message = z.infer<typeof MessageSchema>;
export type Poke = z.infer<typeof PokeSchema>;
export type Follow = z.infer<typeof FollowSchema>;
/** someone I've talked to or follow, as I last saw them */
export interface Contact { key: string; name: string; avatar: string | null }

export const MESSAGE_MAX = 500;
const KEY = { messages: 'geofence-studio:messages:v1', pokes: 'geofence-studio:pokes:v1', follows: 'geofence-studio:follows:v1', contacts: 'geofence-studio:contacts:v1' };

function load<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  try {
    const r = schema.safeParse(JSON.parse(localStorage.getItem(key) || 'null'));
    return r.success ? r.data : fallback;
  } catch {
    return fallback;
  }
}
function keep(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* until the page closes */ }
}

const [messages, setMessages] = createSignal<Message[]>(load(KEY.messages, z.array(MessageSchema), []));
const [pokes, setPokes] = createSignal<Poke[]>(load(KEY.pokes, z.array(PokeSchema), []));
const [follows, setFollows] = createSignal<Follow[]>(load(KEY.follows, z.array(FollowSchema), []));
const [contacts, setContacts] = createSignal<Record<string, Contact>>(
  load(KEY.contacts, z.record(z.string(), z.object({ key: z.string(), name: z.string(), avatar: z.string().nullable() })), {}),
);
export { messages, pokes, follows, contacts };

const remember = (c: Contact) => {
  const next = { ...contacts(), [c.key]: c };
  setContacts(next);
  keep(KEY.contacts, next);
};

// ---------------------------------------------------------------- reading
export const isFollowing = (key: string) => follows().some((f) => f.who === key);
/** the chat between me and them, oldest first */
export const chatWith = (me: string, them: string) =>
  messages().filter((m) => (m.from === me && m.to === them) || (m.from === them && m.to === me));
/** everyone I've chatted with, newest first, with the last message */
export function conversations(me: string) {
  const last = new Map<string, Message>();
  for (const m of messages()) {
    if (m.from !== me && m.to !== me) continue;
    const other = m.from === me ? m.to : m.from;
    const prev = last.get(other);
    if (!prev || prev.at < m.at) last.set(other, m);
  }
  return [...last.entries()].sort((a, b) => b[1].at - a[1].at).map(([key, m]) => ({ key, last: m, contact: contacts()[key] }));
}
/** did I poke them / did they poke me (the latest each way) */
export const myPokeTo = (me: string, them: string) => pokes().filter((p) => p.from === me && p.to === them).at(-1) ?? null;
export const pokeFrom = (them: string, me: string) => pokes().filter((p) => p.from === them && p.to === me).at(-1) ?? null;
/** both poked each other = you acknowledged each other */
export const acknowledged = (me: string, them: string) => !!myPokeTo(me, them) && !!pokeFrom(them, me);
/** the newest poke to me that I haven't poked back yet */
export function unansweredPoke(me: string): Poke | null {
  const mine = pokes().filter((p) => p.to === me).sort((a, b) => b.at - a.at);
  return mine.find((p) => !myPokeTo(me, p.from) || myPokeTo(me, p.from)!.at < p.at) ?? null;
}

// ---------------------------------------------------------------- doing
export const socialActions = {
  follow(c: Contact) {
    if (isFollowing(c.key)) return;
    remember(c);
    const next = [...follows(), { who: c.key, name: c.name, avatar: c.avatar, at: Date.now() }];
    setFollows(next);
    keep(KEY.follows, next);
  },
  unfollow(key: string) {
    const next = follows().filter((f) => f.who !== key);
    setFollows(next);
    keep(KEY.follows, next);
  },
  poke(me: string, myName: string, to: Contact) {
    remember(to);
    const next = [...pokes(), { from: me, to: to.key, at: Date.now(), name: myName }];
    setPokes(next);
    keep(KEY.pokes, next);
  },
  send(me: string, to: Contact, text: string): string | null {
    const t = text.trim();
    if (!t) return null;
    if (t.length > MESSAGE_MAX) return `Keep it under ${MESSAGE_MAX} letters`;
    remember(to);
    const next = [...messages(), { id: crypto.randomUUID(), from: me, to: to.key, text: t, at: Date.now(), delivered: false }];
    setMessages(next);
    keep(KEY.messages, next);
    return null;
  },
  /** dev helper: pretend someone poked me (to see the "poked you" notice) */
  testPokeToMe(me: string, from: Contact) {
    remember(from);
    const next = [...pokes(), { from: from.key, to: me, at: Date.now(), name: from.name }];
    setPokes(next);
    keep(KEY.pokes, next);
  },
};
