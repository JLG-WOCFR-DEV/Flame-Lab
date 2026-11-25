/**
 * C79: one explicitly requested image sheet. The engine owns the export clock
 * and the GPU; this only assembles the frames it hands over, then encodes.
 */
import type { FlameEngine } from '../engine/FlameEngine.ts';
import { createSheetAssembler, planSheet, type SheetPlan } from './flipbook.ts';
import { encodePng } from './png.ts';

export interface SheetRequest {
  count: number;
  seconds: number;
  loop: boolean;
  /** 'fit' (default): the whole simulation box; 'view': the current view. */
  framing?: 'fit' | 'view';
  signal?: AbortSignal;
  /** Images captured so far, out of `total`. */
  onProgress?: (done: number, total: number) => void;
  /** Simulated steps already run (the fire moves even if the sheet is cancelled). */
  onSteps?: (steps: number) => void;
}

export interface SheetCapture { blob: Blob; plan: SheetPlan }

/** Sixteen images stay sharp at 512 px; more images use 256 px, so the sheet never exceeds 2048 px. */
export function planStudioSheet(count: number, seconds: number, loop: boolean): SheetPlan {
  return planSheet(count, sheetImageSize(count), seconds, loop);
}

export function sheetImageSize(count: number): number { return count <= 16 ? 512 : 256; }

export async function captureSheet(engine: Pick<FlameEngine, 'exportFrames'>, request: SheetRequest): Promise<SheetCapture> {
  if (!engine.exportFrames) throw new Error('La planche n’est pas disponible avec ce moteur.');
  const plan = planStudioSheet(request.count, request.seconds, request.loop);
  const assembler = createSheetAssembler(plan);
  await engine.exportFrames({
    frames: plan.captures, stepsPerFrame: plan.stepsPerImage, size: plan.layout.size, signal: request.signal,
    framing: request.framing ?? 'fit', onSteps: request.onSteps,
    onFrame: (pixels, index) => {
      assembler.add(index, pixels);
      request.onProgress?.(index + 1, plan.captures);
    },
  });
  request.signal?.throwIfAborted();
  const { width, height } = plan.layout;
  const png = await encodePng(width, height, assembler.finish());
  // Cancelled (or the page left) while compressing: no sheet.
  request.signal?.throwIfAborted();
  return { blob: new Blob([png], { type: 'image/png' }), plan };
}
