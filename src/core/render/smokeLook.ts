/**
 * C178 — sculpted smoke (trial, off by default). CPU mirror of the smoke variant of the
 * raymarch, of its small light volume and of the highlight shoulder. Look-only (VFX).
 *
 * Off, nothing here runs: no texture, no dispatch, the march materials of before. On:
 *   rim       a cold light behind the smoke; its transmittance is marched once per light
 *             voxel (R of the smoke volume), the march adds
 *               rimColour · T · HG(cosθ, RIM_ANISOTROPY) · σ_s · cool(heat)
 *   openness  share of the ambient light that reaches a voxel (G of the smoke volume), the
 *             mean transmittance of five short paths toward the sky. The ambient of before
 *             reached the heart of a plume unoccluded: a flat grey block
 *   tears     thin smoke is carved by one more read of the detail noise, broad and stretched
 *             upward, with a share of the fine displacement already read. Density is only
 *             ever removed, so the empty-space skip stays conservative
 *   tone      sooty scattering near the fire, clean scattering in the cool plume. Scattering
 *             only: the emission keeps the recipe's albedo (Kirchhoff)
 *   shoulder  highlights of the marched fire roll off at constant hue, before the temporal filter and the halo
 *
 * Ideas read in OpenEmber (github.com/opencodepers/openember, MIT, 17 December 2026): the
 * cold rim, the edge erosion, the soot tone and the hue-preserving shoulder. No code taken.
 */
import { smoothstep } from '../sim/combustion.ts';

export interface SmokeLookParams {
  /** Gain of the rim light, relative to the key light's luminance. */
  rim: number;
  /** Weight of the ambient occlusion (0: the ambient of before). */
  openness: number;
  /** Strength of the carving of thin smoke (0: none). */
  tears: number;
  /** Spread of the scattering albedo between sooty and clean smoke (0: the recipe's). */
  tone: number;
  /** Strength of the highlight shoulder (0: none). */
  shoulder: number;
}

export const SMOKE_LOOK: Readonly<SmokeLookParams> = Object.freeze({ rim: 2.4, openness: 0.85, tears: 0.9, tone: 0.8, shoulder: 0.35 });
export const SMOKE_LOOK_OFF: Readonly<SmokeLookParams> = Object.freeze({ rim: 0, openness: 0, tears: 0, tone: 0, shoulder: 0 });

/** Linear tint of the rim light, luminance near 1: a cold sky behind the plume. */
export const RIM_TINT: readonly [number, number, number] = [0.8, 1.0, 1.4];
export const RIM_ANISOTROPY = 0.55;
export const RIM_STEPS = 8;
/** The light stands behind the plume as the camera sees it: turned to one side, then raised (radians). */
export const RIM_SIDE = 0.75;
export const RIM_ELEVATION = 0.5;

/** Optical depth of a solid cell (1/m): the same wall as the key light's march. */
export const SMOKE_SOLID_EXTINCTION = 60;

/** Paths of the ambient occlusion: straight up, and four slanted ones. Weights sum to 1. */
export const OPENNESS_PATHS: readonly { readonly direction: readonly [number, number, number]; readonly weight: number }[] = (() => {
  const c = Math.cos(0.5), s = Math.sin(0.5);
  return [
    { direction: [0, 1, 0] as const, weight: 0.28 },
    { direction: [c, s, 0] as const, weight: 0.18 }, { direction: [-c, s, 0] as const, weight: 0.18 },
    { direction: [0, s, c] as const, weight: 0.18 }, { direction: [0, s, -c] as const, weight: 0.18 },
  ];
})();
/** Samples of one path, as fractions of its reach, and the share of the path each stands for. */
export const OPENNESS_SAMPLES: readonly { readonly at: number; readonly span: number }[] = [
  { at: 0.1, span: 0.2 }, { at: 0.35, span: 0.3 }, { at: 0.75, span: 0.5 },
];
/** Reach of the paths, in shares of the box height. */
export const OPENNESS_REACH = 0.16;

/** Depth of smoke (fine cells) over which a sample counts as thin. */
export const TEAR_CELLS = 4;
/** Band of the tear noise (centred on 0) that carves. */
export const TEAR_NOISE: readonly [number, number] = [-0.08, 0.14];
/** Frequency of the broad read, in shares of `detailScale`: wisps taller than they are wide. */
export const TEAR_FREQUENCY: readonly [number, number, number] = [0.42, 0.2, 0.42];
/** Share of the fine displacement mixed into the broad read. */
export const TEAR_FINE = 0.3;

/** Phase of the broad read: the rise and the wind drift of the detail noise, wrapped on its period (f64 on the CPU). */
export function tearPhase(time: number, detailScale: number, detailRise: number, wind: readonly [number, number, number]): [number, number, number] {
  const wrap = (x: number) => x - Math.floor(x);
  return [
    wrap(-wind[0] * time * detailScale * TEAR_FREQUENCY[0]),
    wrap((-wind[1] - detailRise) * time * detailScale * TEAR_FREQUENCY[1]),
    wrap(-wind[2] * time * detailScale * TEAR_FREQUENCY[2]),
  ];
}

/** Linear radiance at which the shoulder starts. */
export const SHOULDER_KNEE = 1.1;

/**
 * World direction toward the rim light, from the camera's right axis (horizontal while the
 * orbit is upright): the light turns with the view, so the edge is lit from every side.
 */
export function rimDirection(right: readonly [number, number, number]): [number, number, number] {
  const length = Math.hypot(right[0], right[2]);
  const rx = length > 1e-6 ? right[0] / length : 1, rz = length > 1e-6 ? right[2] / length : 0;
  // Horizontal forward axis: up × right.
  const fx = rz, fz = -rx;
  const c = Math.cos(RIM_SIDE), s = Math.sin(RIM_SIDE), e = Math.cos(RIM_ELEVATION);
  return [(fx * c + rx * s) * e, Math.sin(RIM_ELEVATION), (fz * c + rz * s) * e];
}

/** Linear RGB of the rim light: the key light's luminance, so a night recipe stays a night recipe. */
export function rimColour(lightColor: readonly [number, number, number], rim: number): [number, number, number] {
  const luma = 0.2126 * lightColor[0] + 0.7152 * lightColor[1] + 0.0722 * lightColor[2];
  return [RIM_TINT[0] * luma * rim, RIM_TINT[1] * luma * rim, RIM_TINT[2] * luma * rim];
}

/** Share of a sample that is cool smoke: the flame body is neither carved nor rim-lit. */
export function smokeCoolness(heat: number, heatFloor: number): number {
  return 1 - smoothstep(0.5 * heatFloor, heatFloor + 0.35, heat);
}

/** Multiplier of the soot of one sample, in [0, 1]. `noise`: broad read + TEAR_FINE · fine displacement, centred on 0. */
export function tearFactor(noise: number, sigmaT: number, cellSize: number, coolness: number, tears: number): number {
  if (!(tears > 0)) return 1;
  const thin = Math.exp(-Math.max(sigmaT, 0) * cellSize * TEAR_CELLS);
  return 1 - Math.min(1, tears) * thin * coolness * smoothstep(TEAR_NOISE[0], TEAR_NOISE[1], noise);
}

/** Albedo of the scattering terms: sooty at the fire, clean once cool. */
export function scatterAlbedo(heat: number, heatFloor: number, albedo: number, tone: number): number {
  const clean = albedo + (1 - albedo) * 0.6 * tone;
  const sooty = albedo * (1 - 0.55 * tone);
  return clean + (sooty - clean) * smoothstep(0.05 * heatFloor, heatFloor, heat);
}

/** Mean transmittance toward the sky from the optical depth per metre read along each path. */
export function skyOpenness(depthPerMetre: (path: number, sample: number) => number, reach: number): number {
  let open = 0;
  OPENNESS_PATHS.forEach((path, p) => {
    let depth = 0;
    OPENNESS_SAMPLES.forEach((sample, k) => { depth += depthPerMetre(p, k) * sample.span * reach; });
    open += path.weight * Math.exp(-depth);
  });
  return open;
}

/** Highlight shoulder: the peak channel rolls off above the knee, the others follow in proportion. */
export function shoulderColour(rgb: readonly [number, number, number], strength: number): [number, number, number] {
  const peak = Math.max(rgb[0], rgb[1], rgb[2]);
  if (!(strength > 0) || !(peak > SHOULDER_KNEE)) return [rgb[0], rgb[1], rgb[2]];
  const over = peak - SHOULDER_KNEE;
  const scale = (SHOULDER_KNEE + over / (1 + strength * over)) / peak;
  return [rgb[0] * scale, rgb[1] * scale, rgb[2] * scale];
}
