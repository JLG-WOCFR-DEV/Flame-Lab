/**
 * C167: detail noise carried by the local flow (two-phase 3D flowmap), CPU side.
 *
 * The raymarch reads the solver velocity v at the sample and the first noise octave at
 *   q_k = (p − clamp(v)·τ_k)·detailScale + o_k,   k = 0, 1
 * with τ_k = fract(t/T + k/2)·T the age of phase k and o_k a fixed offset drawn
 * for each cycle of phase k. The two reads are blended with triangle weights
 * w_0 = 1 − |2·fract(t/T) − 1|, w_1 = 1 − w_0 (a phase restarts with weight 0,
 * so no jump is visible), divided by √(w_0² + w_1²) to keep the variance of one
 * read (two independent noises averaged lose contrast at mid-cycle), then
 * clamped to ±0.5 per component, the reach of one ordinary octave. With two octaves on, the
 * second (finest) octave is not carried: it is read once at the ordinary rising coordinate and
 * added with its usual weight, so the total keeps the ordinary reach 0.5·(1 + W) and the
 * empty-space skip halo stays valid. Three noise reads instead of four (C167, cost).
 *
 * No solver pass, no 3D texture: the velocity is already read by the march. The
 * ages are at most T and the offsets lie in [0, 1)³ (the noise period), so the
 * coordinate never grows with the session time (no f32 drift, unlike t·detailRise).
 * Velocity already holds buoyancy and wind, so neither detailRise nor the wind
 * drift applies in this mode. Visual only.
 */

export const DETAIL_FLOW_PERIOD = 0.6; // s, length of one phase cycle
export const DETAIL_FLOW_MAX_SPEED = 3; // m/s, bound on |v| (limits the stretch at the end of a cycle)

export type V3 = [number, number, number];

export interface DetailFlowPhases {
  /** Ages τ_0, τ_1 of the two phases (s), in [0, period). */
  ages: [number, number];
  /** Triangle weights, w_0 + w_1 = 1. */
  weights: [number, number];
  /** 1/√(w_0² + w_1²), in [1, √2]. */
  norm: number;
  /** Noise offsets of the current cycle of each phase, in [0, 1)³. */
  offsets: [V3, V3];
}

/** Integer hash (lowbias32) to [0, 1). */
function hash01(n: number): number {
  let x = n >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15; x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Offset of cycle `cycle` of phase `phase`: same value for the whole cycle, decorrelated between cycles. */
export function detailFlowOffset(cycle: number, phase: 0 | 1): V3 {
  const seed = Math.imul((cycle | 0) ^ (phase ? 0x5bd1e995 : 0), 3) >>> 0;
  return [hash01(seed + 1), hash01(seed + 0x9e3779b9), hash01(seed + 0x7f4a7c15)];
}

/** Phases at time t (s). Computed in f64; only bounded values reach the GPU. */
export function detailFlowPhases(time: number, period = DETAIL_FLOW_PERIOD): DetailFlowPhases {
  const s0 = time / period;
  if (!Number.isFinite(time) || !Number.isFinite(period) || !(period > 0) || !Number.isFinite(s0 + 0.5)) {
    throw new RangeError(`Temps ou période du flowmap invalide : ${time}, ${period}`);
  }
  const s1 = s0 + 0.5;
  const f0 = s0 - Math.floor(s0);
  const f1 = s1 - Math.floor(s1);
  const w0 = 1 - Math.abs(2 * f0 - 1);
  const w1 = 1 - w0;
  return {
    ages: [f0 * period, f1 * period],
    weights: [w0, w1],
    norm: 1 / Math.sqrt(w0 * w0 + w1 * w1),
    offsets: [detailFlowOffset(Math.floor(s0), 0), detailFlowOffset(Math.floor(s1), 1)],
  };
}

/** Velocity bounded to DETAIL_FLOW_MAX_SPEED in norm (mirror of the march). */
export function clampFlowVelocity(v: readonly [number, number, number], maxSpeed = DETAIL_FLOW_MAX_SPEED): V3 {
  const speed = Math.hypot(v[0], v[1], v[2]);
  const k = speed > maxSpeed ? maxSpeed / speed : 1;
  return [v[0] * k, v[1] * k, v[2] * k];
}

/** Noise coordinate of phase k at world position p (mirror of the march). */
export function detailFlowCoordinate(p: readonly [number, number, number], v: readonly [number, number, number], age: number, offset: V3, detailScale: number): V3 {
  const c = clampFlowVelocity(v);
  return [0, 1, 2].map((i) => (p[i] - c[i] * age) * detailScale + offset[i]) as V3;
}

/** Blend of the two first-octave phase reads, variance kept, clamped to ±reach per component (mirror of the march, reach 0.5). */
export function blendFlowDetail(d0: readonly number[], d1: readonly number[], phases: DetailFlowPhases, reach: number): V3 {
  const [w0, w1] = phases.weights;
  return [0, 1, 2].map((i) => Math.min(reach, Math.max(-reach, (d0[i] * w0 + d1[i] * w1) * phases.norm))) as V3;
}

/** Flowmap detail with the ordinary second octave added (mirror of the march): |each component| ≤ 0.5·(1 + weight). */
export function flowDetailWithFineOctave(blended: readonly number[], fine: readonly number[] | null, weight: number): V3 {
  return [0, 1, 2].map((i) => blended[i] + (fine ? fine[i] * weight : 0)) as V3;
}
