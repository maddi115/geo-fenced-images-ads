// A panel that slides up from the bottom of the profiles view (Upload, Chat, Messages,
// Following). No dark dimming behind it; tap outside or press Esc to slide it away.
import { Component, createSignal, onSettled } from 'solid-js';
import type { JSX } from '@solidjs/web';

export const SlideSheet: Component<{
  label: string;
  class?: string;
  onClose: () => void;
  /** close = slide away, then run `then` */
  children: (close: (then?: () => void) => void) => JSX.Element;
}> = (props) => {
  const [closing, setClosing] = createSignal(false);
  const close = (then?: () => void) => {
    if (closing()) return;
    setClosing(true);
    window.setTimeout(() => { props.onClose(); then?.(); }, 180);
  };
  onSettled(() => {
    // Esc closes this first (not the whole profiles view)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  return (
    <div class={['slide-backdrop', { closing: closing() }]} onClick={() => close()}>
      <div
        class={['slide-sheet', 'ui-card', props.class]}
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="slide-grip" aria-hidden="true" />
        {props.children(close)}
      </div>
    </div>
  );
};
