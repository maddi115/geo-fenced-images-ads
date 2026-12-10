// npm run dev: builds and starts the C server (server/, --dev mode), a local Nostr relay and the
// Vite site together.
// Also a tiny local Nostr relay for P2P. Vite passes /ws to the server and /nostr to the
// relay (vite.config.js). Ctrl+C stops all three.
// No C compiler yet? The site still starts; install with:
//   sudo apt install build-essential libsqlite3-dev zlib1g-dev
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const kids = [];
const stop = () => { for (const k of kids) k.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const make = spawnSync('make', ['-C', 'server', '-s'], { stdio: 'inherit' });
if (make.status === 0 && existsSync('server/geofence')) {
  kids.push(spawn('./geofence', ['--dev'], { cwd: 'server', stdio: 'inherit' }));
} else {
  console.log('\n\x1b[33m[server] not built: the map runs, but nothing is shared.\x1b[0m');
  console.log('  Install the C tools once:  sudo apt install build-essential libsqlite3-dev zlib1g-dev\n');
}
// a local Nostr relay for P2P (the real site uses public ones)
kids.push(spawn(process.execPath, ['scripts/dev-relay.mjs'], { stdio: 'inherit' }));
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...process.argv.slice(2)], { stdio: 'inherit' });
kids.push(vite);
vite.on('exit', stop);
