import { useEffect, type RefObject } from 'react';
import type { FlameEngine } from '../core/engine/FlameEngine.ts';

/** Floor modes of the workshop: pour gasoline (drag) or put canisters (click). */
export type FloorMode = 'pour' | 'bidon';

/**
 * Floor input of the workshop: in `pour` mode a left drag pours a trail on
 * the floor, in `bidon` mode a left click puts a canister there (the core
 * picks the floor point). The tool input is off meanwhile (useFlameStudio);
 * right drag still orbits. The simulated footprint is outlined.
 */
export function usePourInput(canvasRef: RefObject<HTMLCanvasElement | null>, coreRef: RefObject<FlameEngine | null>, mode: FloorMode | null, ready: boolean) {
  const active = mode !== null;
  useEffect(() => {
    const canvas = canvasRef.current;
    const core = coreRef.current;
    if (!canvas || !core?.pourFuel || !ready || !active) return;
    let pointer: number | null = null;
    const ndc = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return [(event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2] as const;
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || pointer !== null) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (mode === 'bidon') { core.placeBidon?.(...ndc(event)); return; }
      pointer = event.pointerId;
      canvas.setPointerCapture(pointer);
      core.pourFuel?.(...ndc(event), true);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      if (event.pointerType === 'touch') event.preventDefault();
      core.pourFuel?.(...ndc(event), false);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
      pointer = null;
      core.endPour?.();
    };
    canvas.addEventListener('pointerdown', down, true);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('lostpointercapture', up);
    canvas.classList.add('is-pouring');
    core.showPourZone?.(true);
    return () => {
      canvas.removeEventListener('pointerdown', down, true);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('lostpointercapture', up);
      canvas.classList.remove('is-pouring');
      core.showPourZone?.(false);
      core.endPour?.();
    };
  }, [canvasRef, coreRef, active, mode, ready]);
}
