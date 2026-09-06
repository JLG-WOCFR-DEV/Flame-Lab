/**
 * Shared Volume3D engine constants.
 * Kept module-scoped so extracted ops (`engine/*`) and the orchestrator share one source.
 */

export const SIMULATION_STEP = 1 / 120;
// Nominal catch-up on a healthy frame: 4 × 1/120 ≈ 33 ms of sim. Extra time is
// counted as droppedSimulationSeconds instead of spiking CPU/GPU dispatches.
export const MAX_SIMULATION_STEPS = 4;
// Incoming rAF already past the Safe 20 ms p95 budget / vsync miss (~1/48 s).
export const CATCH_UP_HITCH_SECONDS = 1 / 48;
export const CATCH_UP_HITCH_SUBSTEPS = 2;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Scheduler safety independent of qualityPolicy. A missed vsync must not run
 * the full 4-substep catch-up (V3 idle-after spiral: 2→4 dispatches doubled
 * GPU work). Hybrid may still lower the cap further.
 */
export function catchUpSubstepLimit(
  rawDeltaSeconds: number,
  authoredMaxSubsteps: number = MAX_SIMULATION_STEPS,
): number {
  const authored = Math.max(
    1,
    Math.min(MAX_SIMULATION_STEPS, Math.round(finiteOr(authoredMaxSubsteps, MAX_SIMULATION_STEPS))),
  );
  if (finiteOr(rawDeltaSeconds, 0) > CATCH_UP_HITCH_SECONDS) {
    return Math.min(authored, CATCH_UP_HITCH_SUBSTEPS);
  }
  return authored;
}

export function catchUpAccumulatorSeconds(maxSubsteps: number): number {
  return SIMULATION_STEP * Math.max(1, Math.round(finiteOr(maxSubsteps, MAX_SIMULATION_STEPS)));
}
export const VOLUMETRIC_LAYER = 10;
// Timestamp resolve copies GPU query pools — keep diagnostic, not per-frame.
// 250 ms is still dense enough for HUD p50/p95 without stacking mapAsync work.
export const GPU_TIMESTAMP_RESOLVE_INTERVAL_MS = 250;
export const EMISSION_FIXED_POINT = 250_000;
export const SURFACE_SAMPLE_SEED = 0x5f3759df;
export const IMPORTED_EMITTER_TARGET_SIZE = 2.8;
export const MAX_EMISSION_SURFACE_AREA = 256;
export const MAX_EMISSION_MOVEMENT_FACTOR = 16;
/** Per-cell membership budget for fixed inverted ownership gather CSR. */
export const OWNERSHIP_CSR_MEMBERSHIP_MULTIPLIER = 24;
export const OWNERSHIP_CSR_MEMBERSHIP_HARD_CAP = 4_000_000;
