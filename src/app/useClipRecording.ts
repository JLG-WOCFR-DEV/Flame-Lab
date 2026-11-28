import { useEffect, useRef, useState } from 'react';

function webmType() {
  if (typeof HTMLCanvasElement.prototype.captureStream !== 'function' || typeof MediaRecorder === 'undefined') return undefined;
  return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
}

/** Own the stream until the final dataavailable/stop pair, or discard it on cancellation. */
export function recordClip(canvas: HTMLCanvasElement, mimeType: string, signal: AbortSignal,
  onComplete: (blob: Blob) => void, onError: (message: string) => void) {
  signal.throwIfAborted();
  const stream = canvas.captureStream(30);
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
    recorder = new MediaRecorder(stream, { mimeType });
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

export function useClipRecording(ready: boolean, report: (message: string) => void) {
  const [mimeType] = useState(webmType);
  const [state, setState] = useState<'idle' | 'recording' | 'stopping'>('idle');
  const clip = useRef<{ abort: AbortController; stop: () => void } | null>(null);
  useEffect(() => {
    const discard = () => {
      clip.current?.abort.abort();
      clip.current = null;
    };
    if (!ready) setState('idle');
    window.addEventListener('pagehide', discard);
    return () => { discard(); window.removeEventListener('pagehide', discard); };
  }, [ready]);

  const toggle = (canvas: HTMLCanvasElement, download: (blob: Blob) => void) => {
    if (clip.current) {
      setState('stopping');
      clip.current.stop();
      return;
    }
    if (!ready || !mimeType) return;
    const abort = new AbortController();
    const finish = (message: string) => {
      clip.current = null;
      setState('idle');
      report(message);
    };
    try {
      const stop = recordClip(canvas, mimeType, abort.signal, (blob) => {
        download(blob);
        finish('Clip WebM téléchargé.');
      }, finish);
      clip.current = { abort, stop };
      setState('recording');
      report('');
    } catch {
      finish('Enregistrement WebM indisponible sur ce navigateur.');
    }
  };
  return { available: Boolean(mimeType), busy: state !== 'idle', stopping: state === 'stopping', toggle };
}
