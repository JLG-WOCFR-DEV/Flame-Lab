import { useEffect, useRef, type RefObject } from 'react';
import type { CameraPose, FlameEngine } from '../core/engine/FlameEngine.ts';
import { getPreset, type PresetId } from '../core/presets.ts';
import { entryCamera } from './entryFraming.ts';
import { cameraPosesEqual } from './sceneCamera.ts';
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

/**
 * Lowest edge of the header controls standing over the middle of the canvas,
 * where the hearth is drawn; on a wide screen they sit at the sides and the
 * middle stays free up to the top. A panel opened from the header floats over
 * the scene: its controls do not count, or changing a setting that rebuilds the
 * scene would push the camera away.
 */
function headerBottom(viewport: DOMRect): number {
  const left = viewport.left + viewport.width * 0.35, right = viewport.left + viewport.width * 0.65;
  let bottom = viewport.top;
  const panels = [...document.querySelectorAll('.studio-header [aria-expanded="true"][aria-controls]')]
    .flatMap((trigger) => document.getElementById(trigger.getAttribute('aria-controls')!) ?? []);
  for (const control of document.querySelectorAll<HTMLElement>('.studio-header button, .studio-header a, .studio-header .surface')) {
    const details = control.closest('details');
    if (panels.some((panel) => panel.contains(control)) || (details && !control.closest('summary'))) continue;
    const rect = control.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.right > left && rect.left < right) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom;
}

/**
 * `entryPreset` names a recipe whose document still holds its default camera
 * (no save, no link, no decor): the camera shown is then the entry framing
 * (entryFraming.ts), recomputed on resize while the user has not moved it.
 * The document keeps the recipe camera; the first orbit saves what is seen.
 */
export function useStudioFraming(bottomRef: RefObject<HTMLDivElement | null>, canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, ready: boolean, entryPreset: PresetId | null = null) {
  // Kept across rebuilds: the logs and the plain Bois share a camera but not a framing, and a scene
  // rebuilt by a setting keeps following the window (C210).
  const appliedRef = useRef<CameraPose | null>(null);
  useEffect(() => {
    const bottom = bottomRef.current;
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!bottom || !canvas || !core || !ready) return;
    const update = () => {
      const viewport = canvas.getBoundingClientRect();
      const barTop = framingTop(bottom) - viewport.top;
      const offset = framingOffset(viewport.height, barTop);
      core.setFramingOffset(offset);
      if (!entryPreset) return;
      const current = core.getCameraPose();
      // Only the untouched recipe camera or our own last framing is replaced.
      const applied = appliedRef.current;
      if (!cameraPosesEqual(current, getPreset(entryPreset).camera) && !(applied && cameraPosesEqual(current, applied))) return;
      const top = headerBottom(viewport) - viewport.top;
      const bottomEdge = Number.isFinite(barTop) ? Math.min(viewport.height, barTop) : viewport.height;
      const pose = entryCamera(entryPreset, current, { width: viewport.width, height: viewport.height, top, bottom: bottomEdge, offset }, Boolean(core.foyerMode));
      if (!pose) return;
      core.setCameraPose(pose);
      appliedRef.current = core.getCameraPose();
    };
    const observer = new ResizeObserver(update);
    observer.observe(bottom);
    observer.observe(canvas);
    update();
    return () => observer.disconnect();
  }, [bottomRef, canvasRef, coreRef, ready, entryPreset]);
}
