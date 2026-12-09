// A round profile photo, or the first letter on the person's pastel color.
import { Component, Show } from 'solid-js';
import { pastelFor } from './look';

export const Face: Component<{
  person: { key: string; name: string; avatar: string | null };
  class: string | (string | Record<string, boolean>)[];
}> = (props) => (
  <div class={props.class} style={{ background: pastelFor(props.person.key) }}>
    <Show when={props.person.avatar} fallback={<span>{props.person.name.charAt(0).toUpperCase()}</span>}>
      {(src) => <img src={src()} alt="" />}
    </Show>
  </div>
);
