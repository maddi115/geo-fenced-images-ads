// Admin: every post on the map, newest first. Tap one to fly there, Delete it, or Reset all.
// Until the server exists this changes the posts on this device; with the server, an admin
// delete is signed with the admin key and removes the post for everyone.
import { Component, For, Show, createSignal } from 'solid-js';
import type { Post } from './post-types';
import type { MapEngine } from '../map/engine/engine';
import { posts, postActions } from './posts-store';

const KIND = { pixel: '🟥 Pixel', icon: '🖼️ Icon', zone: '🗺️ Zone' } as const;

function left(ms: number) {
  const h = Math.floor(ms / 3_600_000);
  return h >= 48 ? `${Math.floor(h / 24)}d left` : h >= 1 ? `${h}h left` : `${Math.max(1, Math.floor(ms / 60000))}m left`;
}

const spotOf = (p: Post) => {
  if (p.kind !== 'zone') return p.at;
  const lats = p.coordinates.map((c) => c.lat), lngs = p.coordinates.map((c) => c.lng);
  return { lat: (Math.max(...lats) + Math.min(...lats)) / 2, lng: (Math.max(...lngs) + Math.min(...lngs)) / 2 };
};

export const AdminPosts: Component<{ engine: MapEngine | null }> = (props) => {
  const [confirming, setConfirming] = createSignal(false);
  const newest = () => [...posts].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <div class="admin-card admin-posts">
      <div class="admin-title">
        Posts <span class="admin-badge">{posts.length}</span>
      </div>
      <Show when={posts.length} fallback={<div class="admin-text">No posts on the map.</div>}>
        <ul class="admin-post-list">
          <For each={newest()}>
            {(p) => (
              <li>
                <button
                  class="admin-post-main"
                  onClick={() => props.engine?.flyTo(spotOf(p), Math.max(props.engine.zoom, 16))}
                  title="Fly to this post"
                >
                  <span class="admin-post-kind">{KIND[p.kind]}</span>
                  <span class="admin-post-text">{p.comment || '(no comment)'}</span>
                  <span class="admin-post-left">{left(p.expiresAt - Date.now())}</span>
                </button>
                <button class="admin-btn danger" onClick={() => postActions.deletePost(p.id)} aria-label="Delete this post">Delete</button>
              </li>
            )}
          </For>
        </ul>
        <Show
          when={confirming()}
          fallback={<button class="admin-btn danger" onClick={() => setConfirming(true)}>Reset all posts</button>}
        >
          <div class="admin-row">
            <span class="admin-text">Delete all {posts.length} posts?</span>
            <button class="admin-btn danger" onClick={() => { postActions.clearAll(); setConfirming(false); }}>Yes, reset</button>
            <button class="admin-btn" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </Show>
      </Show>
    </div>
  );
};
