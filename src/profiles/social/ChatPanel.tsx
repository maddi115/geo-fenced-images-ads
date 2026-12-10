// Chat with someone in the zone. Free and sealed (only the two of you can read it): sent
// phone to phone, or kept by the server until they are back (p2p/messages.ts).
import { Component, For, Show, createEffect, createSignal } from 'solid-js';
import { Face } from '../view/Face';
import { username } from '../../identity/profile';
import { SlideSheet } from '../view/SlideSheet';
import { chatWith, socialActions, MESSAGE_MAX, type Contact } from './social-store';

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const ChatPanel: Component<{ me: string; with: Contact; paid?: boolean; onClose: () => void }> = (props) => {
  const [text, setText] = createSignal('');
  const [error, setError] = createSignal('');
  const list = () => chatWith(props.me, props.with.key);
  let scroller: HTMLDivElement | undefined;
  let input: HTMLTextAreaElement | undefined;

  // keep the newest message in view
  createEffect(
    () => list().length,
    () => { queueMicrotask(() => scroller && (scroller.scrollTop = scroller.scrollHeight)); },
  );

  const send = () => {
    const err = socialActions.send(props.me, props.with, text(), username());
    if (err) return setError(err);
    setError('');
    setText('');
    if (input) input.value = '';
    input?.focus();
  };

  return (
    <SlideSheet label={`Chat with ${props.with.name}`} class="chat-sheet" onClose={props.onClose}>
      {(close) => (
        <>
          <div class="chat-head">
            <Face person={{ key: props.with.key, name: props.with.name, avatar: props.with.avatar }} class={['chat-face', { paid: !!props.paid }]} />
            <div class="chat-who">
              <div class="chat-name">{props.with.name}</div>
              <div class="chat-sub">Chat · free</div>
            </div>
            <button class="ui-btn ghost icon sm" onClick={() => close()} aria-label="Close">✕</button>
          </div>

          <div class="chat-list" ref={(el) => (scroller = el)}>
            <Show when={list().length} fallback={<div class="chat-empty">Say hi to {props.with.name.split('#')[0]} 👋</div>}>
              <For each={list()}>
                {(m) => (
                  <div class={['chat-msg', { mine: m.from === props.me }]}>
                    <div class="chat-bubble">{m.text}</div>
                    <div class="chat-time">{clock(m.at)}</div>
                  </div>
                )}
              </For>
              <Show when={list().some((m) => m.from === props.me && !m.delivered)}>
                <div class="chat-note">Sending… (it goes out as soon as they or the server can be reached)</div>
              </Show>
            </Show>
          </div>

          <Show when={error()}><div class="chat-error">{error()}</div></Show>
          <div class="chat-input">
            <textarea
              ref={(el) => (input = el)}
              class="ui-input"
              rows={1}
              maxlength={MESSAGE_MAX}
              placeholder="Message"
              value={text()}
              onInput={(e) => setText(e.currentTarget.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            />
            <button class="ui-btn" onClick={send} disabled={!text().trim()} aria-label="Send">Send</button>
          </div>
        </>
      )}
    </SlideSheet>
  );
};
