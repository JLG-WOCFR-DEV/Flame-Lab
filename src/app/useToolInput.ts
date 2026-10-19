import { useEffect, type RefObject } from 'react';
import { Vector3 } from 'three/webgpu';
import type { FlameCore, ToolAim } from '../core/FlameCore.ts';
import type { ToolId } from '../core/tools.ts';

/** Pointer ownership + keyboard aiming. The core alone advances tool sessions. */
export function useToolInput(canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameCore | null>, tool: ToolId, ready: boolean) {
  useEffect(() => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core || !ready) return;
    let pointer: number | null = null;
    let keyHeld = false;
    let shotPending = false;
    let stopShotWatch: (() => void) | undefined;
    let lastAim: ToolAim | null = null;
    let ndc = { x: 0, y: 0 };
    const forward = new Vector3();
    core.setToolInput(null);
    core.controls.enabled = tool === 'none';
    if (tool === 'none') core.controls.listenToKeyEvents(canvas);
    const aim = (active: boolean) => {
      const point = core.pickWorld(ndc.x, ndc.y);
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
    const releasePointer = () => {
      const captured = pointer;
      pointer = null;
      keyHeld = false;
      if (lastAim && !shotPending) core.setToolInput({ ...lastAim, active: false });
      if (captured !== null && canvas.hasPointerCapture(captured)) canvas.releasePointerCapture(captured);
    };
    const release = () => { cancelShotWatch(); releasePointer(); };
    const position = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      ndc = { x: (event.clientX - rect.left) / rect.width * 2 - 1, y: 1 - (event.clientY - rect.top) / rect.height * 2 };
    };
    const down = (event: PointerEvent) => {
      if (tool === 'none' || event.button !== 0 || pointer !== null || !event.isPrimary) return;
      event.preventDefault();
      canvas.focus({ preventScroll: true });
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      position(event);
      aim(true);
      // A short finger tap may start AND end between two frames. Keep its
      // press edge until one simulated step consumes it. Metrics are CPU
      // notifications, not a field readback; cancellation never queues a shot.
      if (event.pointerType === 'touch' && (tool === 'explosion' || tool === 'etincelle') && !core.isPaused) {
        cancelShotWatch();
        shotPending = true;
        stopShotWatch = core.onMetrics((metrics) => {
          if (metrics.substeps === 0) return;
          cancelShotWatch();
          if (pointer === null && lastAim) core.setToolInput({ ...lastAim, active: false });
        });
      }
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      if (event.pointerType === 'touch') event.preventDefault();
      position(event);
      aim(true);
    };
    const up = (event: PointerEvent) => { if (event.pointerId === pointer) releasePointer(); };
    const cancel = (event: PointerEvent) => { if (event.pointerId === pointer) release(); };
    const contextMenu = (event: Event) => event.preventDefault();
    const keydown = (event: KeyboardEvent) => {
      if (tool === 'none' || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'Space') {
        event.preventDefault();
        if (!keyHeld && pointer === null) { keyHeld = true; aim(true); }
      } else if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        ndc = { x: Math.max(-1, Math.min(1, ndc.x + (event.key === 'ArrowLeft' ? -0.05 : event.key === 'ArrowRight' ? 0.05 : 0))),
          y: Math.max(-1, Math.min(1, ndc.y + (event.key === 'ArrowDown' ? -0.05 : event.key === 'ArrowUp' ? 0.05 : 0))) };
        aim(keyHeld || pointer !== null);
      }
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === 'Space' && keyHeld) { event.preventDefault(); release(); } };
    const visibility = () => { if (document.hidden) release(); };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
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
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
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
  }, [canvasRef, coreRef, tool, ready]);
}
