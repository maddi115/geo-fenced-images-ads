import { createStore, snapshot } from 'solid-js';
import { getMyKeys, signText, verifyText } from '../../identity/keys';
import { username, avatar, bio, isValidFullName } from '../../identity/profile';
import { MemberSchema, memberSignedText, STAYS, type Member } from './member-types';
import { isPaid } from '../../paid-user/paid-store';

// Profiles people added to a zone with "Join zone".
//
// Until the server exists, this browser only knows its own joined profile (saved here).
// receiveMembers() is where profiles from the server will come in later: every one is
// checked (signature, expiry) the same way as yours.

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
  setMembers(() => list);
  saveLocal(list);
}

async function init() {
  let raws: unknown = [];
  try {
    raws = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
  } catch {
    // broken saved list: start empty
  }
  replace(merge(await verified(raws)));
}
if (typeof window !== 'undefined') init();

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

export const memberActions = {
  /** add my profile to a zone (one zone at a time: joining another leaves the old one) */
  async join(zoneId: string): Promise<boolean> {
    try {
      const now = Date.now();
      const mine = await signMine(zoneId, now, STAYS);
      replace([...snapshot(members).filter((m) => m.key !== mine.key), mine]);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  },

  async leave(zoneId: string) {
    const me = (await getMyKeys()).publicKey;
    replace(snapshot(members).filter((m) => !(m.key === me && m.zoneId === zoneId)));
  },

  /** after editing my name, photo or bio (or paid login / logout): re-sign my joined profile */
  async refreshMine() {
    const me = (await getMyKeys()).publicKey;
    const list = snapshot(members);
    const old = list.find((m) => m.key === me && m.expiresAt > Date.now());
    if (!old) return;
    const mine = await signMine(old.zoneId, old.joinedAt, old.expiresAt);
    // change the fields in place (the store tracks each field)
    setMembers((s) => {
      const m = s.find((x) => x.key === me && x.zoneId === old.zoneId);
      if (m) Object.assign(m, mine);
    });
    saveLocal(list.map((m) => (m === old ? mine : m)));
  },

  /** remove everyone's joined profile except one person's (used by the dev demo button) */
  clearExcept(key: string) {
    replace(snapshot(members).filter((m) => m.key === key));
  },

  /** profiles from elsewhere (the server, later): checked, then merged in */
  async receiveMembers(raws: unknown[]): Promise<number> {
    const good = await verified(raws);
    if (good.length) replace(merge([...snapshot(members), ...good]));
    return good.length;
  },
};
