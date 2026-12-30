import { useEffect, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';

const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
/** Half pictures per second of the aim moved with the arrows. */
const KEY_PACE = 1.1;
/** A finger hides what it points at: the stream lands above it by this share of the picture (half heights). */
export const FINGER = 0.16;

/**
 * C251: one points, one holds. The pointer aims, pressed or not; the button, the finger or Space opens
 * the valve; the arrows move the aim. The core turns the weapon and the eye on its own clock; this hook
 * only says where the pointer is. `enabled`: the scene is ready and the weapon is the tool in hand. While the picture is frozen the pointer turns around it instead.
 */
export function useHandheldInput(canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, enabled: boolean, onTaken?: () => void) {
  useEffect(() => {
    const canvas = canvasRef.current, core = coreRef.current;
    if (!canvas || !core || !enabled || !core.handheld || typeof core.setHandInput !== 'function') return;
    let at: [number, number] | null = null;
    let pointer: number | null = null, key = false, frame = 0, clock = 0;
    const arrows = new Set<string>();
    const reticle = canvas.parentElement?.querySelector<HTMLElement>('.keyboard-aim');
    const send = () => core.setHandInput!({ at, trigger: pointer !== null || key });
    const aim = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (!(rect.width > 0 && rect.height > 0)) return;
      at = [(event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2 + (event.pointerType === 'touch' ? FINGER : 0)];
    };
    const release = () => {
      const captured = pointer;
      pointer = null; key = false; arrows.clear();
      send();
      if (captured !== null && canvas.hasPointerCapture(captured)) canvas.releasePointerCapture(captured);
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || pointer !== null || core.isPaused) return;
      event.preventDefault();
      // The frame and the reticle belong to the keyboard.
      canvas.focus({ preventScroll: true, focusVisible: false });
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      aim(event); send(); onTaken?.();
    };
    const move = (event: PointerEvent) => {
      if (pointer !== null ? event.pointerId !== pointer : event.pointerType === 'touch') return;
      aim(event); send();
    };
    const up = (event: PointerEvent) => { if (event.pointerId === pointer) release(); };
    const slide = (now: number) => {
      const dt = Math.min(0.05, (now - clock) / 1000), from = at ?? [0, 0];
      clock = now;
      let [x, y] = from;
      for (const code of arrows) { x += ARROWS[code][0] * KEY_PACE * dt; y += ARROWS[code][1] * KEY_PACE * dt; }
      at = [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))];
      if (reticle) { reticle.style.left = `${50 + at[0] * 50}%`; reticle.style.top = `${50 - at[1] * 50}%`; }
      send();
      frame = arrows.size ? requestAnimationFrame(slide) : 0;
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || core.isPaused) return;
      if (event.code === 'Space') { event.preventDefault(); if (!key) { key = true; send(); onTaken?.(); } }
      else if (ARROWS[event.code]) {
        event.preventDefault();
        arrows.add(event.code);
        if (!frame) { clock = performance.now(); frame = requestAnimationFrame(slide); }
      }
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.code === 'Space' && key) { event.preventDefault(); key = false; send(); }
      else arrows.delete(event.code);
    };
    const hidden = () => { if (document.hidden) release(); };
    const menu = (event: Event) => event.preventDefault();
    // The studio keeps the left button for the tools; around a frozen picture it is free to turn.
    const { mouseButtons } = core.controls, left = mouseButtons.LEFT;
    mouseButtons.LEFT = mouseButtons.RIGHT;
    core.setToolInput(null);
    send();
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    canvas.addEventListener('contextmenu', menu);
    canvas.addEventListener('keydown', keydown);
    canvas.addEventListener('keyup', keyup);
    canvas.addEventListener('blur', release);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      release();
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('lostpointercapture', up);
      canvas.removeEventListener('contextmenu', menu);
      canvas.removeEventListener('keydown', keydown);
      canvas.removeEventListener('keyup', keyup);
      canvas.removeEventListener('blur', release);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', hidden);
      if (reticle) reticle.style.left = reticle.style.top = '';
      mouseButtons.LEFT = left;
      core.setHandInput?.(null);
    };
  }, [canvasRef, coreRef, enabled, onTaken]);
}
