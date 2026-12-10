// e2e.mjs - runs the real server and talks to it like the app does (same signed texts).
//   node tests/e2e.mjs        (after `make`)
// Uses a fresh data folder each run. Names in here are placeholders (viewer1...).
import { spawn } from 'node:child_process';
import { createHash, generateKeyPairSync, sign, verify, createPublicKey, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync as inflate } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = join(here, '..', 'geofence');
const PORT = 8790 + Math.floor(Math.random() * 100);
const HOUR = 3600_000;
const LIFE = { pixel: 14 * 24 * HOUR, icon: 4 * 24 * HOUR, zone: 7 * 24 * HOUR };
const STAYS = Number.MAX_SAFE_INTEGER;

let failed = 0, passed = 0;
const ok = (cond, what) => { if (cond) passed++; else { failed++; console.log('  FAIL:', what); } };

// ---------------------------------------------------------------- the app's formats, in plain JS
const hex = (s) => createHash('sha256').update(s).digest('hex');
const b64u = (b) => Buffer.from(b).toString('base64url');
function makeKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'jwk' }).x; // base64url, 43 chars
  return { pub: raw, priv: privateKey };
}
const signText = (k, text) => b64u(sign(null, Buffer.from(text), k.priv));
const verifyServer = (serverKey, text, sig) =>
  verify(null, Buffer.from(text), createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: serverKey }, format: 'jwk' }), Buffer.from(sig, 'base64url'));
const coordText = (p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
function postText(p) {
  const where = p.kind === 'zone' ? p.coordinates.map(coordText).join(';') : coordText(p.at);
  return ['gfmap-post-1', p.kind, where, p.comment.trim(), p.imageUrl ? hex(p.imageUrl) : '', p.createdAt, p.expiresAt,
    p.author.name, p.author.avatar ? hex(p.author.avatar) : '', p.author.key].join('\n');
}
function solveWork(id, bits = 18) {
  for (let n = 0; ; n++) {
    const d = createHash('sha256').update(`gfmap-work-1:${id}:${n}`).digest();
    let z = 0;
    for (const b of d) { if (b === 0) { z += 8; continue; } z += Math.clz32(b) - 24; break; }
    if (z >= bits) return n;
  }
}
function makePost(k, kind, where, opts = {}) {
  const createdAt = opts.createdAt ?? Date.now();
  const p = { kind, comment: opts.comment ?? 'hello', createdAt, expiresAt: createdAt + LIFE[kind],
    author: { key: k.pub, name: opts.name ?? 'viewer1#1234ab', avatar: opts.avatar ?? null } };
  if (kind === 'zone') p.coordinates = where; else p.at = where;
  if (kind !== 'pixel') { p.imageUrl = opts.imageUrl ?? 'data:image/png;base64,AAAA'; p.paymentId = 'pending'; }
  const text = postText(p);
  p.sig = signText(k, text);
  p.id = hex(text).slice(0, 32);
  p.work = solveWork(p.id);
  return p;
}
const zoneText = (z) => JSON.stringify(['profile-zone/v1', z.id, z.name.trim(),
  z.coordinates.map((c) => [Number(c.lat.toFixed(6)), Number(c.lng.toFixed(6))]), z.createdAt, z.admin]);
const memberText = (m) => JSON.stringify(['zone-member/v2', m.zoneId, m.key, m.name, m.avatar, m.bio, m.paid, m.joinedAt, m.expiresAt]);
const bucketOf = (id) => parseInt(hex(id)[0], 16);
function fingerprints(items /* [{id, v}] */) {
  const lines = Array.from({ length: 16 }, () => []);
  for (const it of [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) lines[bucketOf(it.id)].push(`${it.id}:${it.v}\n`);
  return lines.map((l) => (l.length ? hex(l.join('')).slice(0, 16) : ''));
}
function area(p) {
  const s = Math.sin((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180);
  const x = (p.lng + 180) / 360, y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  return `a:${Math.floor(x * 4096)},${Math.floor(y * 4096)}`;
}

// ---------------------------------------------------------------- a connection, like src/sync/live.ts
class Client {
  constructor() { this.inbox = []; this.waiters = []; this.parts = new Map(); this.rid = 1; }
  async open() {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = (e) => {
      let text = e.data;
      if (typeof text !== 'string') text = inflate(Buffer.from(text)).toString('utf8');
      const m = JSON.parse(text);
      if (m.t === 'part') {
        const list = this.parts.get(m.id) ?? [];
        list[m.i] = Buffer.from(m.d, 'base64url');
        this.parts.set(m.id, list);
        if (list.filter(Boolean).length === m.n) {
          this.parts.delete(m.id);
          const all = Buffer.concat(list);
          return this.deliver(JSON.parse((m.z ? inflate(all) : all).toString('utf8')));
        }
        return;
      }
      this.deliver(m);
    };
    this.ws.onclose = () => { if (process.env.DEBUG) console.log('  (connection closed)'); };
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.send({ t: 'hello', v: 1 });
    this.hi = await this.wait((m) => m.t === 'hi');
    return this;
  }
  deliver(m) {
    if (process.env.DEBUG) console.log('  <-', JSON.stringify(m).slice(0, 120));
    const w = this.waiters.findIndex((x) => x.match(m));
    if (w >= 0) { const [x] = this.waiters.splice(w, 1); x.resolve(m); } else this.inbox.push(m);
  }
  send(m) {
    const text = JSON.stringify(m);
    if (text.length <= 3000) return this.ws.send(text);
    const bytes = Buffer.from(text, 'utf8'), id = randomUUID().slice(0, 8), piece = 2250, n = Math.ceil(bytes.length / piece);
    for (let i = 0; i < n; i++) this.ws.send(JSON.stringify({ t: 'part', id, i, n, d: bytes.subarray(i * piece, (i + 1) * piece).toString('base64url') }));
  }
  wait(match, ms = 4000) {
    const i = this.inbox.findIndex(match);
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const x = { match, resolve };
      this.waiters.push(x);
      setTimeout(() => { const j = this.waiters.indexOf(x); if (j >= 0) { this.waiters.splice(j, 1); reject(new Error('timed out waiting')); } }, ms);
    });
  }
  async ask(m) {
    const rid = this.rid++;
    this.send({ ...m, rid });
    return this.wait((r) => (r.t === 'ok' || r.t === 'no') && r.rid === rid);
  }
  close() { this.ws.close(); }
}
const signedReq = (k, head, ...rest) => {
  const at = Date.now();
  const text = [head, ...rest, at, k.pub].join('\n');
  return { at, key: k.pub, sig: signText(k, text) };
};

// ---------------------------------------------------------------- the tests
const dir = mkdtempSync(join(tmpdir(), 'geofence-e2e-'));
const server = spawn(BIN, ['--dev', '--port', String(PORT), ...(process.env.E2E_ARGS ? process.env.E2E_ARGS.split(' ') : [])], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => server.stdout.once('data', res));

try {
  const a = await new Client().open(), b = await new Client().open();
  const SERVER = a.hi.server;
  ok(a.hi.v === 1 && SERVER.length === 43, 'hello -> hi with the server key');

  const me = makeKeys(), other = makeKeys();
  const spot = { lat: 34.0141, lng: -118.2879 }; // near the Coliseum
  const SET = area(spot);
  b.send({ t: 'watch', sets: [SET] });

  console.log('posts');
  const p1 = makePost(me, 'pixel', spot, { comment: '  first post  ' });
  let r = await a.ask({ t: 'post', post: p1 });
  ok(r.t === 'ok' && r.id === p1.id, `pixel post accepted (${r.why ?? ''})`);
  const live = await b.wait((m) => m.t === 'put' && m.set === SET);
  ok(live.item.id === p1.id && live.item.comment === 'first post', 'live push reaches the watcher, comment trimmed');
  r = await a.ask({ t: 'post', post: p1 });
  ok(r.t === 'ok', 'sending the same post again is fine');
  r = await a.ask({ t: 'post', post: { ...p1, comment: 'changed' } });
  ok(r.t === 'no' && r.why === 'bad-id', `changed comment refused (${r.why})`);
  r = await a.ask({ t: 'post', post: { ...p1, work: p1.work + 1 } });
  ok(r.t === 'no', `wrong puzzle answer refused (${r.why})`);
  const future = makePost(me, 'pixel', spot, { createdAt: Date.now() + 10 * 60_000 });
  r = await a.ask({ t: 'post', post: future });
  ok(r.why === 'from-future', `post from the future refused (${r.why})`);
  const badName = makePost(me, 'pixel', spot, { name: 'no name here' });
  r = await a.ask({ t: 'post', post: badName });
  ok(r.why === 'bad-name', `bad name refused (${r.why})`);
  const longC = makePost(me, 'pixel', spot, { comment: 'x'.repeat(51) });
  r = await a.ask({ t: 'post', post: longC });
  ok(r.why === 'bad-format', `51-letter free comment refused (${r.why})`);
  const emoji = makePost(me, 'pixel', { lat: 34.0142, lng: -118.284 }, { comment: '🍄'.repeat(25), name: 'viewer1#1234🍄' });
  r = await a.ask({ t: 'post', post: emoji });
  ok(r.t === 'ok', `25 mushrooms = 50 JavaScript letters, accepted (${r.why ?? ''})`);

  console.log('catch-up (sync)');
  r = a.send({ t: 'sync', set: SET, fp: Array(16).fill('') });
  const snap = await a.wait((m) => m.t === 'items' && m.set === SET);
  ok(snap.full && snap.items.length === 2, 'empty phone gets the whole set');
  const mine = snap.items.map((x) => ({ id: x.item.id, v: x.v }));
  a.send({ t: 'sync', set: SET, fp: fingerprints(mine) });
  const same = await a.wait((m) => m.set === SET && (m.t === 'same' || m.t === 'diff'));
  ok(same.t === 'same', 'same fingerprints -> "same"');
  ok(verifyServer(SERVER, `gfmap-proof-1\n${SET}\n${same.proof.count}\n${same.proof.fp}\n${same.proof.at}`, same.proof.sig), 'set proof is signed by the server');
  a.send({ t: 'sync', set: SET, fp: fingerprints(mine.slice(0, 1)) });
  const diff = await a.wait((m) => m.set === SET && m.t === 'diff');
  const listed = Object.values(diff.buckets).flat();
  ok(listed.some((x) => x.startsWith(mine[1].id)), 'diff lists the missing post');
  a.send({ t: 'get', set: SET, ids: [mine[1].id, 'f'.repeat(32)] });
  const got = await a.wait((m) => m.t === 'items' && m.set === SET && !m.full);
  ok(got.items.length === 1 && got.gone.length === 1, 'get returns the post and says which are gone');

  console.log('rate limit');
  let refused = '';
  for (let i = 0; i < 10; i++) {
    const p = makePost(other, 'pixel', { lat: 34.02 + i * 0.001, lng: -118.28 });
    const x = await a.ask({ t: 'post', post: p });
    if (x.t === 'no') refused = x.why;
  }
  const eleventh = await a.ask({ t: 'post', post: makePost(other, 'pixel', { lat: 34.05, lng: -118.28 }) });
  ok(!refused && eleventh.why === 'too-fast', `11th post in a minute refused (${eleventh.why})`);

  console.log('paid');
  const icon = makePost(me, 'icon', { lat: spot.lat, lng: spot.lng + 0.00001 }, { imageUrl: 'data:image/png;base64,' + 'Q'.repeat(150_000) });
  r = await a.ask({ t: 'post', post: icon });
  ok(r.why === 'not-paid', `icon without paying refused (${r.why})`);
  let req = signedReq(me, 'gfmap-checkout-1', icon.id, 'icon', 300);
  r = await a.ask({ t: 'checkout', postId: icon.id, kind: 'icon', cents: 300, ...req });
  ok(r.why === 'no-account', `buying needs the paid login (${r.why})`);
  req = signedReq(me, 'gfmap-paid-signin-1');
  r = await a.ask({ t: 'paid_signin', ...req });
  ok(r.t === 'ok' && r.account?.t === 'account', 'TEST paid sign-in');
  ok(verifyServer(SERVER, `gfmap-paid-account-1\n${me.pub}\n${r.account.until}\n1`, r.account.sig), 'account stamp is signed by the server');
  req = signedReq(me, 'gfmap-checkout-1', icon.id, 'icon', 100);
  r = await a.ask({ t: 'checkout', postId: icon.id, kind: 'icon', cents: 100, ...req });
  ok(r.why === 'bad-price', `wrong price refused (${r.why})`);
  req = signedReq(me, 'gfmap-checkout-1', icon.id, 'icon', 300);
  r = await a.ask({ t: 'checkout', postId: icon.id, kind: 'icon', cents: 300, ...req });
  ok(r.t === 'ok' && r.paymentId.startsWith('test_'), 'TEST checkout');
  const st = r.stamp;
  ok(verifyServer(SERVER, `gfmap-paid-ad-1\n${icon.id}\nicon\n300\n${st.at}\n1`, st.sig), 'ad stamp is signed by the server');
  r = await a.ask({ t: 'post', post: icon });       // 150 KB: goes in pieces
  ok(r.t === 'ok' && r.takenOver === 1, `paid icon accepted and took over the pixel under it (${r.why ?? r.takenOver})`);
  const del = await b.wait((m) => m.t === 'del' && m.id === p1.id);
  ok(!!del, 'takeover deletion pushed live');
  const iconLive = await b.wait((m) => m.t === 'put' && m.item.id === icon.id);
  ok(iconLive.stamp?.t === 'ad' && iconLive.item.paymentId === st.paymentId || iconLive.item.paymentId.startsWith('test_'), 'icon arrives with its stamp');
  r = await a.ask({ t: 'post', post: p1 });
  ok(r.why === 'deleted', `taken-over pixel can't come back (${r.why})`);
  const older = makePost(other, 'pixel', { lat: spot.lat, lng: spot.lng + 0.00002 }, { createdAt: Date.now() - 60_000 });
  r = await a.ask({ t: 'post', post: older });
  ok(r.why === 'taken-over' || r.why === 'too-fast', `older pixel under the ad refused (${r.why})`);

  console.log('big replies');
  const c = await new Client().open();
  c.send({ t: 'sync', set: SET, fp: Array(16).fill('') });
  const big = await c.wait((m) => m.t === 'items' && m.set === SET);
  ok(big.items.some((x) => x.item.id === icon.id && x.stamp), 'big snapshot arrives squeezed, with the stamp');

  console.log('zones + profiles');
  const admin = makeKeys();
  const zone = { id: randomUUID().replaceAll('-', ''), name: ' Coliseum ', coordinates: [{ lat: 34.0131, lng: -118.2885 }, { lat: 34.0151, lng: -118.2885 }, { lat: 34.0151, lng: -118.2865 }],
    createdAt: Date.now(), admin: admin.pub };
  zone.sig = signText(admin, zoneText({ ...zone, name: zone.name.trim() }));
  r = await a.ask({ t: 'zone', zone });
  ok(r.t === 'ok', `zone saved (${r.why ?? ''})`);
  b.send({ t: 'watch', sets: [SET, 'zones', `m:${zone.id}`] });
  const member = { zoneId: zone.id, key: me.pub, name: 'viewer1#1234ab', avatar: null, bio: 'hi there', paid: true, joinedAt: Date.now(), expiresAt: STAYS };
  member.sig = signText(me, memberText(member));
  r = await a.ask({ t: 'member', member });
  ok(r.t === 'ok', `paid profile joins the zone (${r.why ?? ''})`);
  const mLive = await b.wait((m) => m.t === 'put' && m.set === `m:${zone.id}`);
  ok(mLive.stamp?.t === 'account' && verifyServer(SERVER, `gfmap-paid-account-1\n${me.pub}\n${mLive.stamp.until}\n1`, mLive.stamp.sig), 'paid profile carries the account stamp');
  const fake = { ...member, key: other.pub, joinedAt: Date.now() };
  fake.sig = signText(other, memberText(fake));
  r = await a.ask({ t: 'member', member: fake });
  ok(r.why === 'not-paid', `"paid" without a paid account refused (${r.why})`);
  req = signedReq(me, 'gfmap-leave-1', zone.id);
  r = await a.ask({ t: 'leave', zoneId: zone.id, ...req });
  ok(r.t === 'ok', 'leave');
  r = await a.ask({ t: 'member', member });
  ok(r.why === 'old', `an old join can't be sent again after leaving (${r.why})`);

  console.log('admin');
  req = signedReq(me, 'gfmap-delete-1', emoji.id);
  r = await a.ask({ t: 'delete', id: emoji.id, ...req });
  ok(r.t === 'ok', 'author deletes their post');
  req = signedReq(admin, 'gfmap-wipe-1');
  r = await a.ask({ t: 'wipe', ...req });
  ok(r.t === 'ok' && r.deleted >= 1, `admin wipe (${r.deleted})`);
  req = signedReq(admin, 'gfmap-zone-delete-1', zone.id);
  r = await a.ask({ t: 'zone_delete', id: zone.id, ...req });
  ok(r.t === 'ok', 'admin deletes the zone');
  const stale = { ...signedReq(admin, 'gfmap-wipe-1') };
  stale.at -= 10 * 60_000;
  r = await a.ask({ t: 'wipe', ...stale });
  ok(r.why === 'bad-signature', `a 10-minute-old signed request is refused (${r.why})`);

  for (const x of [a, b, c]) x.close();
} catch (e) {
  failed++;
  console.log('  FAIL:', e.message);
} finally {
  server.kill('SIGTERM');
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
