// Making a post, step by step: the "+ Post" button, then one panel that walks through
// 1 What kind → 2 Where (the map takes over) → 3 Say something → 4 Check and post.
// One question per screen; "Step 2 of 4" and Back / Next always in the same place.

import { Component, Match, Show, Switch, createSignal, flush } from 'solid-js';
import type { LatLng } from '../../map/geo-types';
import type { PostKind } from '../post-types';
import type { MapEngine } from '../../map/engine/engine';
import { draft, busy, message, postActions, PRICE_BY_KIND } from '../posts-store';
import { formatPrice } from '../../payments/checkout';
import { isPaid, paidActions } from '../../paid-user/paid-store';
import { STEPS, type StepId } from './steps';
import { StepKind } from './StepKind';
import { StepWhere } from './StepWhere';
import { StepSay } from './StepSay';
import { StepCheck } from './StepCheck';
import '../posts.css';

const centerOf = (c: LatLng[]): LatLng => {
  const lats = c.map((p) => p.lat), lngs = c.map((p) => p.lng);
  return { lat: (Math.max(...lats) + Math.min(...lats)) / 2, lng: (Math.max(...lngs) + Math.min(...lngs)) / 2 };
};

export const PostFlow: Component<{ engine: MapEngine | null }> = (props) => {
  const [open, setOpen] = createSignal(false);
  const [step, setStep] = createSignal<StepId>('kind');
  const [note, setNote] = createSignal('');
  const [toast, setToast] = createSignal('');
  let toastTimer = 0;

  const index = () => STEPS.findIndex((s) => s.id === step());
  const price = () => PRICE_BY_KIND[draft.kind];

  // ---------------------------------------------------------------- moving between steps
  /** leave the current step tidily (stop the map tools it started) */
  const leaveWhere = (confirm: boolean) => {
    if (draft.kind === 'zone') postActions.stopDraw();
    else if (confirm && props.engine) postActions.setPicked(props.engine.center());
    else postActions.cancelPicking();
  };

  const enterWhere = () => {
    if (draft.kind === 'zone') return; // the bar has Rect / Shape
    postActions.startPicking();
    if (draft.at && props.engine) props.engine.flyTo(draft.at, Math.max(props.engine.zoom, 16));
  };

  const go = (to: StepId) => {
    setNote('');
    if (step() === 'where') leaveWhere(STEPS.findIndex((s) => s.id === to) > index());
    setStep(to);
    if (to === 'where') enterWhere();
  };

  const canNext = () => {
    switch (step()) {
      case 'kind': return true;
      case 'where': return draft.kind !== 'zone' || !!draft.coordinates;
      case 'say': return !!draft.comment.trim() && (draft.kind === 'pixel' || !!draft.imageUrl);
      default: return false;
    }
  };
  const next = () => {
    if (step() === 'kind') return pickKind(draft.kind);
    if (canNext()) go(STEPS[index() + 1].id);
  };
  const back = () => { if (index() > 0) go(STEPS[index() - 1].id); };

  const pickKind = (kind: PostKind) => {
    if (PRICE_BY_KIND[kind] > 0 && !isPaid()) {
      setNote('Custom icons and zone images need a paid login. Sign in, then pick it again.');
      paidActions.openLogin();
      return;
    }
    if (kind !== draft.kind) {
      postActions.setKind(kind);
      flush(); // Solid 2: store reads stay old until a flush; step 2 needs the new kind
    }
    go('where');
  };

  // ---------------------------------------------------------------- open / close / post
  const start = () => {
    postActions.cancelDraft(); // fresh draft
    setStep('kind');
    setNote('');
    setOpen(true);
  };
  const close = () => {
    postActions.cancelDraft(); // also stops picking / drawing
    setOpen(false);
    setStep('kind');
  };

  const post = async () => {
    const spot = draft.kind === 'zone' ? (draft.coordinates ? centerOf(draft.coordinates) : null) : draft.at;
    const ok = await postActions.submit();
    if (!ok) return;
    setOpen(false);
    setStep('kind');
    if (spot && props.engine) props.engine.flyTo(spot, Math.max(props.engine.zoom, 16));
    clearTimeout(toastTimer);
    setToast(message() || 'Posted ✓');
    toastTimer = window.setTimeout(() => setToast(''), 3500);
  };

  return (
    <>
      <Show when={toast()}>
        <div class="flow-toast ui-card" role="status">{toast()}</div>
      </Show>

      <Show
        when={open()}
        fallback={
          <button class="flow-start ui-btn" onClick={start} aria-label="Make a post">
            <span class="flow-start-plus">＋</span> Post
          </button>
        }
      >
        <section class={['flow', 'ui-card', { compact: step() === 'where' }]} aria-label="Make a post">
          <header class="flow-head">
            <div class="flow-step">
              <span class="ui-muted">Step {index() + 1} of {STEPS.length}</span>
              <span class="flow-step-title">{STEPS[index()].title}</span>
            </div>
            <button class="ui-btn ghost icon sm" onClick={close} aria-label="Cancel this post">✕</button>
          </header>
          <div class="flow-progress" aria-hidden="true">
            {STEPS.map((_, i) => <span class={['flow-progress-bar', { done: i <= index() }]} />)}
          </div>

          <div class="flow-body">
            <Switch>
              <Match when={step() === 'kind'}><StepKind onPick={pickKind} /></Match>
              <Match when={step() === 'where'}><StepWhere engine={props.engine} /></Match>
              <Match when={step() === 'say'}><StepSay /></Match>
              <Match when={step() === 'check'}><StepCheck /></Match>
            </Switch>
            <Show when={note()}>
              <div class="flow-message">{note()}</div>
            </Show>
          </div>

          <footer class="flow-foot">
            <button class="ui-btn outline" onClick={back} disabled={index() === 0}>‹ Back</button>
            <Show
              when={step() === 'check'}
              fallback={<button class="ui-btn" onClick={next} disabled={!canNext()}>Next ›</button>}
            >
              <button class="ui-btn" onClick={post} disabled={busy()}>
                {busy() ? 'Posting…' : price() > 0 ? `Pay ${formatPrice(price())} & post` : 'Post for free'}
              </button>
            </Show>
          </footer>
        </section>
      </Show>
    </>
  );
};
