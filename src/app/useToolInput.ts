import { useEffect, type RefObject } from 'react';
import { Vector3 } from 'three/webgpu';
import type { FlameEngine, ToolAim } from '../core/engine/FlameEngine.ts';
import type { ToolId } from '../core/tools.ts';
import { createWaterAimMarker } from './waterAimMarker.ts';

/** C170.2: a finger on the watering can shows where the water will land for this long before it pours. */
export const TOUCH_AIM_MS = 220;
/** A tap shorter than that still pours, for this long, where the finger was lifted. */
export const TAP_POUR_MS = 260;

/**
 * Pointer ownership + keyboard aiming. The core alone advances tool sessions. C66: first-person recipes use useFirstPersonInput.
 * C68: `enabled` false while the grimoire owns the pointer (useGrimoireInput).
 */
export function useToolInput(canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, tool: ToolId, ready: boolean, onFeedback?: (message: string) => void, enabled = true) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !ready || core.firstPerson || enabled === false) return;
    let pointer: number | null = null;
    let keyHeld = false;
    let shotPending = false;
    let stopShotWatch: (() => void) | undefined;
    let lastAim: ToolAim | null = null;
    let ndc = { x: 0, y: 0 };
    const forward = new Vector3();
    // C170.2: timers of the touch pour (shown, not pouring yet; short tap being poured).
    let arming: ReturnType<typeof setTimeout> | null = null;
    let tapPour: ReturnType<typeof setTimeout> | null = null;
    const pouring = () => keyHeld || (pointer !== null && arming === null);
    const disarm = () => { const armed = arming !== null; if (arming !== null) clearTimeout(arming); arming = null; return armed; };
    const endTap = () => {
      if (tapPour === null) return;
      clearTimeout(tapPour); tapPour = null;
      if (lastAim && !pouring()) core.setToolInput({ ...lastAim, active: false });
    };
    core.setToolInput(null);
    core.controls.enabled = true;
    if (tool === 'none') core.controls.listenToKeyEvents(canvas);
    // C170: the watering can aims at the drawn surface and shows where the pour lands.
    // ?visee=plan restores the former aim (vertical plane through the target, no footprint).
    const planeAim = new URLSearchParams(location.search).get('visee') === 'plan';
    const water = tool === 'eau' && !planeAim && core.pickWater && canvas.parentElement ? createWaterAimMarker(canvas.parentElement) : null;
    // Recipes without wood to wet (torch, candle, lance…) keep the former aim, read at each
    // aim because a recipe change does not always restart this effect.
    const onSurfaces = () => Boolean(water && core.pickWater && core.waterAimsAtSurfaces);
    const preview = () => {
      if (!water || !core.pickWater) return null;
      if (!onSurfaces()) { water.hide(); return null; }
      const rect = canvas.getBoundingClientRect();
      const result = core.pickWater(ndc.x, ndc.y);
      if (result) water.update(result, core.camera, rect);
      else water.none((ndc.x + 1) / 2 * rect.width, (1 - ndc.y) / 2 * rect.height);
      return result;
    };
    const aim = (active: boolean) => {
      let point = null;
      if (onSurfaces()) {
        const result = preview();
        // No surface to wet: an ongoing pour stops instead of folding onto the grid boundary.
        if (!result) {
          if (lastAim?.active) { lastAim = { ...lastAim, active: false }; core.setToolInput(lastAim); }
          return;
        }
        point = result.impact.point;
      } else point = core.pickWorld(ndc.x, ndc.y, tool === 'eau', tool === 'souffle');
      if (!point) return;
      core.camera.getWorldDirection(forward);
      lastAim = { tool, active, point, cameraForward: [forward.x, forward.y, forward.z] };
      core.setToolInput(lastAim);
    };
    const cancelShotWatch = () => {
      shotPending = false;
      stopShotWatch?.();
      stopShotWatch = undefined;
    };
    const retainShotUntilStep = () => {
      cancelShotWatch();
      shotPending = true;
      stopShotWatch = core.onMetrics((metrics) => {
        if (metrics.substeps === 0) return;
        cancelShotWatch();
        if (pointer === null && !keyHeld && lastAim) core.setToolInput({ ...lastAim, active: false });
      });
    };
    const releasePointer = () => {
      const captured = pointer;
      pointer = null;
      keyHeld = false;
      if (lastAim && !shotPending) core.setToolInput({ ...lastAim, active: false });
      if (captured !== null && canvas.hasPointerCapture(captured)) canvas.releasePointerCapture(captured);
    };
    const release = () => { cancelShotWatch(); disarm(); endTap(); releasePointer(); };
    const position = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      ndc = { x: (event.clientX - rect.left) / rect.width * 2 - 1, y: 1 - (event.clientY - rect.top) / rect.height * 2 };
    };
    const down = (event: PointerEvent) => {
      if (tool === 'none' || event.button !== 0) return;
      event.stopImmediatePropagation();
      if (pointer !== null || !event.isPrimary) {
        // A second finger before the water starts means « not here »: nothing is poured.
        if (event.pointerType === 'touch' && arming !== null) { release(); water?.hide(); }
        return;
      }
      event.preventDefault();
      endTap();
      canvas.focus({ preventScroll: true });
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      position(event);
      // The finger hides the spot and never hovers: show the footprint first, let it slide, then pour.
      if (event.pointerType === 'touch' && onSurfaces()) {
        preview();
        arming = setTimeout(() => { arming = null; aim(true); }, TOUCH_AIM_MS);
        return;
      }
      aim(true);
      // A short finger tap may start AND end between two frames. Keep its
      // press edge until one simulated step consumes it. Metrics are CPU
      // notifications, not a field readback; cancellation never queues a shot.
      if (event.pointerType === 'touch' && (tool === 'explosion' || tool === 'etincelle') && !core.isPaused) {
        retainShotUntilStep();
      }
    };
    const move = (event: PointerEvent) => {
      // C170.2: hovering with the watering can previews the footprint without pouring.
      if (pointer === null && water && event.pointerType !== 'touch') { position(event); preview(); return; }
      if (event.pointerId !== pointer) return;
      if (event.pointerType === 'touch') event.preventDefault();
      position(event);
      if (arming !== null) preview(); else aim(true);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      const tapped = disarm();
      releasePointer();
      if (event.pointerType !== 'touch') return;
      if (tapped) {
        aim(true);
        tapPour = setTimeout(() => { endTap(); if (!pouring()) water?.hide(); }, TAP_POUR_MS);
      } else water?.hide();
    };
    const leave = (event: PointerEvent) => { if (pointer === null && event.pointerType !== 'touch') water?.hide(); };
    // Zoom, pan or orbit moves the footprint with the scene; a held pour follows it.
    const cameraMoved = () => { if (water?.visible()) { if (pouring()) aim(true); else preview(); } };
    const cancel = (event: PointerEvent) => { if (event.pointerId === pointer) release(); };
    const contextMenu = (event: Event) => event.preventDefault();
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (tool === 'none') {
        if (event.key === '+' || event.key === '=' || event.key === '-' || event.key === '−') {
          event.preventDefault();
          const pose = core.getCameraPose();
          const factor = event.key === '+' || event.key === '=' ? 1 / 1.1 : 1.1;
          const offset = new Vector3(...pose.position).sub(new Vector3(...pose.target));
          const height = core.solverForTools.grid.worldSize[1];
          offset.setLength(Math.max(height * 0.02, Math.min(height * 45, offset.length() * factor)));
          const position = offset.add(new Vector3(...pose.target));
          core.setCameraPose({ ...pose, position: [position.x, position.y, position.z] });
        }
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        if (!keyHeld && pointer === null) {
          keyHeld = true; aim(true);
          if ((tool === 'explosion' || tool === 'etincelle') && !core.isPaused) retainShotUntilStep();
          if (typeof onFeedback === 'function') onFeedback(`${toolLabel()} : effet visuel activé.`);
        }
      } else if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        ndc = { x: Math.max(-1, Math.min(1, ndc.x + (event.key === 'ArrowLeft' ? -0.05 : event.key === 'ArrowRight' ? 0.05 : 0))),
          y: Math.max(-1, Math.min(1, ndc.y + (event.key === 'ArrowDown' ? -0.05 : event.key === 'ArrowUp' ? 0.05 : 0))) };
        aim(pouring());
        // The indicator is a DOM sibling; no GPU state or readback.
        const indicator = canvas.parentElement?.querySelector<HTMLElement>('.keyboard-aim');
        indicator?.style.setProperty('left', `${(ndc.x + 1) * 50}%`);
        indicator?.style.setProperty('top', `${(1 - ndc.y) * 50}%`);
        if (typeof onFeedback === 'function') onFeedback(`Visée : ${Math.round((ndc.x + 1) * 50)} % depuis la gauche, ${Math.round((1 - ndc.y) * 50)} % depuis le haut.`);
      }
    };
    const toolLabel = () => tool === 'lance' ? 'Lance-flammes' : tool === 'eau' ? 'Eau' : tool === 'etincelle' ? 'Étincelle' : tool === 'explosion' ? 'Explosion' : tool === 'gaz' ? 'Gaz' : 'Souffle';
    const keyup = (event: KeyboardEvent) => {
      if (event.code === 'Space' && keyHeld) {
        event.preventDefault(); releasePointer();
        if (typeof onFeedback === 'function') onFeedback(`${toolLabel()} : appui terminé.`);
      }
    };
    const visibility = () => { if (document.hidden) release(); };
    const indicator = canvas.parentElement?.querySelector<HTMLElement>('.keyboard-aim');
    indicator?.style.setProperty('left', '50%');
    indicator?.style.setProperty('top', '50%');
    canvas.addEventListener('pointerdown', down, true);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', leave);
    if (water) core.controls.addEventListener('change', cameraMoved);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    canvas.addEventListener('lostpointercapture', cancel);
    canvas.addEventListener('contextmenu', contextMenu);
    canvas.addEventListener('keydown', keydown);
    canvas.addEventListener('keyup', keyup);
    canvas.addEventListener('blur', release);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      release();
      canvas.removeEventListener('pointerdown', down, true);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', leave);
      if (water) core.controls.removeEventListener('change', cameraMoved);
      water?.dispose();
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
      canvas.removeEventListener('lostpointercapture', cancel);
      canvas.removeEventListener('contextmenu', contextMenu);
      canvas.removeEventListener('keydown', keydown);
      canvas.removeEventListener('keyup', keyup);
      canvas.removeEventListener('blur', release);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', visibility);
      core.setToolInput(null);
      core.controls.stopListenToKeyEvents();
    };
  }, [canvasRef, coreRef, tool, ready, onFeedback, enabled]);
}
