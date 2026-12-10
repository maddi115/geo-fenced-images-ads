// Posts and the draft being written: every post action (place, draw, sign, pay, save, delete).

import { createStore, createSignal } from 'solid-js';
import type { LatLng } from '../map/geo-types';
import type { Post, PostKind } from './post-types';
import { loadRawPosts, savePosts } from './local-posts';
import { resizeImageFile } from '../shared/images/resize-image';
import { startCheckout } from '../payments/checkout';
import { ICON, ZONE, PRICES, LIFETIME_LABEL, TRUST, COMMENT_LIMIT } from '../app/config';
import { checkPost, signPost, RateLimit, type RejectReason } from './post-signing';
import { dropTakenOver } from './takeover';
import { username, avatar } from '../identity/profile';
import { getMyKeys } from '../identity/keys';
import { devLog } from '../shared/dev-log';
import { isPaid, paidActions } from '../paid-user/paid-store';
import { isAdmin } from '../profiles/zones/zones-store';
import { ownSets, want, holds, type Envelope, type Stamp } from '../sync/negentropy';
import { areaOf, areasOnScreen } from '../sync/areas';
import { server, adStampOk, whyText } from '../sync/server-api';
import { queuePost } from '../sync/outbox';
import { wantRooms } from '../p2p/rooms';
import { spread } from '../p2p/gossip';

export interface Draft {
  kind: PostKind;
  comment: string;
  imageUrl: string | null; // icon + zone only (JPEG XL data URL)
  previewUrl: string | null; // small PNG preview for the panel
  imageBytes: number;
  originalBytes: number; // the picked file, to show how much JPEG XL saved
  at: LatLng | null; // pixel + icon
  coordinates: LatLng[] | null; // zone
}

const emptyDraft = (kind: PostKind): Draft => ({
  kind,
  comment: '',
  imageUrl: null,
  previewUrl: null,
  imageBytes: 0,
  originalBytes: 0,
  at: null,
  coordinates: null,
});

const [posts, setPosts] = createStore<Post[]>([]);
const [draft, setDraft] = createStore<Draft>(emptyDraft('pixel'));
// Solid 2 store setters take a function: change some fields of the draft
const patchDraft = (changes: Partial<Draft>) => setDraft((d) => { Object.assign(d, changes); });
// Solid 2: replace the whole posts list. Returns the new list, because reading `posts`
// right after a change still gives the old list until Solid applies it.
function replacePosts(make: (list: readonly Post[]) => Post[]): Post[] {
  let next: Post[] = [];
  setPosts((list) => (next = make(list)));
  return next;
}
const [hoveredZoneId, setHoveredZoneId] = createSignal<string | null>(null);
const [message, setMessage] = createSignal<string>('');
const [busy, setBusy] = createSignal(false);
export type DrawMode = 'rect' | 'poly' | null;
// cross streets of the draft's location: null = not placed, 'loading', or the text ('' = none found)
const [draftAddress, setDraftAddress] = createSignal<string | null>(null);
// choosing a location with the center pin (pixel + icon)
const [picking, setPicking] = createSignal(false);
const [drawMode, setDrawMode] = createSignal<DrawMode>(null);

// ------------------------------------------------------------ receiving posts
// Every post goes through here (the server, this device's copy, peers later): checked
// (signature, puzzle, expiry). Paid ads also need the server's stamp: without one they are
// dropped, so nobody can fake a paid ad. Posts not from the server: 10 a minute per person.
const rate = new RateLimit();
export const trustStats: { saved: number; rejected: Partial<Record<RejectReason | 'no-stamp', number>> } = { saved: 0, rejected: {} };
const stamps = new Map<string, Stamp>();              // post id -> its paid stamp
const fromServer = new Map<string, Set<string>>();    // post id -> the server sets holding it
const reject = (why: RejectReason | 'no-stamp') => { trustStats.rejected[why] = (trustStats.rejected[why] ?? 0) + 1; };

/** the map square a post lives in (a zone image: where its first corner is) */
const homeArea = (p: Post) => areaOf(p.kind === 'zone' ? p.coordinates[0] : p.at);

async function checked(raw: unknown, stamp: Stamp | undefined): Promise<Post | null> {
  const r = await checkPost(raw);
  if ('reason' in r) { reject(r.reason); return null; }
  if (r.post.kind !== 'pixel' && !(await adStampOk(r.post, stamp))) { reject('no-stamp'); return null; }
  return r.post;
}

function addPosts(good: Post[]) {
  const have = new Map(posts.map((p) => [p.id, p.sig]));
  good = good.filter((p) => have.get(p.id) !== p.sig);   // the same post again (server + peers): nothing to change
  if (!good.length) return;
  trustStats.saved += good.length;
  // a paid ad placed on top of older free pixels deletes them (posts/takeover.ts)
  const ids = new Set(good.map((p) => p.id));
  savePosts(replacePosts((list) => dropTakenOver([...list.filter((p) => !ids.has(p.id)), ...good].sort((a, b) => a.createdAt - b.createdAt))), stamps);
}
function removePosts(ids: Set<string>) {
  if (!ids.size || !posts.some((p) => ids.has(p.id))) return;
  for (const id of ids) stamps.delete(id);
  savePosts(replacePosts((list) => list.filter((p) => !ids.has(p.id))), stamps);
}

/** posts from this device or peers (not the server): checked, and 10 a minute per person */
export async function receivePosts(raws: unknown[], given: Record<string, Stamp> = {}): Promise<number> {
  const have = new Set(posts.map((p) => p.id));
  const good: Post[] = [];
  for (const raw of raws) {
    const id = (raw as { id?: string })?.id ?? '';
    const p = await checked(raw, given[id]);
    if (!p || have.has(p.id)) continue;
    if (!rate.allows(p.author.key, p.createdAt)) { reject('too-fast'); continue; }
    rate.add(p.author.key, p.createdAt);
    if (given[id]) stamps.set(id, given[id]);
    have.add(p.id);
    good.push(p);
  }
  addPosts(good);
  return good.length;
}

// posts from the server, map square by map square (handled one at a time, in order)
let serverChain: Promise<void> = Promise.resolve();
ownSets('a:', {
  put(set, id, env: Envelope) {
    serverChain = serverChain.then(async () => {
      const p = await checked(env.item, env.stamp);
      if (!p || !holds(set, id)) return;          // bad, or gone again meanwhile
      if (!fromServer.has(id)) fromServer.set(id, new Set());
      fromServer.get(id)!.add(set);
      if (env.stamp) stamps.set(id, env.stamp);
      addPosts([p]);
    });
  },
  del(set, id) {
    serverChain = serverChain.then(() => {
      const sets = fromServer.get(id);
      sets?.delete(set);
      if (sets && sets.size) return;
      fromServer.delete(id);
      removePosts(new Set([id]));
    });
  },
  // caught up: this device's old copies in this square that the server doesn't have are gone
  synced(set) {
    serverChain = serverChain.then(() => {
      const gone = new Set(posts.filter((p) => !fromServer.has(p.id) && homeArea(p) === set).map((p) => p.id));
      removePosts(gone);
    });
  },
});

// load this device's copy (checked again), then remove posts as they expire
async function init() {
  const saved = loadRawPosts();
  const added = await receivePosts(saved.posts, saved.stamps);
  const dropped = saved.posts.length - added;
  if (dropped > 0) devLog('post stats', `loaded ${added} saved posts, dropped ${dropped} (expired, edited or no stamp yet) · ${JSON.stringify(trustStats.rejected)}`);
}
function removeExpired() {
  const now = Date.now();
  removePosts(new Set(posts.filter((p) => p.expiresAt <= now).map((p) => p.id)));
}
if (typeof window !== 'undefined') {
  init();
  setInterval(removeExpired, 15_000);
}

export const PRICE_BY_KIND: Record<PostKind, number> = {
  pixel: 0,
  icon: PRICES.icon,
  zone: PRICES.zone,
};

export function missingForDraft(d: Draft): string | null {
  if (!d.comment.trim()) return 'Write a comment';
  if (d.comment.trim().length > COMMENT_LIMIT[d.kind]) return `Keep it to ${COMMENT_LIMIT[d.kind]} letters`;
  if (d.kind !== 'pixel' && !d.imageUrl) return 'Upload an image';
  if (d.kind === 'zone' && !d.coordinates) return 'Draw a zone on the map';
  if (d.kind !== 'zone' && !d.at) return 'Place it on the map';
  return null;
}

export const postActions = {
  setKind(kind: PostKind) {
    // keep the comment when switching, clear the rest
    const comment = draft.comment.slice(0, COMMENT_LIMIT[kind]); // free posts are shorter
    setDrawMode(null);
    setPicking(false);
    setDraft(() => ({ ...emptyDraft(kind), comment }));
    setMessage('');
  },

  setComment(text: string) {
    patchDraft({ comment: text });
  },

  async setImage(file: File | undefined) {
    if (!file) return;
    try {
      setMessage('Compressing to JPEG XL…');
      const img =
        draft.kind === 'zone'
          ? await resizeImageFile(file, ZONE.MAX_UPLOAD_PX, 80)
          : await resizeImageFile(file, ICON.MAX_UPLOAD_PX, 90);
      patchDraft({ imageUrl: img.url, previewUrl: img.preview, imageBytes: img.bytes, originalBytes: img.originalBytes });
      setMessage('');
    } catch (e) {
      setMessage((e as Error).message);
    }
  },

  /** step 2 (pixel + icon): a fixed pin in the middle, the map moves under it */
  startPicking() {
    if (draft.kind === 'zone') return;
    setDrawMode(null);
    setPicking(true);
    setMessage('');
  },

  cancelPicking() {
    setPicking(false);
  },

  /** stop picking / drawing (e.g. when the admin starts drawing a profile zone) */
  stopMapTools() {
    setDrawMode(null);
    setPicking(false);
  },

  /** confirm the center-pin location */
  setPicked(at: LatLng) {
    setPicking(false);
    patchDraft({ at });
    setMessage('');
  },

  /** step 2 (zone image): draw a rectangle or a shape on the map */
  startDraw(mode: Exclude<DrawMode, null>) {
    setDrawMode(mode);
    setMessage(
      mode === 'rect'
        ? 'Press and drag on the map'
        : 'Click points on the map. Click the first point (or double-click) to finish. Esc cancels.'
    );
  },

  stopDraw() {
    setDrawMode(null);
    if (message().startsWith('Press') || message().startsWith('Click points')) setMessage('');
  },

  // called by the map when a zone is drawn
  setZone(coordinates: LatLng[]) {
    setDrawMode(null);
    if (draft.kind !== 'zone') return false;
    patchDraft({ coordinates });
    setMessage('');
    return true;
  },

  async submit(): Promise<boolean> {
    const missing = missingForDraft(draft);
    if (missing) {
      setMessage(missing);
      return false;
    }
    // paid posts (custom icon, zone image) need the paid account (a separate login)
    if (PRICE_BY_KIND[draft.kind] > 0 && !isPaid()) {
      setMessage('Paid posts need a paid login');
      paidActions.openLogin();
      return false;
    }

    setBusy(true);
    try {
      // 10 posts a minute (others would drop the extra ones anyway)
      const myKey = (await getMyKeys()).publicKey;
      const mine = posts.filter((p) => p.author.key === myKey && Date.now() - p.createdAt < 60_000);
      if (mine.length >= TRUST.MAX_POSTS_PER_MINUTE) {
        setMessage('Slow down: 10 posts a minute at most');
        return false;
      }

      // 1. sign + anti-spam puzzle (before paying, so a failure never costs money)
      let signed: Record<string, unknown>;
      try {
        const r = await signPost(
          { kind: draft.kind, at: draft.at ?? undefined, coordinates: draft.coordinates ?? undefined,
            imageUrl: draft.imageUrl ?? undefined, comment: draft.comment, name: username(), avatar: avatar() },
          (step) => setMessage(step === 'signing' ? 'Signing your post…' : 'Solving anti-spam puzzle…'),
        );
        signed = r.post;
        devLog('post stats', `signed in ${r.times.signMs.toFixed(0)} ms · anti-spam puzzle (${TRUST.WORK_BITS} bits) solved in ${r.times.workMs.toFixed(0)} ms`);
      } catch (e) {
        console.error(e);
        setMessage("This browser can't sign posts. Try an up-to-date Chrome, Safari or Firefox.");
        return false;
      }

      // 2. pay (paid posts only): TEST checkout, then the server stamps the post as paid
      const price = PRICE_BY_KIND[draft.kind];
      const kind = signed.kind as PostKind;
      let stamp: Stamp | undefined;
      if (price > 0) {
        const label = kind === 'icon'
          ? `Custom icon (225px) · shows for ${LIFETIME_LABEL.icon}`
          : `Custom zone upload · shows for ${LIFETIME_LABEL.zone}`;
        setMessage('');
        if (!(await startCheckout(label, price))) {
          setMessage('Payment cancelled');
          return false;
        }
        setMessage('Paying…');
        let paid = await server.checkout(String(signed.id), kind as 'icon' | 'zone', price);
        // paid login only on this device (made before the server, or the server was reset):
        // put it on the server, then try once more
        if (!paid.ok && paid.why === 'no-account' && (await paidActions.confirmWithServer()))
          paid = await server.checkout(String(signed.id), kind as 'icon' | 'zone', price);
        if (!paid.ok) {
          setMessage(whyText(paid));
          return false;
        }
        signed.paymentId = paid.paymentId;
        stamp = paid.stamp as Stamp;
        paidActions.markBought(); // a purchase keeps the paid account (24-hour rule)
      }

      // 3. send it to the server (the final copy); it reaches everyone watching that spot
      setMessage('Sending…');
      const sent = await server.post(signed);
      if (!sent.ok && sent.why === 'offline' && price === 0) {
        queuePost(signed); // free posts wait on this device until the server is back
        await receivePosts([signed]);
        // and spread phone to phone meanwhile (a phone that can reach the server hands it on)
        spread(areaOf(signed.at as LatLng), { v: 0, item: signed });
        setDraft(() => emptyDraft(draft.kind));
        setMessage("Saved on this device. It goes out when you're back online.");
        return true;
      }
      if (!sent.ok) {
        setMessage(whyText(sent));
        return false;
      }
      const added = await receivePosts([signed], stamp ? { [String(signed.id)]: stamp } : {});
      if (added === 0 && !posts.some((p) => p.id === signed.id)) {
        setMessage('Something was wrong with that post');
        return false;
      }
      setDraft(() => emptyDraft(draft.kind));
      setMessage(`Posted ✓ · shows for ${LIFETIME_LABEL[kind]}`);
      return true;
    } finally {
      setBusy(false);
    }
  },

  cancelDraft() {
    setDrawMode(null);
    setPicking(false);
    setDraft(() => emptyDraft(draft.kind));
    setMessage('');
  },

  /** delete a post everywhere (your own, or any post if you're the admin) */
  async deletePost(id: string) {
    const a = await server.deletePost(id);
    if (!a.ok && a.why !== 'not-found') {
      setMessage(whyText(a));
      return false;
    }
    removePosts(new Set([id]));
    return true;
  },

  /** admin: delete every post on the server */
  async clearAll() {
    if (!isAdmin()) return;
    const a = await server.wipePosts();
    if (!a.ok) {
      setMessage(whyText(a));
      return;
    }
    removePosts(new Set(posts.map((p) => p.id)));
    setMessage(`All posts cleared (${a.deleted ?? 0})`);
  },

  /** the map moved: sync the map squares on screen (two opposite corners) */
  setView(a: LatLng, b: LatLng) {
    want('map', areasOnScreen(a, b));
    // P2P: be in the room of the map square in the middle (people nearby share posts)
    wantRooms('map', [`area:${areaOf({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 })}`]);
  },

  setDraftAddress(text: string | null) {
    setDraftAddress(text);
  },

  setHoveredZone(id: string | null) {
    setHoveredZoneId(id);
  },
};

export { posts, draft, hoveredZoneId, message, busy, drawMode, draftAddress, picking };
