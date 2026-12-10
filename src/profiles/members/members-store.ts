import { createStore, snapshot } from 'solid-js';
import { getMyKeys, signText, verifyText } from '../../identity/keys';
import { username, avatar, bio, isValidFullName } from '../../identity/profile';
import { MemberSchema, memberSignedText, STAYS, type Member } from './member-types';
import { isPaid } from '../../paid-user/paid-store';
import { ownSets, itemsOf, holds } from '../../sync/negentropy';
import { server, accountStampOk, whyText } from '../../sync/server-api';

// Profiles people added to a zone with "Join zone".
//
// They come from the server (one set per zone: "m:<zone id>"), every one checked (signature,
// expiry). A ★ paid profile also needs the server's account stamp: without one it is shown
// as a free profile. This device keeps a copy of its own joined profile for a fast start.

const LOCAL_KEY = 'geofence-studio:members:v2'; // v2: profiles carry the paid flag
// A joined profile stays until you leave (expiresAt = STAYS). Old profiles from before
// that kept a 4-hour limit and still run out on their own.
const OLD_MAX_STAY = 4 * 60 * 60 * 1000;

const [members, setMembers] = createStore<Member[]>([]);
export { members };

async function verified(raws: unknown, now = Date.now()): Promise<Member[]> {
  if (!Array.isArray(raws)) return [];
  const out: Member[] = [];
  for (const raw of raws) {
    const r = MemberSchema.safeParse(raw);
    if (!r.success) continue;
    const m = r.data;
    if (m.joinedAt > now + 5 * 60 * 1000) continue;
    if (m.expiresAt !== STAYS && (m.expiresAt <= now || m.expiresAt - m.joinedAt > OLD_MAX_STAY)) continue;
    if (!isValidFullName(m.name)) continue;
    if (!(await verifyText(m.key, m.sig, memberSignedText(m)))) continue;
    out.push(m);
  }
  return out;
}

/** one profile per person per zone: keep the newest */
function merge(list: Member[]): Member[] {
  const byId = new Map<string, Member>();
  for (const m of list) {
    const id = `${m.zoneId}:${m.key}`;
    const old = byId.get(id);
    if (!old || m.joinedAt >= old.joinedAt) byId.set(id, m);
  }
  return [...byId.values()];
}

function saveLocal(list: Member[]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  } catch {
    // still works until the page closes
  }
}

function replace(list: Member[]) {
  // change the store in place, profile by profile (the store tracks each profile)
  const idOf = (m: Member) => `${m.zoneId}:${m.key}`;
  setMembers((s) => {
    const next = new Map(list.map((m) => [idOf(m), m]));
    for (let i = s.length - 1; i >= 0; i--) {
      const m = next.get(idOf(s[i]));
      if (!m) s.splice(i, 1);
      else if (m.sig !== s[i].sig || m.paid !== s[i].paid) Object.assign(s[i], m);
    }
    const have = new Set(s.map(idOf));
    for (const m of list) if (!have.has(idOf(m))) s.push(m);
  });
  saveLocal(list);
}

async function init() {
  let raws: unknown = [];
  try {
    raws = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
  } catch {
    // broken saved list: start empty
  }
  const me = (await getMyKeys().catch(() => null))?.publicKey;
  replace(merge((await verified(raws)).filter((m) => m.key === me)));   // only my own: the rest comes from the server
}
if (typeof window !== 'undefined') init();

// profiles from the server, zone by zone (checked in order)
let chain: Promise<void> = Promise.resolve();
ownSets('m:', {
  put(set, key, env) {
    chain = chain.then(async () => {
      const [m] = await verified([env.item]);
      if (!m || !holds(set, key)) return;
      // ★ paid only with the server's stamp (the paid flag alone could be faked)
      const shown = m.paid && !(await accountStampOk(m.key, env.stamp)) ? { ...m, paid: false } : m;
      replace(merge([...snapshot(members).filter((x) => !(x.key === m.key && x.zoneId === m.zoneId)), shown]));
    });
  },
  del(set, key) {
    chain = chain.then(() => {
      const zoneId = set.slice(2);
      if (snapshot(members).some((m) => m.key === key && m.zoneId === zoneId))
        replace(snapshot(members).filter((m) => !(m.key === key && m.zoneId === zoneId)));
    });
  },
  // caught up: profiles in this zone the server doesn't have are gone
  synced(set) {
    chain = chain.then(() => {
      const zoneId = set.slice(2), there = itemsOf(set);
      const list = snapshot(members);
      if (list.some((m) => m.zoneId === zoneId && !there.has(m.key))) replace(list.filter((m) => m.zoneId !== zoneId || there.has(m.key)));
    });
  },
});

/** joined profiles in a zone right now */
export function membersIn(zoneId: string, now = Date.now()): Member[] {
  return members.filter((m) => m.zoneId === zoneId && m.expiresAt > now);
}

/** my joined profile in a zone right now, if any */
export function myMemberIn(zoneId: string, myKey: string, now = Date.now()): Member | undefined {
  return members.find((m) => m.zoneId === zoneId && m.key === myKey && m.expiresAt > now);
}

async function signMine(zoneId: string, joinedAt: number, expiresAt: number): Promise<Member> {
  const keys = await getMyKeys();
  const unsigned = { zoneId, key: keys.publicKey, name: username(), avatar: avatar(), bio: bio(), paid: isPaid(), joinedAt, expiresAt };
  return { ...unsigned, sig: await signText(memberSignedText(unsigned), keys) };
}

/** last problem talking to the server (shown by the profile screens that want it) */
export let lastMemberError = '';

async function sendMine(m: Member): Promise<boolean> {
  const a = await server.member(m);
  lastMemberError = whyText(a);
  return a.ok;
}

export const memberActions = {
  /** add my profile to a zone (one zone at a time: joining another leaves the old one) */
  async join(zoneId: string): Promise<boolean> {
    try {
      const mine = await signMine(zoneId, Date.now(), STAYS);
      if (!(await sendMine(mine))) return false;
      replace([...snapshot(members).filter((m) => m.key !== mine.key), mine]);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  },

  async leave(zoneId: string) {
    const me = (await getMyKeys()).publicKey;
    const a = await server.leave(zoneId);
    lastMemberError = whyText(a);
    if (a.ok) replace(snapshot(members).filter((m) => !(m.key === me && m.zoneId === zoneId)));
  },

  /** after editing my name, photo or bio (or paid login / logout): re-sign my joined profile */
  async refreshMine() {
    const me = (await getMyKeys()).publicKey;
    const old = snapshot(members).find((m) => m.key === me && m.expiresAt > Date.now());
    if (!old) return;
    const mine = await signMine(old.zoneId, old.joinedAt, old.expiresAt);
    if (!(await sendMine(mine))) return;
    // change the fields in place (the store tracks each field)
    setMembers((s) => {
      const m = s.find((x) => x.key === me && x.zoneId === old.zoneId);
      if (m) Object.assign(m, mine);
    });
    saveLocal(snapshot(members).filter((m) => m.key === me));
  },

  /** remove everyone's joined profile except one person's from this screen (dev demo button) */
  clearExcept(key: string) {
    replace(snapshot(members).filter((m) => m.key === key));
  },

  /** profiles from elsewhere (peers, later): checked, then merged in */
  async receiveMembers(raws: unknown[]): Promise<number> {
    const good = (await verified(raws)).map((m) => (m.paid ? { ...m, paid: false } : m));   // no stamp: not paid
    if (good.length) replace(merge([...snapshot(members), ...good]));
    return good.length;
  },
};
