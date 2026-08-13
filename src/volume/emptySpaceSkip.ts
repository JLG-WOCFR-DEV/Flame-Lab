/**
 * Adaptive empty-space skip thresholds for volume raymarch.
 *
 * Most ray steps sample air. Raising the density/emissive gates under
 * GPU-render pressure skips in-scatter and fire-ramp work earlier. This is
 * not hierarchical empty-space skipping (octree/majorant); it is a cheap
 * hybrid-budget lever that keeps the material graph intact.
 */

import type { HybridBudgetMode } from './hybridBudget';

export const EMPTY_SPACE_SKIP_METHOD = 'hybrid-empty-space-density-threshold-v1' as const;

export interface EmptySpaceSkipThresholds {
  method: typeof EMPTY_SPACE_SKIP_METHOD;
  /** Density below this skips velocity warp / snoise (when not cheap). */
  densityDetail: number;
  /** Density below this skips in-scatter shadow taps + phase. */
  densityScatter: number;
  /** density+temperature below this skips fire ramp / hue. */
  densityEmissive: number;
  hybridMode: HybridBudgetMode | 'fixed';
  cheapVolumeSampling: boolean;
}

const BASE = {
  densityDetail: 0.0005,
  densityScatter: 0.0006,
  densityEmissive: 0.001,
} as const;

function modeScale(mode: HybridBudgetMode | 'fixed'): number {
  switch (mode) {
    case 'overload':
      return 3.2;
    case 'gpu-render':
      return 2.4;
    case 'cpu-sim':
      return 1.15;
    case 'gpu-compute':
      return 1.25;
    case 'balanced':
    case 'fixed':
    default:
      return 1;
  }
}

/**
 * Compute empty-space thresholds for the current hybrid mode and sampling policy.
 * Cheap interactive sampling already skips warp/snoise; thresholds still tighten
 * scatter/emissive early-outs under render pressure.
 */
export function emptySpaceThresholdsForHybrid(
  hybridMode: HybridBudgetMode | 'fixed' | null | undefined,
  cheapVolumeSampling = false,
): EmptySpaceSkipThresholds {
  const mode = hybridMode ?? 'balanced';
  const scale = modeScale(mode) * (cheapVolumeSampling ? 1.35 : 1);
  return {
    method: EMPTY_SPACE_SKIP_METHOD,
    densityDetail: BASE.densityDetail * Math.min(scale, 2.5),
    densityScatter: BASE.densityScatter * scale,
    densityEmissive: BASE.densityEmissive * scale,
    hybridMode: mode,
    cheapVolumeSampling: Boolean(cheapVolumeSampling),
  };
}
