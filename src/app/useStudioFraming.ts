import { useEffect, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import { framingOffset } from './sceneState.ts';

/**
 * C169: the framing follows only the stable bar (playback row, speed strip, tool row), marked
 * data-framing-anchor. Notices, hints and messages stack above it without moving the scene.
 * Without a visible anchor, the whole bottom block counts, as before.
 */
export function framingTop(bottom: HTMLElement): number {
  let top = Infinity;
  for (const anchor of bottom.querySelectorAll<HTMLElement>('[data-framing-anchor]')) {
    // A fixed anchor (the tool rail on wide screens) sits outside the bottom block.
    if (getComputedStyle(anchor).position === 'fixed') continue;
    const rect = anchor.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) top = Math.min(top, rect.top);
  }
  if (Number.isFinite(top)) return top;
  const rect = bottom.getBoundingClientRect();
  return rect.height ? rect.top : Infinity;
}

export function useStudioFraming(bottomRef: RefObject<HTMLDivElement | null>, canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, ready: boolean) {
  useEffect(() => {
    const bottom = bottomRef.current;
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!bottom || !canvas || !core || !ready) return;
    const update = () => {
      const viewport = canvas.getBoundingClientRect();
      core.setFramingOffset(framingOffset(viewport.height, framingTop(bottom) - viewport.top));
    };
    const observer = new ResizeObserver(update);
    observer.observe(bottom);
    observer.observe(canvas);
    update();
    return () => observer.disconnect();
  }, [bottomRef, canvasRef, coreRef, ready]);
}
