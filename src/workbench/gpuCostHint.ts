/**
 * Heuristic GPU cost chip for the workbench (not a SLA or profiler).
 * Higher score ≈ heavier interactive load on Volume3D.
 */

import type { VolumeControls, VolumeQuality } from '../types';

export type GpuCostBand = 'light' | 'medium' | 'heavy';

export interface GpuCostHint {
  band: GpuCostBand;
  score: number;
  label: string;
  /** Strip-compact form without the GPU prefix. */
  compactLabel: string;
  detail: string;
}

/** Mirrors VOLUME_QUALITY_PROFILES grids without importing the quality module (Node tests). */
const QUALITY_GRID: Record<VolumeQuality, readonly [number, number, number]> = {
  low: [40, 40, 80],
  safe: [64, 64, 128],
  balanced: [80, 80, 160],
  reference: [100, 100, 200],
  high: [128, 128, 256],
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Relative cost from grid size, ray steps, render scale, pressure and sim fidelity.
 * Intentionally coarse — for UI guidance only.
 */
export function estimateGpuCostHint(
  quality: VolumeQuality,
  controls: Pick<
    VolumeControls,
    'raySteps' | 'renderScale' | 'pressureIterations' | 'simulationQuality' | 'temporalDenoise' | 'denoise' | 'bloom'
  >,
): GpuCostHint {
  const grid = QUALITY_GRID[quality] ?? QUALITY_GRID.safe;
  const voxels = grid[0] * grid[1] * grid[2];
  // Normalize against Safe 64×64×128 = 524288
  const gridFactor = voxels / 524_288;
  const rayFactor = controls.raySteps / 24;
  const scaleFactor = controls.renderScale / 0.58;
  const pressureFactor = controls.pressureIterations / 2;
  const simFactor = 0.55 + controls.simulationQuality * 0.45;
  const postFactor = 1
    + (controls.denoise ? 0.08 : 0)
    + (controls.temporalDenoise ? 0.05 : 0)
    + (controls.bloom ? 0.04 : 0);

  const score = clamp(
    gridFactor * rayFactor * scaleFactor * Math.sqrt(pressureFactor) * simFactor * postFactor,
    0.2,
    8,
  );

  let band: GpuCostBand = 'medium';
  if (score < 1.15) band = 'light';
  else if (score > 2.4) band = 'heavy';

  const compactLabel = band === 'light'
    ? 'léger'
    : band === 'heavy'
      ? 'lourd'
      : 'moyen';
  const label = `GPU ${compactLabel}`;

  const detail = [
    `${grid.join('×')}`,
    `ray ${controls.raySteps}`,
    `×${controls.renderScale.toFixed(2)}`,
    `P${controls.pressureIterations}`,
    `simu ${Math.round(controls.simulationQuality * 100)}%`,
  ].join(' · ');

  return { band, score, label, compactLabel, detail };
}
