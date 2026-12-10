// Record a clip with the camera (it stops by itself at 5 s for a preview, 3 s for a
// check-in), watch it back, then keep it or redo it. Or upload a short video instead.

import { Component, Show, createSignal, onSettled } from 'solid-js';
import { CLIP_RULES, type ClipKind } from './clip-types';
import { clipActions } from './clips-store';
import './clips.css';

type Phase = 'starting' | 'ready' | 'recording' | 'review' | 'saving' | 'no-camera';

const TITLE: Record<ClipKind, string> = { preview: 'Preview video', checkin: 'Check in' };
const WHAT: Record<ClipKind, string> = {
  preview: 'Plays when people look at your profile.',
  checkin: "Lets people see you're here today.",
};

export const ClipRecorder: Component<{ kind: ClipKind; onClose: (saved: boolean) => void }> = (props) => {
  const rule = CLIP_RULES[props.kind];
  const [phase, setPhase] = createSignal<Phase>('starting');
  const [error, setError] = createSignal('');
  const [left, setLeft] = createSignal(rule.seconds);
  const [reviewUrl, setReviewUrl] = createSignal<string | null>(null);
  let live: HTMLVideoElement | undefined;
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let recorded: Blob | null = null;
  let tick = 0;

  const stopCamera = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

  const startCamera = async () => {
    setPhase('starting');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } }, audio: false });
      if (live) { live.srcObject = stream; await live.play().catch(() => {}); }
      setPhase('ready');
    } catch {
      setPhase('no-camera');
    }
  };

  const record = () => {
    if (!stream) return;
    const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    const chunks: Blob[] = [];
    recorder = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 1_500_000 } : undefined);
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      recorded = new Blob(chunks, { type: recorder?.mimeType || type || 'video/webm' });
      setReviewUrl(URL.createObjectURL(recorded));
      setPhase('review');
    };
    recorder.start();
    setPhase('recording');
    const t0 = performance.now();
    setLeft(rule.seconds);
    const step = () => {
      const s = rule.seconds - (performance.now() - t0) / 1000;
      setLeft(Math.max(0, s));
      if (s <= 0) recorder?.state === 'recording' && recorder.stop();
      else tick = requestAnimationFrame(step);
    };
    tick = requestAnimationFrame(step);
  };

  const redo = () => {
    const u = reviewUrl();
    if (u) URL.revokeObjectURL(u);
    setReviewUrl(null);
    recorded = null;
    setPhase(stream ? 'ready' : 'no-camera');
  };

  const keep = async (blob: Blob, fromCamera: boolean) => {
    setPhase('saving');
    const err = await clipActions.save(props.kind, blob, fromCamera);
    if (err) { setError(err); setPhase(stream ? 'ready' : 'no-camera'); return; }
    props.onClose(true);
  };

  onSettled(() => {
    startCamera();
    return () => {
      cancelAnimationFrame(tick);
      if (recorder?.state === 'recording') recorder.stop();
      stopCamera();
      const u = reviewUrl();
      if (u) URL.revokeObjectURL(u);
    };
  });

  const progress = () => 1 - left() / rule.seconds;

  return (
    <div class="clip-backdrop" onClick={() => props.onClose(false)}>
      <div class="clip-card ui-card" role="dialog" aria-modal="true" aria-label={TITLE[props.kind]} onClick={(e) => e.stopPropagation()}>
        <div class="clip-head">
          <div>
            <div class="clip-title">{TITLE[props.kind]}</div>
            <div class="ui-muted">{WHAT[props.kind]} {rule.seconds} seconds · stays {rule.life}.</div>
          </div>
          <button class="ui-btn ghost icon sm" onClick={() => props.onClose(false)} aria-label="Close">✕</button>
        </div>

        <div class="clip-stage">
          <Show
            when={phase() === 'review' && reviewUrl()}
            fallback={
              <>
                <video class="clip-video mirror" ref={(el) => (live = el)} muted playsinline autoplay />
                <Show when={phase() === 'no-camera'}>
                  <div class="clip-overlay">No camera here. Upload a short video instead.</div>
                </Show>
                <Show when={phase() === 'starting'}>
                  <div class="clip-overlay">Starting camera…</div>
                </Show>
                <Show when={phase() === 'recording'}>
                  <div class="clip-timer">{Math.ceil(left())}</div>
                </Show>
              </>
            }
          >
            {(u) => <video class="clip-video mirror" src={u()} muted playsinline autoplay loop />}
          </Show>
          <svg class="clip-ring" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="48" pathLength="1" class="clip-ring-track" />
            <circle cx="50" cy="50" r="48" pathLength="1" class="clip-ring-fill" style={{ 'stroke-dashoffset': `${1 - (phase() === 'recording' ? progress() : phase() === 'review' ? 1 : 0)}` }} />
          </svg>
        </div>

        <Show when={error()}><div class="clip-error">{error()}</div></Show>

        <div class="clip-actions">
          <Show when={phase() === 'ready'}>
            <button class="ui-btn wide" onClick={record}>● Record {rule.seconds}s</button>
          </Show>
          <Show when={phase() === 'recording'}>
            <button class="ui-btn wide" disabled>Recording…</button>
          </Show>
          <Show when={phase() === 'review' || phase() === 'saving'}>
            <button class="ui-btn outline" onClick={redo} disabled={phase() === 'saving'}>Redo</button>
            <button class="ui-btn wide" onClick={() => recorded && keep(recorded, true)} disabled={phase() === 'saving'}>
              {phase() === 'saving' ? 'Saving…' : props.kind === 'checkin' ? 'Check in' : 'Use this video'}
            </button>
          </Show>
        </div>
        <Show when={phase() !== 'recording' && phase() !== 'review' && phase() !== 'saving'}>
          <label class="clip-upload">
            Or upload a video (up to {rule.seconds} s)
            <input
              type="file"
              accept="video/*"
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (f) keep(f, false);
              }}
            />
          </label>
        </Show>
      </div>
    </div>
  );
};
