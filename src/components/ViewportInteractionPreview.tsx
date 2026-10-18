import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import type { VolumeFireViewportHandle } from './VolumeFireViewport';
import type { VolumeInteractionTool } from '../interactions/interactionStroke';
import { interactionTargetCaption } from '../interactions/interactionPreview';

/** Event-driven CPU projection; no simulation state or perpetual frame loop. */
export function useViewportInteractionPreview(
  surfaceRef: MutableRefObject<HTMLDivElement | null>,
  volumeRef: MutableRefObject<VolumeFireViewportHandle | null>,
  tool: VolumeInteractionTool, radius: number, disabled: boolean,
) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const outlineRef = useRef<SVGPathElement | null>(null);
  const haloRef = useRef<SVGPathElement | null>(null);
  const captionRef = useRef<HTMLSpanElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingRef = useRef<{ clientX: number; clientY: number } | null>(null);

  const hidePreview = useCallback(() => {
    if (rootRef.current) rootRef.current.hidden = true;
    if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    pendingRef.current = null;
  }, []);

  const renderPreview = useCallback((clientX: number, clientY: number) => {
    const surface = surfaceRef.current, preview = rootRef.current, viewport = volumeRef.current;
    if (!surface || !preview || !viewport?.isReady()) { hidePreview(); return null; }
    const bounds = surface.getBoundingClientRect();
    const hit = tool==='breath'?viewport.pickBreathTarget(clientX,clientY):viewport.pickInteractionTarget(clientX, clientY);
    preview.hidden = false;
    preview.dataset.valid = hit ? 'true' : 'false';
    const projection = hit ? viewport.projectInteractionPreview(hit, radius) : null;
    const path = projection ? `${projection.outline.map(([x, y], index) => `${index ? 'L' : 'M'}${(x - bounds.left).toFixed(1)},${(y - bounds.top).toFixed(1)}`).join(' ')} Z` : '';
    outlineRef.current?.setAttribute('d', path);
    haloRef.current?.setAttribute('d', path);
    const caption = captionRef.current;
    if (caption) {
      caption.textContent = hit ? interactionTargetCaption(hit, tool) : 'Hors du domaine';
      caption.style.left = `${Math.max(8, Math.min(bounds.width - 248, clientX - bounds.left + 16))}px`;
      caption.style.top = `${Math.max(8, Math.min(bounds.height - 48, clientY - bounds.top + 16))}px`;
    }
    return hit;
  }, [hidePreview, radius, surfaceRef, tool, volumeRef]);

  const schedulePreview = useCallback((clientX: number, clientY: number) => {
    pendingRef.current = { clientX, clientY };
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      const pending = pendingRef.current; pendingRef.current = null;
      if (pending) renderPreview(pending.clientX, pending.clientY);
    });
  }, [renderPreview]);

  useEffect(() => {
    hidePreview();
    window.addEventListener('resize', hidePreview);
    return () => { window.removeEventListener('resize', hidePreview); hidePreview(); };
  }, [disabled, hidePreview, radius, tool]);

  return {
    hidePreview, renderPreview, schedulePreview,
    preview: <div ref={rootRef} className="viewport-interaction-preview" hidden>
      <svg className="viewport-interaction-preview__footprint" aria-hidden="true">
        <path ref={haloRef} className="viewport-interaction-preview__halo" />
        <path ref={outlineRef} className="viewport-interaction-preview__outline" />
      </svg>
      <span ref={captionRef} className="viewport-interaction-preview__caption" />
    </div>,
  };
}
