// Two lists, opened from the top of the box: Messages (everyone you've chatted with,
// newest first) and Following (everyone you follow). Tap someone to chat / jump to them.
import { Component, For, Show } from 'solid-js';
import { Face } from '../view/Face';
import { SlideSheet } from '../view/SlideSheet';
import { conversations, follows, socialActions, type Contact } from './social-store';

const ago = (t: number) => {
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
};

export const PeopleList: Component<{
  kind: 'messages' | 'following';
  me: string;
  onChat: (c: Contact) => void;
  onJump: (key: string) => boolean;
  onClose: () => void;
}> = (props) => {
  const title = () => (props.kind === 'messages' ? 'Messages' : 'Following');
  return (
    <SlideSheet label={title()} class="list-sheet" onClose={props.onClose}>
      {(close) => (
        <>
          <div class="list-head">
            <div class="list-title">{title()}</div>
            <button class="ui-btn ghost icon sm" onClick={() => close()} aria-label="Close">✕</button>
          </div>
          <Show when={props.kind === 'messages'}>
            <Show when={conversations(props.me).length} fallback={<div class="list-empty">No messages yet. Pick someone and tap 💬 Message.</div>}>
              <div class="list-rows">
                <For each={conversations(props.me)}>
                  {(c) => {
                    const contact = (): Contact => c.contact ?? { key: c.key, name: 'Someone', avatar: null };
                    return (
                      <button class="list-row" onClick={() => close(() => props.onChat(contact()))}>
                        <Face person={contact()} class="list-face" />
                        <span class="list-text">
                          <span class="list-name">{contact().name}</span>
                          <span class="list-sub">{c.last.from === props.me ? 'You: ' : ''}{c.last.text}</span>
                        </span>
                        <span class="list-time">{ago(c.last.at)}</span>
                      </button>
                    );
                  }}
                </For>
              </div>
            </Show>
          </Show>
          <Show when={props.kind === 'following'}>
            <Show when={follows().length} fallback={<div class="list-empty">You don't follow anyone yet. Pick someone and tap + Follow.</div>}>
              <div class="list-rows">
                <For each={[...follows()].reverse()}>
                  {(f) => (
                    <div class="list-row">
                      <button class="list-row-main" onClick={() => { if (props.onJump(f.who)) close(); }} title="Go to them in this zone">
                        <Face person={{ key: f.who, name: f.name, avatar: f.avatar }} class="list-face" />
                        <span class="list-text">
                          <span class="list-name">{f.name}</span>
                          <span class="list-sub">Following since {new Date(f.at).toLocaleDateString()}</span>
                        </span>
                      </button>
                      <button class="ui-btn outline sm" onClick={() => socialActions.unfollow(f.who)}>Unfollow</button>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Show>
        </>
      )}
    </SlideSheet>
  );
};
