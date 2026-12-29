/**
 * C221 — free-flowing flame plumes: dual-scale billowing eddies and slow
 * lulls/surges. Pure CPU formulas, mirrored by `reactPass` and
 * `advectVelocityPass` in FlameSolver.ts. Visual effect only.
 *
 * Neutral defaults (`plumeEddy: 0`, `plumePulse: 0`) leave every existing
 * solver graph and frozen Rust/wasm export untouched.
 */
import type { FlowParams } from './FlameSolver.ts';
import { smoothstep } from './stabilizers.ts';

/** Flow keys added after the Rust/wasm freeze (TSL only). */
export const TSL_ONLY_FLOW_KEYS = ['plumeEddy', 'plumePulse', 'sourceVents', 'ventScale', 'windFeed', 'windMix', 'oxygen', 'pressure', 'oxygenLimit', 'gasFlow', 'gasSoot'] as const;
export type TslOnlyFlowKey = typeof TSL_ONLY_FLOW_KEYS[number];

/** Projection on the frozen Rust contract: a copy without the TSL-only flow keys. */
export function frozenFlowParams<T extends Partial<FlowParams>>(params: T): Omit<T, TslOnlyFlowKey> {
  const out: Record<string, unknown> = { ...params };
  for (const key of TSL_ONLY_FLOW_KEYS) delete out[key];
  return out as Omit<T, TslOnlyFlowKey>;
}

/** True when the C221 free-plume shader variants are used (TypeScript choice, no shader branch when off). */
export function plumeFreedomActive(flow: Partial<Pick<FlowParams, 'plumeEddy' | 'plumePulse' | 'sourceVents'>>): boolean {
  return (flow.plumeEddy ?? 0) > 0 || (flow.plumePulse ?? 0) > 0 || (flow.sourceVents ?? 0) > 0;
}

/** Broad lateral drafts that bend and split the plume instead of a straight column. */
export const PLUME_BROAD_SCALE = 0.62;
export const PLUME_BROAD_RISE = 0.52;
export const PLUME_BROAD_OFFSET = [0.17, 0.0, 0.43] as const;
export const PLUME_BROAD_WEIGHT = [1.38, 0.28, 1.38] as const;
export const PLUME_BROAD_GAIN = 0.58;

/** Smaller fast curling eddies that tear and detach fiery pockets. */
export const PLUME_FINE_SCALE = 2.35;
export const PLUME_FINE_RISE = 1.65;
export const PLUME_FINE_OFFSET = [0.41, 0.13, 0.73] as const;
export const PLUME_FINE_WEIGHT = [1.18, 0.88, 1.18] as const;
export const PLUME_FINE_GAIN = 0.78;

/** Height ramp so the flame stays anchored at the wood while opening up above it. */
export const PLUME_HEIGHT_FLOOR = 0.06;
export const PLUME_HEIGHT_FULL = 0.52;
export const PLUME_BASE_SHARE = 0.32;

/** Smoke also carries eddies so billowing pyroclastic plumes curl freely. */
export const PLUME_SOOT_MIN = 0.02;
export const PLUME_SOOT_FULL = 0.22;
export const PLUME_SOOT_SHARE = 0.78;

/** Multi-frequency breathing waves: [angularFreq, phase, weight], weights sum to 1. */
export const PLUME_BREATH_WAVES = [
  [2.33, 0.4, 0.50],
  [1.28, 1.9, 0.32],
  [0.76, 3.7, 0.18],
] as const;

/** Localised fuel pockets rising through the hearth to create detaching surges. */
export const PLUME_POCKET_SCALE = 1.45;
export const PLUME_POCKET_RISE = 0.52;
export const PLUME_POCKET_OFFSET = [0.29, 0.0, 0.61] as const;

export const PLUME_FUEL_BREATH = 0.36;
export const PLUME_FUEL_POCKET = 0.42;
export const PLUME_FUEL_BOUNDS = [0.30, 1.80] as const;
export const PLUME_BUOYANCY_BREATH = 0.24;
export const PLUME_EDDY_SURGE = 0.32;

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Deterministic breathing wave in [-1, 1] with zero long-run mean. */
export function plumeBreathWave(time: number): number {
  let sum = 0;
  for (const [omega, phase, weight] of PLUME_BREATH_WAVES) {
    sum += Math.sin(time * omega + phase) * weight;
  }
  return clamp(sum, -1, 1);
}

/** Fuel release multiplier for lulls/surges (`pocketNoise` in [-1, 1]). */
export function plumeFuelMod(time: number, pocketNoise: number, plumePulse: number): number {
  if (!(plumePulse > 0)) return 1;
  const wave = plumeBreathWave(time);
  return clamp(
    1 + plumePulse * (PLUME_FUEL_BREATH * wave + PLUME_FUEL_POCKET * pocketNoise),
    PLUME_FUEL_BOUNDS[0],
    PLUME_FUEL_BOUNDS[1],
  );
}

/** Buoyancy multiplier following the slow breathing wave. */
export function plumeBuoyancyMod(time: number, plumePulse: number): number {
  if (!(plumePulse > 0)) return 1;
  return Math.max(0.5, 1 + plumePulse * PLUME_BUOYANCY_BREATH * plumeBreathWave(time));
}

/** Weight of the dual-scale eddy forcing in hot flame and billowing smoke. */
export function plumeEddyMask(heat: number, soot: number, height: number): number {
  const hot = smoothstep(0.15, 0.9, heat);
  const smoke = smoothstep(PLUME_SOOT_MIN, PLUME_SOOT_FULL, soot) * PLUME_SOOT_SHARE;
  const ramp = PLUME_BASE_SHARE + (1 - PLUME_BASE_SHARE) * smoothstep(PLUME_HEIGHT_FLOOR, PLUME_HEIGHT_FULL, height);
  return Math.max(hot, smoke) * ramp;
}

/**
 * Dual-scale eddy acceleration (m/s²), mirror of `advectVelocityPass`.
 * `broadNoise` and `fineNoise` are signed noise vectors in [-1, 1]³.
 */
export function plumeEddyAcceleration(
  broadNoise: readonly [number, number, number],
  fineNoise: readonly [number, number, number],
  heat: number,
  soot: number,
  height: number,
  time: number,
  turbulence: number,
  plumeEddy: number,
  plumePulse: number,
): [number, number, number] {
  if (!(plumeEddy > 0)) return [0, 0, 0];
  const wave = plumePulse > 0 ? plumeBreathWave(time) : 0;
  const surge = 1 + (plumePulse > 0 ? plumePulse * PLUME_EDDY_SURGE * Math.max(0, wave) : 0);
  const gain = turbulence * plumeEddy * surge * plumeEddyMask(heat, soot, height);
  return [
    (broadNoise[0] * PLUME_BROAD_WEIGHT[0] * PLUME_BROAD_GAIN + fineNoise[0] * PLUME_FINE_WEIGHT[0] * PLUME_FINE_GAIN) * gain,
    (broadNoise[1] * PLUME_BROAD_WEIGHT[1] * PLUME_BROAD_GAIN + fineNoise[1] * PLUME_FINE_WEIGHT[1] * PLUME_FINE_GAIN) * gain,
    (broadNoise[2] * PLUME_BROAD_WEIGHT[2] * PLUME_BROAD_GAIN + fineNoise[2] * PLUME_FINE_WEIGHT[2] * PLUME_FINE_GAIN) * gain,
  ];
}
