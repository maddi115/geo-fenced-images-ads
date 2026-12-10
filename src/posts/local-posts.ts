import type { Post } from './post-types';
import type { Stamp } from '../sync/negentropy';

// A copy of the posts on this device (localStorage), so the map shows them right away while
// the server catches up. Every post is checked again when loaded (signature, puzzle, expiry);
// paid ones also need their server stamp. The server's copy always wins after the catch-up.
// v3: posts come from the server now, with their paid stamps.
const KEY = 'geofence-studio:posts:v3';

export function loadRawPosts(): { posts: unknown[]; stamps: Record<string, Stamp> } {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    return { posts: Array.isArray(raw?.posts) ? raw.posts : [], stamps: raw?.stamps && typeof raw.stamps === 'object' ? raw.stamps : {} };
  } catch {
    return { posts: [], stamps: {} };
  }
}

export function savePosts(posts: readonly Post[], stamps: ReadonlyMap<string, Stamp>): boolean {
  try {
    const keep: Record<string, Stamp> = {};
    for (const p of posts) { const s = stamps.get(p.id); if (s) keep[p.id] = s; }
    localStorage.setItem(KEY, JSON.stringify({ posts, stamps: keep }));
    return true;
  } catch (e) {
    console.warn('Could not save posts (storage full?)', e);
    return false;
  }
}
