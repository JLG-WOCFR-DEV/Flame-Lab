import { useEffect, useRef, useState } from 'react';
import { EFFECT_LIBRARY_PREVIEW_CAPTURE, effectLibraryAtlasSrc } from '../../workbench/effectLibrary';

// Serialize decode as well as playback. A cancelled decode releases its bitmap
// before the next one starts, including rapid keyboard navigation.
let decodeQueue: Promise<void> = Promise.resolve();

export function EffectPreviewAnimation({ id }: { id: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let bitmap: ImageBitmap | undefined;
    let animation = 0;
    let observer: IntersectionObserver | undefined;
    const stop = () => {
      abort.abort();
      cancelAnimationFrame(animation);
      bitmap?.close();
      bitmap = undefined;
      setReady(false);
    };
    const onVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener('visibilitychange', onVisibility);
    const canvas = canvasRef.current;
    if (canvas) {
      observer = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); });
      observer.observe(canvas);
    }
    decodeQueue = decodeQueue.catch(() => {}).then(async () => {
      try {
        if (abort.signal.aborted || document.hidden) return;
        const response = await fetch(effectLibraryAtlasSrc(id), { signal: abort.signal });
        if (!response.ok) throw new Error('Aperçu indisponible');
        const blob = await response.blob();
        if (abort.signal.aborted) return;
        const decoded = await createImageBitmap(blob);
        if (abort.signal.aborted) { decoded.close(); return; }
        bitmap = decoded;
        const { tileSize, columns, frameCount, fps } = EFFECT_LIBRARY_PREVIEW_CAPTURE;
        if (bitmap.width !== columns * tileSize || bitmap.height !== Math.ceil(frameCount / columns) * tileSize) {
          stop(); return;
        }
        const context = canvas?.getContext('2d');
        if (!context) { stop(); return; }
        const start = performance.now();
        let lastFrame = -1;
        const draw = (now: number) => {
          if (!bitmap || abort.signal.aborted) return;
          const frame = Math.floor((now - start) * fps / 1000) % frameCount;
          if (frame !== lastFrame) {
            context.drawImage(bitmap, (frame % columns) * tileSize,
              Math.floor(frame / columns) * tileSize, tileSize, tileSize, 0, 0, tileSize, tileSize);
            lastFrame = frame;
          }
          animation = requestAnimationFrame(draw);
        };
        draw(start);
        setReady(true);
      } catch { stop(); } // Keep the poster on HTTP/decode/context errors.
    });
    return () => {
      stop();
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [id]);
  return <canvas ref={canvasRef} width={256} height={256} className="volume-fx-card__animation"
    data-ready={ready ? 'true' : 'false'} aria-hidden="true" />;
}
