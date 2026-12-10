// gen-protocol.mjs - turns app/protocol.def into C (app/gen/protocol.h) and TypeScript
// (../src/sync/gen/protocol.ts), so the server and the app always agree on the messages.
// Also builds app/db/schema.sql into app/gen/schema.h. The made files are saved in git,
// so the droplet only needs a C compiler.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const lines = readFileSync(join(root, 'app/protocol.def'), 'utf8').split('\n');

let version = 0;
const consts = [], send = [], recv = [];
for (const raw of lines) {
  const [code, note = ''] = raw.split('#').map((s) => s.trim());
  if (!code) continue;
  const w = code.split(/\s+/);
  if (w[0] === 'version') version = Number(w[1]);
  else if (w[0] === 'const') consts.push({ name: w[1], value: Number(w[2]), note });
  else if (w[0] === 'send') send.push({ name: w[1], note });
  else if (w[0] === 'recv') recv.push({ name: w[1], note });
  else throw new Error(`protocol.def: can't read "${raw}"`);
}
const head = 'made by tools/gen-protocol.mjs from server/app/protocol.def: do not edit';

const c = [`// protocol.h - ${head}`, '#pragma once', '#include <string.h>', '',
  `#define PROTO_VERSION ${version}`,
  ...consts.map((k) => `#define PROTO_${k.name} ${k.value}${k.note ? `   // ${k.note}` : ''}`), '',
  '// messages from the app', 'typedef enum {', '    MSG_UNKNOWN = 0,',
  ...send.map((m) => `    MSG_${m.name.toUpperCase()},${m.note ? `   // ${m.note}` : ''}`), '} MsgType;', '',
  'static inline MsgType msg_type(const char *t) {',
  '    if (!t) return MSG_UNKNOWN;',
  ...send.map((m) => `    if (!strcmp(t, "${m.name}")) return MSG_${m.name.toUpperCase()};`),
  '    return MSG_UNKNOWN;', '}', ''].join('\n');
mkdirSync(join(root, 'app/gen'), { recursive: true });
writeFileSync(join(root, 'app/gen/protocol.h'), c);

const ts = [`// protocol.ts - ${head}`, '',
  `export const PROTO_VERSION = ${version};`,
  ...consts.map((k) => `export const ${k.name} = ${k.value};${k.note ? ` // ${k.note}` : ''}`), '',
  '/** messages the app sends */',
  `export type SendType = ${send.map((m) => `'${m.name}'`).join(' | ')};`,
  '/** messages the server sends */',
  `export type RecvType = ${recv.map((m) => `'${m.name}'`).join(' | ')};`, ''].join('\n');
const tsDir = join(root, '../src/sync/gen');
mkdirSync(tsDir, { recursive: true });
writeFileSync(join(tsDir, 'protocol.ts'), ts);
// the database layout, built into the server so it needs no files at start-up
const sql = readFileSync(join(root, 'app/db/schema.sql'), 'utf8');
writeFileSync(join(root, 'app/gen/schema.h'),
  `// schema.h - ${head.replace('protocol.def', 'db/schema.sql')}\n#pragma once\nstatic const char SCHEMA_SQL[] = ${JSON.stringify(sql)};\n`);
console.log(`protocol: ${send.length} app messages, ${recv.length} server messages, ${consts.length} limits`);
