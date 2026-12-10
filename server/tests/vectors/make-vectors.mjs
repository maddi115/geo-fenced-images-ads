// make-vectors.mjs - made tests/vectors/numbers.txt with real JavaScript (node tests/vectors/make-vectors.mjs > tests/vectors/numbers.txt).
// Its stderr shows the fingerprints that test_sync.c expects.
import { createHash } from 'node:crypto';
const hex = (s) => createHash('sha256').update(s).digest('hex');
// numbers + toFixed(6) vectors for the C tests
const lines = [];
const nums = [0, -0, 1, -1, 0.1, 0.30000000000000004, 1e21, 1e-7, 1.5e-7, 123456789012345680000, 1e20, 9007199254740991, 5e-324, 1.7976931348623157e308, 34.052235, -118.243683, 1e-6, 123.456, 1 / 3, -2.5e-8, 1e300, 0.000001234];
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
for (let i = 0; i < 1500; i++) { nums.push((rnd() - 0.5) * 10 ** Math.floor(rnd() * 40 - 20)); nums.push(Number(((rnd() - 0.5) * 360).toFixed(Math.floor(rnd() * 12)))); }
for (const n of nums) lines.push(`N ${n.toExponential(17)} ${String(n)}`);
const fx = [0.0078125, -0.0078125, 34.0078125, 999.9999995, -0.0000001, 0.0000005, 1.0000005, 89.9999999, 1.5, 2.0000025];
for (let i = 0; i < 1500; i++) { fx.push((rnd() - 0.5) * 360); fx.push(Math.round(rnd() * 1e8) / 128 / 1e3); }
for (const n of fx) lines.push(`F ${n.toExponential(17)} ${n.toFixed(6)}`);
console.log(lines.join('\n'));
// fingerprint vector
const items = Array.from({ length: 40 }, (_, i) => ({ id: hex('item' + i).slice(0, 32), v: i * 3 + 1 }));
const buckets = Array.from({ length: 16 }, () => []);
for (const it of [...items].sort((a, b) => (a.id < b.id ? -1 : 1))) buckets[parseInt(hex(it.id)[0], 16)].push(`${it.id}:${it.v}\n`);
const fps = buckets.map((l) => (l.length ? hex(l.join('')).slice(0, 16) : ''));
console.error(JSON.stringify(fps));
console.error(hex(fps.map((f) => f + '\n').join('')).slice(0, 32));
