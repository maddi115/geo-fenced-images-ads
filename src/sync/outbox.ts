// Free posts made while offline wait here (saved on this device) and go out as soon as the
// server is back. Paid things never wait here: paying needs the server right then.
import { onConnected } from './live';
import { server } from './server-api';

const KEY = 'geofence-studio:outbox:v1';

function load(): Record<string, unknown>[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function save(list: Record<string, unknown>[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* full: still in memory */ }
}

let waiting = load();
let flushing = false;
export const waitingCount = () => waiting.length;

export function queuePost(post: Record<string, unknown>) {
  waiting = [...waiting.filter((p) => p.id !== post.id), post];
  save(waiting);
}

async function flush() {
  if (flushing || !waiting.length) return;
  flushing = true;
  try {
    for (const post of [...waiting]) {
      const a = await server.post(post);
      if (!a.ok && (a.why === 'offline' || a.why === 'no-answer')) break;   // still offline: keep the rest
      waiting = waiting.filter((p) => p !== post);                            // sent (or refused for good)
      save(waiting);
    }
  } finally {
    flushing = false;
  }
}

if (typeof window !== 'undefined') onConnected(() => { setTimeout(flush, 500); });
