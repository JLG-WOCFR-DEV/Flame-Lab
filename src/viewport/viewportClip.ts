/** Explicit canvas video only. Never reads simulation fields or changes their clock. */
export const DEFAULT_CLIP_DURATION_MS = 5_000;
export const MAX_CLIP_DURATION_MS = 10_000;
const MAX_CLIP_BYTES = 20 * 1024 * 1024;
const WEBM_TYPES = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];

export function clipDurationMs(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_CLIP_DURATION_MS, Math.max(250, Math.round(value)))
    : DEFAULT_CLIP_DURATION_MS;
}

export function viewportClipMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
  return WEBM_TYPES.find(type => MediaRecorder.isTypeSupported(type)) ?? null;
}

export interface ViewportClip {
  finished: Promise<{ blob: Blob; durationMs: number }>;
  stop(): void;
  cancel(): void;
}

/** Owns every stream track and handler, including partial constructor/start failures. */
export function startViewportClip(canvas: HTMLCanvasElement, requestedDuration?: number): ViewportClip {
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  let stopping = false;
  let startedAt = 0;
  let byteLength = 0;
  const chunks: Blob[] = [];
  let resolveResult!: (result: { blob: Blob; durationMs: number }) => void;
  let rejectResult!: (error: Error) => void;
  const finished = new Promise<{ blob: Blob; durationMs: number }>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  const cleanup = () => {
    clearTimeout(deadline);
    clearTimeout(watchdog);
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onerror = null;
      recorder.onstop = null;
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch { /* Tracks below still belong to this clip. */ }
      }
    }
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener('ended', cancel);
      track.stop();
    }
    chunks.length = 0;
  };
  const fail = (error: Error) => {
    if (settled) return;
    settled = true;
    cleanup();
    rejectResult(error);
  };
  const cancel = () => fail(new DOMException('Enregistrement annulé.', 'AbortError'));
  const stop = () => {
    if (settled || stopping || !recorder) return;
    stopping = true;
    try { recorder.stop(); } catch (error) {
      fail(error instanceof Error ? error : new Error('Impossible de terminer le clip.'));
    }
  };
  try {
    const mimeType = viewportClipMimeType();
    if (!mimeType || typeof canvas.captureStream !== 'function') {
      throw new Error('L’enregistrement WebM est indisponible dans ce navigateur.');
    }
    stream = canvas.captureStream(30);
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
    recorder.ondataavailable = event => {
      if (settled || event.data.size === 0) return;
      byteLength += event.data.size;
      if (byteLength > MAX_CLIP_BYTES) {
        fail(new Error('Le clip dépasse la taille maximale de 20 Mio.'));
        return;
      }
      chunks.push(event.data);
    };
    recorder.onerror = () => fail(new Error('Le navigateur n’a pas pu enregistrer le clip.'));
    recorder.onstop = () => {
      if (settled) return;
      if (byteLength === 0) { fail(new Error('Le clip ne contient aucune image.')); return; }
      const blob = new Blob(chunks, { type: recorder?.mimeType || mimeType });
      const durationMs = performance.now() - startedAt;
      settled = true;
      cleanup();
      resolveResult({ blob, durationMs });
    };
    for (const track of stream.getTracks()) track.addEventListener('ended', cancel);
    startedAt = performance.now();
    recorder.start(250);
    const duration = clipDurationMs(requestedDuration);
    deadline = setTimeout(stop, duration);
    watchdog = setTimeout(() => fail(new Error('Le navigateur n’a pas terminé le clip.')), duration + 1_000);
  } catch (error) {
    fail(error instanceof Error ? error : new Error('Impossible de démarrer le clip.'));
  }
  return { finished, stop, cancel };
}
