import { useEffect, useRef, useState, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { openClipSound, type ClipSound } from './audio/clipSound.ts';
import { openClipFrame, type ClipFormat } from './clipFrame.ts';

/** MP4 first: phones, messengers and editors all open it. */
const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
/** A clip stops by itself after this (s): it is held in memory until the end. */
export const CLIP_MAX_SECONDS = 120;
/** Bits per pixel and per picture. The browser's own choice turns flames into squares. */
const BITS = 0.25;

function clipType() {
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function' || typeof MediaRecorder === 'undefined') return undefined;
  return TYPES.find((type) => MediaRecorder.isTypeSupported(type));
}
export const clipExtension = (mimeType: string) => (mimeType.startsWith('video/mp4') ? 'mp4' : 'webm');

/** Own the stream until the final dataavailable/stop pair, or discard it on cancellation. */
export function recordClip(canvas: Pick<HTMLCanvasElement, 'captureStream'>, mimeType: string, signal: AbortSignal,
  onComplete: (blob: Blob) => void, onError: (message: string) => void, sound: MediaStreamTrack | null = null, videoBitsPerSecond?: number) {
  signal.throwIfAborted();
  const stream = canvas.captureStream(30);
  if (sound) stream.addTrack(sound);
  let recorder: MediaRecorder;
  const chunks: Blob[] = [];
  const release = () => {
    signal.removeEventListener('abort', cancel);
    for (const track of stream.getTracks()) track.stop();
    chunks.length = 0;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onerror = null;
      recorder.onstop = null;
    }
  };
  const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
  function cancel() {
    try { stop(); } finally { release(); }
  }
  try {
    recorder = new MediaRecorder(stream, { mimeType, ...(videoBitsPerSecond ? { videoBitsPerSecond, audioBitsPerSecond: 160_000 } : {}) });
    recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      release();
      if (blob.size) onComplete(blob);
      else onError('Le clip est vide. Laissez défiler quelques images avant de l’arrêter.');
    };
    recorder.onerror = () => { cancel(); onError('L’enregistrement du clip a échoué.'); };
    signal.addEventListener('abort', cancel, { once: true });
    recorder.start(1000);
    return stop;
  } catch (error) {
    release();
    throw error;
  }
}

/** Basique changes its own fineness while it draws; the film keeps one size. */
function steadyCopy(source: HTMLCanvasElement, size: { width: number; height: number }) {
  const copy = document.createElement('canvas');
  copy.width = size.width;
  copy.height = size.height;
  const context = copy.getContext('2d', { alpha: false })!;
  let frame = 0;
  const draw = () => { context.drawImage(source, 0, 0, size.width, size.height); frame = requestAnimationFrame(draw); };
  draw();
  return { canvas: copy, end: () => cancelAnimationFrame(frame) };
}

type Take = { abort: AbortController; stop: () => void; sound: ClipSound | null; end: () => void };

/** C232a: a viewfinder in the shape of the film, then a take with the sound of the studio. */
export function useClipRecording({ ready, canvasRef, coreRef, listen, download, report }: {
  ready: boolean; canvasRef: RefObject<HTMLCanvasElement | null>; coreRef: RefObject<FlameEngine | null>;
  /** Where the studio's sound goes during a take; null after. */
  listen: (feed: ((stream: MediaStream) => void) | null) => void;
  download: (blob: Blob, extension: string) => Promise<boolean>; report: (message: string) => void;
}) {
  const [mimeType] = useState(clipType);
  const [format, setFormat] = useState<ClipFormat | null>(null);
  const [phase, setPhase] = useState<'cadre' | 'prise' | 'fin'>('cadre');
  const [seconds, setSeconds] = useState(0);
  /** A take whose saving was refused or missed: it can be offered again. */
  const [kept, setKept] = useState<Blob | null>(null);
  const frame = useRef<ReturnType<typeof openClipFrame> | null>(null);
  const take = useRef<Take | null>(null);

  const endTake = () => {
    const last = take.current;
    if (!last) return;
    take.current = null;
    listen(null);
    last.sound?.close();
    last.end();
    frame.current?.recording(false);
    setPhase('cadre');
  };
  const close = () => {
    frame.current?.close();
    frame.current = null;
    setFormat(null);
    setKept(null);
  };
  const save = async (blob: Blob) => {
    const saved = await download(blob, clipExtension(blob.type));
    setKept(saved ? null : blob);
    if (saved) report('Clip téléchargé.');
  };
  const latest = useRef({ endTake, close });
  useEffect(() => { latest.current = { endTake, close }; });
  useEffect(() => {
    if (!ready) return;
    // Leaving the page loses the take; a scene replaced under it only ends it.
    const discard = () => { take.current?.abort.abort(); latest.current.endTake(); };
    window.addEventListener('pagehide', discard);
    return () => {
      window.removeEventListener('pagehide', discard);
      take.current?.stop();
      latest.current.close();
    };
  }, [ready]);
  useEffect(() => {
    if (phase !== 'prise') return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      const now = Math.floor((performance.now() - started) / 1000);
      setSeconds(now);
      if (now >= CLIP_MAX_SECONDS) stop();
    }, 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  const stop = () => { if (take.current) { setPhase('fin'); take.current.stop(); } };
  const shape = (next: ClipFormat) => {
    const canvas = canvasRef.current, core = coreRef.current;
    if (!ready || !mimeType || !canvas || !core || take.current) return;
    if (frame.current) frame.current.shape(next); else frame.current = openClipFrame(canvas, core, next);
    setFormat(next);
    report('');
  };
  const start = () => {
    const canvas = canvasRef.current, core = coreRef.current, size = frame.current?.size;
    if (!ready || !mimeType || !canvas || !core || !size || take.current) return;
    const abort = new AbortController(), sound = openClipSound();
    const copy = core.renderProfile === 'approx' ? steadyCopy(canvas, size) : null;
    const over = (message: string) => { latest.current.endTake(); report(message); };
    try {
      const end = recordClip(copy?.canvas ?? canvas, mimeType, abort.signal, (blob) => {
        over('');
        void save(blob);
      }, over, sound?.track ?? null, size.width * size.height * 30 * BITS);
      core.holdSdr?.(true);
      take.current = { abort, stop: end, sound, end: () => { copy?.end(); core.holdSdr?.(false); } };
      if (sound) listen(sound.feed);
      frame.current?.recording(true);
      setSeconds(0);
      setKept(null);
      setPhase('prise');
      report('');
    } catch {
      sound?.close();
      copy?.end();
      report('Enregistrement impossible sur ce navigateur.');
    }
  };
  return { available: Boolean(mimeType), format, phase, seconds, shape, start, stop, keep: kept ? () => { void save(kept); } : null, close: () => { if (!take.current) close(); } };
}
