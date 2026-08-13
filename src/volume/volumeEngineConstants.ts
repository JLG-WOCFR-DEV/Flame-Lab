/**
 * Shared Volume3D engine constants.
 * Kept module-scoped so extracted ops (`engine/*`) and the orchestrator share one source.
 */

export const SIMULATION_STEP = 1 / 120;
// Cap catch-up under hitch: 4 × 1/120 ≈ 33 ms of sim per frame. Extra time is
// counted as droppedSimulationSeconds instead of spiking CPU/GPU dispatches.
export const MAX_SIMULATION_STEPS = 4;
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
