// "Change photo": one clear button (the Me menu, the zone page's Upload popup). Picks an
// image, makes it small (identity/profile.ts), then `onChanged` (callers re-sign their joined
// profile so everyone sees the new photo).
import { Component, Show, createSignal } from 'solid-js';
import { setAvatarFile } from './profile';

export const ChangePhoto: Component<{ class?: string; onChanged?: () => void; label?: string }> = (props) => {
  const [error, setError] = createSignal('');
  let input!: HTMLInputElement;
  return (
    <>
      <button type="button" class={props.class ?? 'ui-btn outline sm'} onClick={() => input.click()}>
        {props.label ?? 'Change photo'}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const err = await setAvatarFile(e.currentTarget.files?.[0]);
          e.currentTarget.value = '';
          setError(err ?? '');
          if (!err) props.onChanged?.();
        }}
      />
      <Show when={error()}><div class="me-error">{error()}</div></Show>
    </>
  );
};
