// Make a clip.
//   Preview video: pick ANY video from your computer and choose which 5 seconds to keep
//   (it's clipped for you), or record 5 seconds with the camera.
//   Check in: camera only, 3 seconds (it shows you're really here today).
// Everything goes through clip-encode.ts: square, small, no sound. Watch it back, keep or redo.

import { Component, Show, createSignal, flush, onSettled, untrack } from 'solid-js';
import { CLIP_RULES, type ClipKind } from './clip-types';
import { clipActions } from './clips-store';
import { clipToSquare, seek } from './clip-encode';
import './clips.css';

type Phase = 'choose' | 'starting' | 'camera' | 'recording' | 'trim' | 'clipping' | 'review' | 'saving' | 'no-camera';

const TITLE: Record<ClipKind, string> = { preview: 'Preview video', checkin: 'Check in' };
const WHAT: Record<ClipKind, string> = {
  preview: 'Plays when people look at your profile.',
  checkin: "Shows people you're here today.",
};

const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export const ClipRecorder: Component<{ kind: ClipKind; onClose: (saved: boolean) => void }> = (props) => {
  // which clip this is never changes while it's open: read it once
  const kind = untrack(() => props.kind);
  const rule = CLIP_RULES[kind];
  const secs = rule.seconds;
  const [phase, setPhase] = createSignal<Phase>(kind === 'preview' ? 'choose' : 'starting');
  const [error, setError] = createSignal('');
  const [progress, setProgress] = createSignal(0);
  const [reviewUrl, setReviewUrl] = createSignal<string | null>(null);
  // picked file
  const [fileUrl, setFileUrl] = createSignal<string | null>(null);
  const [duration, setDuration] = createSignal(0);
  const [start, setStart] = createSignal(0);
  let camVideo: HTMLVideoElement | undefined;
  let fileVideo: HTMLVideoElement | undefined;
  let stream: MediaStream | null = null;
  let made: Blob | null = null;
  let cameFrom: 'camera' | 'trim' = 'camera';

  const stopCamera = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };
  const freeReview = () => { const u = reviewUrl(); if (u) URL.revokeObjectURL(u); setReviewUrl(null); made = null; };
  const maxStart = () => Math.max(0, duration() - secs);

  // ---------------------------------------------------------------- camera
  const startCamera = async () => {
    setError('');
    if (phase() !== 'starting') {
      setPhase('starting');
      flush(); // put the camera's <video> on the page now
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } }, audio: false });
      if (camVideo) { camVideo.srcObject = stream; await camVideo.play().catch(() => {}); }
      setPhase('camera');
    } catch {
      setPhase('no-camera');
    }
  };
  const record = async () => {
    if (!camVideo || !stream) return;
    cameFrom = 'camera';
    setPhase('recording');
    setProgress(0);
    try {
      made = await clipToSquare(camVideo, { seconds: secs, mirror: true, onProgress: setProgress });
      setReviewUrl(URL.createObjectURL(made));
      setPhase('review');
    } catch {
      setError("Couldn't record here. Try another browser.");
      setPhase('camera');
    }
  };

  // ---------------------------------------------------------------- a video from the computer
  const pickFile = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('video/')) { setError('Pick a video file'); return; }
    setError('');
    stopCamera();
    const old = fileUrl();
    if (old) URL.revokeObjectURL(old);
    setDuration(0);
    setStart(0);
    setFileUrl(URL.createObjectURL(f));
    setPhase('trim');
  };
  const onFileReady = () => {
    const v = fileVideo;
    if (!v) return;
    const d = Number.isFinite(v.duration) ? v.duration : 0;
    if (!d) { setError("That video can't be played here. Try an MP4 or WebM."); setPhase('choose'); return; }
    setDuration(d);
    v.currentTime = 0;
    v.play().catch(() => {});
  };
  // loop the chosen part while you choose
  const onFileTime = () => {
    const v = fileVideo;
    if (v && phase() === 'trim' && v.currentTime >= start() + secs) v.currentTime = start();
  };
  const moveStart = (s: number) => {
    setStart(s);
    if (fileVideo) { fileVideo.currentTime = s; fileVideo.play().catch(() => {}); }
  };
  const clip = async () => {
    const v = fileVideo;
    if (!v) return;
    cameFrom = 'trim';
    setPhase('clipping');
    setProgress(0);
    try {
      made = await clipToSquare(v, { start: start(), seconds: Math.min(secs, duration() - start()), mirror: false, onProgress: setProgress });
      setReviewUrl(URL.createObjectURL(made));
      setPhase('review');
    } catch {
      setError("Couldn't clip that video here. Try another one.");
      setPhase('trim');
      await seek(v, start());
    }
  };

  // ---------------------------------------------------------------- keep / redo
  const redo = () => {
    freeReview();
    if (cameFrom === 'trim') { setPhase('trim'); moveStart(start()); }
    else setPhase(stream ? 'camera' : 'no-camera');
  };
  const keep = async () => {
    if (!made) return;
    setPhase('saving');
    const err = await clipActions.save(kind, made);
    if (err) { setError(err); setPhase('review'); return; }
    props.onClose(true);
  };

  onSettled(() => {
    if (kind === 'checkin') startCamera();
    return () => {
      stopCamera();
      freeReview();
      const f = fileUrl();
      if (f) URL.revokeObjectURL(f);
    };
  });

  const ring = () => (phase() === 'recording' || phase() === 'clipping' ? progress() : phase() === 'review' ? 1 : 0);
  const showStage = () => phase() !== 'choose';

  return (
    <div class="clip-backdrop" onClick={() => props.onClose(false)}>
      <div class="clip-card ui-card" role="dialog" aria-modal="true" aria-label={TITLE[kind]} onClick={(e) => e.stopPropagation()}>
        <div class="clip-head">
          <div>
            <div class="clip-title">{TITLE[kind]}</div>
            <div class="ui-muted">{WHAT[kind]} {secs} seconds · stays {rule.life}.</div>
          </div>
          <button class="ui-btn ghost icon sm" onClick={() => props.onClose(false)} aria-label="Close">✕</button>
        </div>

        {/* preview: pick a video or record */}
        <Show when={phase() === 'choose'}>
          <div class="clip-choose">
            <label class="clip-option">
              <span class="clip-option-icon">🎞️</span>
              <span class="clip-option-text">
                <span class="clip-option-title">Pick a video</span>
                <span class="ui-muted">Any length from your computer or phone. You choose which {secs} seconds.</span>
              </span>
              <input type="file" accept="video/*" onChange={(e) => { pickFile(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
            </label>
            <button class="clip-option" onClick={startCamera}>
              <span class="clip-option-icon">●</span>
              <span class="clip-option-text">
                <span class="clip-option-title">Record {secs} seconds</span>
                <span class="ui-muted">With your camera. It stops by itself.</span>
              </span>
            </button>
          </div>
        </Show>

        <Show when={showStage()}>
          <div class="clip-stage">
            {/* camera */}
            <Show when={phase() === 'starting' || phase() === 'camera' || phase() === 'recording' || phase() === 'no-camera'}>
              <video class="clip-video mirror" ref={(el) => (camVideo = el)} muted playsinline autoplay />
            </Show>
            {/* the picked video, looping the chosen part */}
            <Show when={(phase() === 'trim' || phase() === 'clipping') && fileUrl()}>
              {(u) => (
                <video
                  class="clip-video"
                  ref={(el) => (fileVideo = el)}
                  src={u()}
                  muted
                  playsinline
                  preload="auto"
                  onLoadedMetadata={onFileReady}
                  onTimeUpdate={onFileTime}
                />
              )}
            </Show>
            <Show when={phase() === 'review' && reviewUrl()}>
              {(u) => <video class="clip-video" src={u()} muted playsinline autoplay loop />}
            </Show>

            <Show when={phase() === 'no-camera'}>
              <div class="clip-overlay">No camera here.{kind === 'preview' ? ' Pick a video instead.' : ''}</div>
            </Show>
            <Show when={phase() === 'starting'}>
              <div class="clip-overlay">Starting camera…</div>
            </Show>
            <Show when={phase() === 'recording'}>
              <div class="clip-timer">{Math.max(1, Math.ceil(secs * (1 - progress())))}</div>
            </Show>
            <Show when={phase() === 'clipping'}>
              <div class="clip-badge">Clipping… {Math.round(progress() * 100)}%</div>
            </Show>
            <svg class="clip-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="48" pathLength="1" class="clip-ring-track" />
              <circle cx="50" cy="50" r="48" pathLength="1" class="clip-ring-fill" style={{ 'stroke-dashoffset': `${1 - ring()}` }} />
            </svg>
          </div>
        </Show>

        {/* choose which part */}
        <Show when={phase() === 'trim'}>
          <div class="clip-trim">
            <Show
              when={maxStart() > 0}
              fallback={<div class="ui-muted">{duration() ? `The whole video (${duration().toFixed(1)} s)` : 'Loading the video…'}</div>}
            >
              <input
                type="range"
                class="clip-range"
                min="0"
                max={maxStart()}
                step="0.1"
                value={start()}
                aria-label={`Which ${secs} seconds`}
                onInput={(e) => moveStart(Number(e.currentTarget.value))}
              />
              <div class="clip-trim-text ui-muted">
                Keeping {time(start())} – {time(Math.min(duration(), start() + secs))} of {time(duration())} · slide to pick
              </div>
            </Show>
          </div>
        </Show>

        <Show when={error()}><div class="clip-error">{error()}</div></Show>

        <div class="clip-actions">
          <Show when={phase() === 'camera'}>
            <Show when={kind === 'preview'}>
              <button class="ui-btn outline" onClick={() => { stopCamera(); setPhase('choose'); }}>‹ Back</button>
            </Show>
            <button class="ui-btn wide" onClick={record}>● Record {secs}s</button>
          </Show>
          <Show when={phase() === 'no-camera' && kind === 'preview'}>
            <button class="ui-btn wide" onClick={() => setPhase('choose')}>‹ Back</button>
          </Show>
          <Show when={phase() === 'recording'}>
            <button class="ui-btn wide" disabled>Recording…</button>
          </Show>
          <Show when={phase() === 'trim'}>
            <button class="ui-btn outline" onClick={() => setPhase('choose')}>‹ Back</button>
            <button class="ui-btn wide" onClick={clip} disabled={!duration()}>Use these {Math.min(secs, Math.max(1, Math.round(duration()))) || secs} seconds</button>
          </Show>
          <Show when={phase() === 'clipping'}>
            <button class="ui-btn wide" disabled>Clipping…</button>
          </Show>
          <Show when={phase() === 'review' || phase() === 'saving'}>
            <button class="ui-btn outline" onClick={redo} disabled={phase() === 'saving'}>Redo</button>
            <button class="ui-btn wide" onClick={keep} disabled={phase() === 'saving'}>
              {phase() === 'saving' ? 'Saving…' : kind === 'checkin' ? 'Check in' : 'Use this video'}
            </button>
          </Show>
        </div>
      </div>
    </div>
  );
};
