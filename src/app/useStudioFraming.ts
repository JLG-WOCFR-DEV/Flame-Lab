import { useEffect, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { framingOffset } from './sceneState.ts';

export function useStudioFraming(bottomRef: RefObject<HTMLDivElement | null>, canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, ready: boolean) {
  useEffect(() => {
    const bottom = bottomRef.current;
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!bottom || !canvas || !core || !ready) return;
    const update = () => {
      const viewport = canvas.getBoundingClientRect();
      const dock = bottom.getBoundingClientRect();
      core.setFramingOffset(dock.height ? framingOffset(viewport.height, dock.top - viewport.top) : 0);
    };
    const observer = new ResizeObserver(update);
    observer.observe(bottom);
    observer.observe(canvas);
    update();
    return () => observer.disconnect();
  }, [bottomRef, canvasRef, coreRef, ready]);
}
