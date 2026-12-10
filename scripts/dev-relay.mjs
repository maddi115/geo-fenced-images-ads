// dev-relay.mjs - a tiny local Nostr relay for `npm run dev` (port 7447, Vite passes /nostr).
// The real site uses free public relays (P2P.RELAYS in src/app/config.ts). This one only does
// what we use: EVENT, REQ (kinds, #t, #p, since), CLOSE. It keeps nothing (like ephemeral kinds).
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

const PORT = Number(process.env.RELAY_PORT || 7447);
const clients = new Set();

function frame(text) {
  const data = Buffer.from(text);
  const n = data.length;
  const head = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
  return Buffer.concat([head, data]);
}
const matches = (f, e) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (!f.since || e.created_at >= f.since) &&
  (!f['#t'] || e.tags.some((t) => t[0] === 't' && f['#t'].includes(t[1]))) &&
  (!f['#p'] || e.tags.some((t) => t[0] === 'p' && f['#p'].includes(t[1])));

function onText(c, text) {
  let m;
  try { m = JSON.parse(text); } catch { return; }
  if (m[0] === 'REQ') { c.subs.set(m[1], m[2] || {}); c.sock.write(frame(JSON.stringify(['EOSE', m[1]]))); }
  else if (m[0] === 'CLOSE') c.subs.delete(m[1]);
  else if (m[0] === 'EVENT' && m[1]?.id) {
    c.sock.write(frame(JSON.stringify(['OK', m[1].id, true, ''])));
    for (const o of clients) for (const [id, f] of o.subs) if (matches(f, m[1])) o.sock.write(frame(JSON.stringify(['EVENT', id, m[1]])));
  }
}

const server = createServer((req, res) => { res.writeHead(200); res.end('dev nostr relay\n'); });
server.on('upgrade', (req, sock) => {
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const c = { sock, subs: new Map(), buf: Buffer.alloc(0), parts: [] };
  clients.add(c);
  sock.on('data', (d) => {
    c.buf = Buffer.concat([c.buf, d]);
    for (;;) {
      if (c.buf.length < 2) return;
      const op = c.buf[0] & 15, fin = c.buf[0] & 128;
      let len = c.buf[1] & 127, at = 2;
      if (len === 126) { if (c.buf.length < 4) return; len = c.buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (c.buf.length < 10) return; len = Number(c.buf.readBigUInt64BE(2)); at = 10; }
      if (c.buf.length < at + 4 + len) return;
      const mask = c.buf.subarray(at, at + 4), data = Buffer.from(c.buf.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      c.buf = c.buf.subarray(at + 4 + len);
      if (op === 8) { sock.end(); return; }
      if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; }
      if (op === 1 || op === 0) { c.parts.push(data); if (fin) { onText(c, Buffer.concat(c.parts).toString()); c.parts = []; } }
    }
  });
  const bye = () => clients.delete(c);
  sock.on('close', bye);
  sock.on('error', bye);
});
server.listen(PORT, '127.0.0.1', () => console.log(`dev nostr relay on 127.0.0.1:${PORT}`));
