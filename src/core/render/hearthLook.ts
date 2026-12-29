/**
 * C187: look of a hearth whose logs burn on their own wood (« Bûches qui se
 * consument »): the surface of the logs (logSurface.ts), the coals, the ash and
 * the stones (emberBed.ts), and the tile they share (barkTexture.ts). Owned by
 * one build of the scene; `?bois=c171` leaves it out (rollback, A/B).
 */
import type * as THREE from 'three/webgpu';
import type { FlamePreset } from '../presets.ts';
import type { FlameBrush } from '../sim/emitters.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import type { WoodWetness } from '../sim/woodWetness.ts';
import { createBarkTexture } from './barkTexture.ts';
import { EmberBed } from './emberBed.ts';
import type { WoodScans } from './forestPack.ts';
import { WoodSkin, createLogSurfaceMaterial } from './logSurface.ts';
import { wetAt } from './woodWetnessNode.ts';

export type WoodLook = 'c171' | 'c187';

/** Only the hearths that take more logs: Bois, Cabane and the one-log variants keep their drawing. */
export function hasHearthLook(preset: Pick<FlamePreset, 'reserveLogs'>, look: WoodLook): boolean {
  return look === 'c187' && (preset.reserveLogs?.length ?? 0) > 0;
}

/** Middle of the logs on the ground. */
export function hearthCenter(preset: Pick<FlamePreset, 'props'>): [number, number] {
  const logs = preset.props.filter((prop) => prop.solid.combustible).map((prop) => prop.solid);
  if (logs.length === 0) return [0, 0];
  const mean = (axis: 0 | 2) => logs.reduce((sum, log) => sum + (log.shape === 'capsule' ? (log.a[axis] + log.b[axis]) / 2 : log.a[axis]), 0) / logs.length;
  return [mean(0), mean(2)];
}

export class HearthLook {
  private readonly bark: THREE.Texture;
  readonly bed: EmberBed;
  /** C242: the scanned bark and sawn ends, once they are there. */
  private readonly skin?: WoodSkin;

  constructor(preset: FlamePreset, noise: THREE.Data3DTexture, scans?: () => Promise<WoodScans>) {
    this.bark = createBarkTexture();
    if (scans) this.skin = new WoodSkin(scans);
    this.bed = new EmberBed(this.bark, noise, hearthCenter(preset));
  }

  /** Material of one log; the caller disposes it with its mesh. */
  logMaterial(solver: FlameSolver, wetness: WoodWetness, map: THREE.DataTexture, log: number): THREE.MeshStandardNodeMaterial {
    return createLogSurfaceMaterial({
      noise: solver.noise, bark: this.bark, skin: this.skin, cellSize: solver.grid.cellSize, min: solver.bounds.min, wood: solver.woodField!, woodLoad: solver.woodLoadNode,
      time: solver.uniforms.time, frame: wetness.frames[log], wetness: (rest) => wetAt(map, wetness, log, rest), bed: this.bed.heatAt, seed: log,
    });
  }

  step(dt: number, level: number, tools: readonly FlameBrush[]): void { this.bed.step(dt, level, tools); }
  reset(): void { this.bed.reset(); }

  /** Idempotent. */
  dispose(): void {
    this.bed.dispose();
    this.skin?.dispose();
    this.bark.dispose();
  }
}
