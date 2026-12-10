// A small button that opens a card under it; closes on outside click or Esc.
// Used by the Me and Admin menus on the map.
import { Component, Show, createSignal, onSettled } from 'solid-js';
import type { JSX } from '@solidjs/web';

export const Popover: Component<{
  label: JSX.Element;
  title: string;
  buttonClass?: string;
  align?: 'left' | 'right';
  /** open above the button (it sits at the bottom of the screen) */
  up?: boolean;
  /** while true, clicking outside doesn't close it (e.g. drawing a zone on the map) */
  stayOpen?: () => boolean;
  children: JSX.Element;
}> = (props) => {
  const [open, setOpen] = createSignal(false);
  let root: HTMLDivElement | undefined;
  onSettled(() => {
    const onDown = (e: PointerEvent) => { if (open() && root && !root.contains(e.target as Node) && !props.stayOpen?.()) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  });
  return (
    <div class="popover" ref={(el) => (root = el)}>
      <button
        class={props.buttonClass ?? 'ui-btn secondary'}
        onClick={() => setOpen(!open())}
        aria-expanded={open() ? 'true' : 'false'}
        title={props.title}
      >
        {props.label}
      </button>
      <Show when={open()}>
        <div class={['popover-card', 'ui-card', props.align === 'right' ? 'right' : 'left', { up: !!props.up }]}>{props.children}</div>
      </Show>
    </div>
  );
};
