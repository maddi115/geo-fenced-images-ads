// Turns any video (a file from your computer or the live camera) into a short square clip:
// it plays the part you picked into a 480 x 480 canvas (center crop) and records that.
// Same result everywhere: small, square, no sound, already the right way round.

const SIZE = 480;
const FPS = 30;

function pickType() {
  return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

/** seek a video element and wait until that frame is ready */
export function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(v.currentTime - t) < 0.01 && v.readyState >= 2) return resolve();
    const done = () => { v.removeEventListener('seeked', done); resolve(); };
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
}

/**
 * Record `seconds` of `source` (starting at `start` for a file) into a square clip.
 * mirror = flip it like a mirror (front camera), so it looks right without flipping later.
 */
export async function clipToSquare(
  source: HTMLVideoElement,
  opts: { start?: number; seconds: number; mirror: boolean; onProgress?: (done: number) => void },
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  const live = !!source.srcObject;
  if (!live) {
    source.pause();
    await seek(source, opts.start ?? 0);
  }

  const draw = () => {
    const vw = source.videoWidth || SIZE, vh = source.videoHeight || SIZE;
    const side = Math.min(vw, vh);
    ctx.save();
    if (opts.mirror) { ctx.translate(SIZE, 0); ctx.scale(-1, 1); }
    ctx.drawImage(source, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, SIZE, SIZE);
    ctx.restore();
  };
  draw();

  const type = pickType();
  const stream = canvas.captureStream(FPS);
  const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 1_200_000 } : undefined);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<void>((r) => { rec.onstop = () => r(); });

  rec.start(250);
  if (!live) await source.play().catch(() => {});
  const t0 = performance.now();
  const startAt = opts.start ?? 0;
  await new Promise<void>((resolve) => {
    const frame = () => {
      draw();
      // a file: follow the video's own clock (it can stall while loading); the camera: the wall clock
      const done = live ? (performance.now() - t0) / 1000 : source.currentTime - startAt;
      opts.onProgress?.(Math.min(1, done / opts.seconds));
      if (done >= opts.seconds || (!live && source.ended)) resolve();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  rec.stop();
  if (!live) source.pause();
  stream.getTracks().forEach((t) => t.stop());
  await stopped;
  return new Blob(chunks, { type: rec.mimeType || type || 'video/webm' });
}
