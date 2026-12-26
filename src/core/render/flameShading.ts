/**
 * Flame Core v2 emission model, CPU mirror of the raymarch shading in
 * FlameVolumeRenderer.ts. Look-only (VFX): heat is mapped to a display
 * colour temperature, not a calibrated gas temperature.
 *
 *   B(heat)  = chroma(K(heat)) · exposure · max(heat − floor, 0)^γ
 *   σ_t      = sootExtinction · soot,  σ_a = (1 − albedo) · σ_t,  σ_s = albedo · σ_t
 *   emission = B · (σ_a + gasGlow)              (Kirchhoff: thick soot → radiance B)
 *   blue     = blueColour · blueStrength · reaction · (1 − smoothstep(0, blueSootCut, soot))
 *
 * C75, both neutral by default (fireGlow 0, edgeFade 0 give the image of before):
 *   glow     = tint · fireGlow · G · σ_s · cool(heat)   G: mean emission around the sample (light volume, G channel)
 *              cool = 1 − smoothstep(heatFloor, heatFloor + FIRE_GLOW_COOL_BAND, heat): smoke is lit, the flame body is not
 *   fade     = Π ramp(distance to an open face)   applied to σ_t and to every source term
 *
 * C76, neutral by default (sharpen 0 gives the image of before):
 *   x'       = x + clamp(sharpen · (x − low), −x, SHARPEN_MAX_BOOST · x)   for heat and soot, x ≥ 0
 *              low: 2³ block mean (light volume, B heat and A soot) read at the same displaced coordinate
 */
import {
  BLACKBODY_TEMPERATURE_MAX_K,
  BLACKBODY_TEMPERATURE_MIN_K,
  blackbodyChromaticityRec709,
} from '../../shared/blackbody.ts';
import { smoothstep } from '../sim/combustion.ts';
import type { BoundaryFlags } from '../sim/multigrid.ts';

export const SHADING_MODEL_ID = 'flame-core-soot-blackbody-blue-v1' as const;

export interface FlameRenderParams {
  /** Global emission scale. */
  exposure: number;
  /** Display colour temperature at heat 0 and per unit heat (K). */
  kelvinBase: number;
  kelvinPerHeat: number;
  /** Heat below which nothing glows. */
  heatFloor: number;
  /** Intensity exponent: high values keep the cool periphery dark. */
  emissionGamma: number;
  /** Emission coefficient of soot-free hot gas (1/m), no absorption. */
  gasGlow: number;
  /** Blue chemiluminescence per unit reaction rate. */
  blueStrength: number;
  blueColor: [number, number, number];
  /** Soot level that fully hides the blue zone. */
  blueSootCut: number;
  /** Soot extinction (1/m per unit soot). */
  sootExtinction: number;
  /** Single-scattering albedo of smoke. */
  smokeAlbedo: number;
  /** Henyey-Greenstein anisotropy. */
  anisotropy: number;
  /** Raymarch steps across the box. */
  raySteps: number;
  /** Coarse empty-space traversal; 0 restores the original fixed-step march. */
  emptySpaceSkip: 0 | 1;
  /** Steps of the light-volume march. */
  lightSteps: number;
  /** Render-time displacement of look-ups in cells (sub-voxel tongues). */
  detailAmplitude: number;
  /** Detail noise frequency (1/m). */
  detailScale: number;
  /** Detail rise speed (m/s). */
  detailRise: number;
  /** Direction toward the key light (normalised by the renderer). */
  lightDirection: [number, number, number];
  lightColor: [number, number, number];
  ambientColor: [number, number, number];
  /** Volume pass resolution scale. */
  renderScale: number;
  /** History weight in [0, 0.95]; 0 bypasses temporal filtering entirely. */
  temporalBlend: number;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  /** C75: gain of the fire glow scattered by smoke; 0 restores the image of before. */
  fireGlow: number;
  /** C75: reach of the glow gather, in fine cells. */
  fireGlowRadius: number;
  /** C75: render-only fade of the visual density toward open domain faces; 0 = off. */
  edgeFade: 0 | 1;
  /** C75: width of the side fade in fine cells; the top fade is EDGE_FADE_TOP_SCALE times deeper. */
  edgeFadeCells: number;
  /** C76: gain of the sub-voxel sharpening of heat and soot; 0 restores the image of before. */
  sharpen: number;
  /** Multi-scattering approximation in smoke (0 = single scattering, up to 1 on high-end profiles). */
  multiScatter: number;
  /** Detail noise octaves in raymarch: 0 = off (low-end), 1 = standard, 2 = 2-octave FBM (high-end). */
  detailOctaves: 0 | 1 | 2;
  /** Light-volume refresh stride in frames (1 = every frame, 2–4 = amortized on low-end GPUs). */
  lightUpdateStride: number;
  /** Volumetric smoke shadow projected onto the studio floor (0 = off, up to 1). */
  floorShadow: number;
  /** C221: internally-lit billowing pyroclastic smoke glow (0 = off, TSL only). */
  pyroGlow: number;
}

export const DEFAULT_RENDER: FlameRenderParams = {
  exposure: 2.4,
  kelvinBase: 700,
  kelvinPerHeat: 820,
  heatFloor: 0.55,
  emissionGamma: 2.2,
  gasGlow: 0.35,
  blueStrength: 0.03,
  blueColor: [0.18, 0.38, 1],
  blueSootCut: 0.12,
  sootExtinction: 8,
  smokeAlbedo: 0.55,
  anisotropy: 0.35,
  raySteps: 96,
  emptySpaceSkip: 1,
  lightSteps: 16,
  detailAmplitude: 1.2,
  detailScale: 9,
  detailRise: 0.9,
  lightDirection: [-0.45, 0.8, 0.4],
  lightColor: [0.9, 0.85, 0.8],
  ambientColor: [0.05, 0.055, 0.07],
  renderScale: 0.75,
  temporalBlend: 0.8,
  bloomStrength: 0.6,
  bloomRadius: 0.45,
  bloomThreshold: 0.6,
  fireGlow: 0,
  fireGlowRadius: 14,
  edgeFade: 0,
  edgeFadeCells: 10,
  sharpen: 0,
  multiScatter: 0,
  detailOctaves: 1,
  lightUpdateStride: 1,
  floorShadow: 0,
  pyroGlow: 0,
};

/**
 * Keys added after the Rust/wasm freeze (25 November 2026). The Rust contract
 * (crates/flame-core/src/render/params.rs) refuses unknown fields, so the
 * exports toward Rust carry `frozenRenderParams()` and these stay TSL only.
 */
export const TSL_ONLY_RENDER_KEYS = [
  'fireGlow', 'fireGlowRadius', 'edgeFade', 'edgeFadeCells', 'sharpen',
  'multiScatter', 'detailOctaves', 'lightUpdateStride', 'floorShadow', 'pyroGlow',
] as const;
export type TslOnlyRenderKey = typeof TSL_ONLY_RENDER_KEYS[number];

/** Projection on the frozen Rust contract: a copy without the TSL-only keys. */
export function frozenRenderParams<T extends Partial<FlameRenderParams>>(params: T): Omit<T, TslOnlyRenderKey> {
  const out: Record<string, unknown> = { ...params };
  for (const key of TSL_ONLY_RENDER_KEYS) delete out[key];
  return out as Omit<T, TslOnlyRenderKey>;
}

/** Normalised coordinate of the shared blackbody LUT for a heat value. */
export function blackbodyLutCoordinate(heat: number, params: Pick<FlameRenderParams, 'kelvinBase' | 'kelvinPerHeat'>): number {
  const kelvin = params.kelvinBase + Math.max(0, heat) * params.kelvinPerHeat;
  return Math.min(1, Math.max(0, (kelvin - BLACKBODY_TEMPERATURE_MIN_K) / (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K)));
}

/** Grey-body radiance scale B(heat) without chromaticity. */
export function blackbodyRadiance(heat: number, params: FlameRenderParams): number {
  return params.exposure * Math.max(heat - params.heatFloor, 0) ** params.emissionGamma;
}

/** Emission coefficient (per metre) of one sample, without chromaticity. */
export function emissionIntensity(heat: number, soot: number, params: FlameRenderParams): number {
  const sigmaA = (1 - params.smokeAlbedo) * params.sootExtinction * Math.max(soot, 0);
  return blackbodyRadiance(heat, params) * (sigmaA + params.gasGlow);
}

export function blueIntensity(reaction: number, soot: number, params: FlameRenderParams): number {
  return params.blueStrength * Math.max(0, reaction) * (1 - smoothstep(0, params.blueSootCut, soot));
}

/** Linear RGB source radiance (per metre) of one sample, without scattering. */
export function sampleEmission(
  heat: number,
  soot: number,
  reaction: number,
  params: FlameRenderParams,
): [number, number, number] {
  const kelvin = BLACKBODY_TEMPERATURE_MIN_K
    + blackbodyLutCoordinate(heat, params) * (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K);
  const chroma = blackbodyChromaticityRec709(kelvin);
  const intensity = emissionIntensity(heat, soot, params);
  const blue = blueIntensity(reaction, soot, params);
  return [
    chroma[0] * intensity + params.blueColor[0] * blue,
    chroma[1] * intensity + params.blueColor[1] * blue,
    chroma[2] * intensity + params.blueColor[2] * blue,
  ];
}

/** Henyey-Greenstein phase function (normalised over the sphere). */
export function henyeyGreenstein(cosTheta: number, g: number): number {
  const denominator = 1 + g * g - 2 * g * cosTheta;
  return (1 - g * g) / (4 * Math.PI * denominator ** 1.5);
}

/**
 * Multi-scattering approximation (high-end profiles, neutral at multiScatter = 0):
 * combines single-scattering direct transmittance with a softer reduced-extinction
 * octave (`lightT^0.35`) and a dual-lobe back-scattering phase (`-0.35·g`).
 */
export const MULTI_SCATTER_BACK_FACTOR = -0.35;
export const MULTI_SCATTER_BACK_WEIGHT = 0.32;
export const MULTI_SCATTER_OCTAVE_EXP = 0.35;
export const MULTI_SCATTER_OCTAVE_GAIN = 0.45;
export const DETAIL_OCTAVE2_FREQ = 2.13;
export const DETAIL_OCTAVE2_WEIGHT = 0.38;
/** Offset of the second octave in noise coordinates: it must not line up with the first. */
export const DETAIL_OCTAVE2_OFFSET = [0.37, 0.19, 0.73] as const;

/** Wrap the time-dependent translation before it is uploaded as a float uniform. */
export function detailPhase(translation: number, frequency = 1, offset = 0): number {
  const phase = translation * frequency + offset;
  return phase - Math.floor(phase);
}

/** Noise coordinate of the second detail octave for the coordinate of the first (mirror of the raymarch). */
export function detailOctave2Coordinate(coordinate: readonly [number, number, number]): [number, number, number] {
  return [
    coordinate[0] * DETAIL_OCTAVE2_FREQ + DETAIL_OCTAVE2_OFFSET[0],
    coordinate[1] * DETAIL_OCTAVE2_FREQ + DETAIL_OCTAVE2_OFFSET[1],
    coordinate[2] * DETAIL_OCTAVE2_FREQ + DETAIL_OCTAVE2_OFFSET[2],
  ];
}

export function multiScatterTerm(lightT: number, cosTheta: number, g: number, multiScatter: number): number {
  const clampedT = Math.min(1, Math.max(0, lightT));
  const primary = clampedT * henyeyGreenstein(cosTheta, g);
  const ms = Math.min(1, Math.max(0, multiScatter));
  if (!(ms > 0)) return primary;
  const backPhase = henyeyGreenstein(cosTheta, g * MULTI_SCATTER_BACK_FACTOR);
  const dualPhase = (1 - MULTI_SCATTER_BACK_WEIGHT) * henyeyGreenstein(cosTheta, g) + MULTI_SCATTER_BACK_WEIGHT * backPhase;
  const octaveT = clampedT > 0 ? clampedT ** MULTI_SCATTER_OCTAVE_EXP : 0;
  return primary + ms * MULTI_SCATTER_OCTAVE_GAIN * octaveT * dualPhase;
}

/** CPU mirror of multi-octave detail displacement (0 = none, 1 = low, 2 = low + high octave). */
export function combineDetailOctaves(
  low: readonly [number, number, number],
  high: readonly [number, number, number],
  octaves: number,
): [number, number, number] {
  if (octaves <= 0) return [0, 0, 0];
  if (octaves < 2) return [low[0], low[1], low[2]];
  return [
    low[0] + high[0] * DETAIL_OCTAVE2_WEIGHT,
    low[1] + high[1] * DETAIL_OCTAVE2_WEIGHT,
    low[2] + high[2] * DETAIL_OCTAVE2_WEIGHT,
  ];
}

/** CPU mirror of volumetric floor shadow factor from light-volume transmittance `lightT`. */
export function floorShadowFactor(lightT: number, floorShadow: number, insideBox: boolean): number {
  if (!insideBox || !(floorShadow > 0)) return 1;
  const t = Math.min(1, Math.max(0, lightT));
  const strength = Math.min(1, Math.max(0, floorShadow));
  return 1 - strength * (1 - t);
}

// ---------------------------------------------------------------------------
// C75 — fire glow in smoke. Mirror of the gather in the light-volume pass.

/** Heat whose display colour tints the glow: the deep orange of a flame, not its yellow pockets. */
export const FIRE_GLOW_TINT_HEAT = 1.2;
/**
 * Heat band above `heatFloor` over which a sample stops receiving the glow.
 * Incandescent soot emits; lighting it again would turn the flame body into a
 * uniform bright volume (first tuning of 26 November 2026).
 */
export const FIRE_GLOW_COOL_BAND = 0.5;
/** Radial samples per direction. */
export const FIRE_GLOW_SHELLS = 2;
/** Stored glow ceiling (half-float light volume). */
export const FIRE_GLOW_MAX = 60000;

export interface FireGlowTap {
  /** Unit direction; the set is point-symmetric. */
  readonly direction: readonly [number, number, number];
  /** Sample distances as fractions of the radius, increasing. */
  readonly fractions: readonly number[];
  /** Weight of each sample of this direction; all taps sum to 1. */
  readonly weight: number;
}

/**
 * Fixed symmetric neighbourhood: the 14 directions of the Lebedev rule of
 * order 5 (6 faces 1/15, 8 corners 3/40), two samples each. The radial phase
 * depends on the direction class, so the 28 samples sit on four distinct radii
 * (faces 1/2 and 1, corners 1/4 and 3/4). A first kernel of 26 directions and
 * three samples cost 1.1 ms more per frame in grid M for the same image.
 */
export const FIRE_GLOW_TAPS: readonly FireGlowTap[] = (() => {
  const taps: FireGlowTap[] = [];
  const lebedev = [0, 1 / 15, 0, 3 / 40];
  for (let z = -1; z <= 1; z += 1) for (let y = -1; y <= 1; y += 1) for (let x = -1; x <= 1; x += 1) {
    const order = Math.abs(x) + Math.abs(y) + Math.abs(z);
    if (order !== 1 && order !== 3) continue;
    const length = Math.sqrt(order);
    taps.push({
      direction: [x / length, y / length, z / length],
      fractions: Array.from({ length: FIRE_GLOW_SHELLS }, (_, k) => (k + 1 - (order - 1) / 4) / FIRE_GLOW_SHELLS),
      weight: lebedev[order] / FIRE_GLOW_SHELLS,
    });
  }
  return taps;
})();

/**
 * Offsets (fine cells) of the eight trilinear reads that test whether a voxel
 * of the light volume has smoke to light: each read is the mean of 2³ cells,
 * together the 4³ cells its filtered texel can serve.
 */
export const FIRE_GLOW_RECEIVER_OFFSETS: readonly (readonly [number, number, number])[] = [-1, 1].flatMap((z) =>
  [-1, 1].flatMap((y) => [-1, 1].map((x) => [x, y, z] as const)));

/**
 * Optical thickness per cell under which smoke is not worth lighting: a
 * twenty-cell path of it is 2 % opaque. Far above the empty-space floor, which
 * the faint soot spread by the advection passes almost everywhere.
 */
export const FIRE_GLOW_RECEIVER_FLOOR = 1e-3;

/**
 * The gather runs only where smoke can receive it: one of the eight 2³ blocks
 * around the voxel (reads at FIRE_GLOW_RECEIVER_OFFSETS) must hold smoke of
 * mean optical thickness per cell above FIRE_GLOW_RECEIVER_FLOOR.
 */
export function fireGlowNeeded(blockMeans: readonly number[], cellSize: number, sootExtinction: number): boolean {
  let densest = 0;
  for (const mean of blockMeans) densest = Math.max(densest, mean);
  return densest * sootExtinction * cellSize > FIRE_GLOW_RECEIVER_FLOOR;
}

/** One sample of the fields at a position in fine cells; `inside` is false out of the domain. */
export interface FireGlowSample { heat: number; soot: number; inside: boolean }

/**
 * Occlusion of the glow by solids (reprise C75, 26 November 2026). The path from the
 * receiver to each sample is read at the resolution of the light volume: blocks of
 * FIRE_GLOW_BLOCK³ fine cells, each read once as the mean of the solid mask (one
 * trilinear read at the block centre, their shared corner). A block blocks as much
 * as the sum of its cells' solid, so one solid cell is enough. The reads are spaced
 * less than one block apart (FIRE_GLOW_BLOCK / stride, see fireGlowPathReads), so the
 * march cannot step over a block: no wall one cell thick between the receiver and a
 * sample is crossed. The receiver's own block is not read (a voxel touching a wall
 * still sees the open side); a sample in a block with a solid cell is hidden.
 */
export const FIRE_GLOW_BLOCK = 2;

/** Reads of one path segment of `length` fine cells: spacing strictly under one block. */
export function fireGlowPathReads(length: number): number {
  return Math.floor(Math.max(length, 0) / FIRE_GLOW_BLOCK) + 1;
}

/** Centre (fine cells) of the light-volume block that contains `position`. */
export function fireGlowBlockCentre(position: readonly [number, number, number]): [number, number, number] {
  const centre = (x: number) => (Math.floor(x / FIRE_GLOW_BLOCK) + 0.5) * FIRE_GLOW_BLOCK;
  return [centre(position[0]), centre(position[1]), centre(position[2])];
}

/** Share of the light a block lets through, from the mean solid of its FIRE_GLOW_BLOCK³ cells. */
export function fireGlowBlockTransmission(meanSolid: number): number {
  return 1 - Math.min(1, Math.max(0, meanSolid * FIRE_GLOW_BLOCK ** 3));
}

/**
 * Mean emission seen from `origin` (fine cells, a light-volume voxel centre) within
 * `fireGlowRadius` cells. Out-of-domain samples count as zero. `solidBlock(centre)`
 * is the mean solid of the block centred at `centre` (fine cells); see FIRE_GLOW_BLOCK.
 */
export function fireGlowGather(
  sample: (position: readonly [number, number, number]) => FireGlowSample,
  origin: readonly [number, number, number],
  params: FlameRenderParams,
  solidBlock: (centre: readonly [number, number, number]) => number = () => 0,
): number {
  if (!(params.fireGlow > 0) && !(params.pyroGlow > 0)) return 0;
  const radius = params.fireGlowRadius;
  const own = fireGlowBlockCentre(origin);
  let glow = 0;
  for (const tap of FIRE_GLOW_TAPS) {
    let visibility = 1, previous = 0;
    const at = (f: number): [number, number, number] => [
      origin[0] + tap.direction[0] * radius * f, origin[1] + tap.direction[1] * radius * f, origin[2] + tap.direction[2] * radius * f,
    ];
    for (const fraction of tap.fractions) {
      const reads = fireGlowPathReads((fraction - previous) * radius);
      for (let k = 1; k <= reads; k += 1) {
        const block = fireGlowBlockCentre(at(previous + (fraction - previous) * k / reads));
        if (block[0] === own[0] && block[1] === own[1] && block[2] === own[2]) continue;
        visibility *= fireGlowBlockTransmission(solidBlock(block));
      }
      const s = sample(at(fraction));
      if (s.inside) glow += tap.weight * visibility * emissionIntensity(s.heat, s.soot, params);
      previous = fraction;
    }
  }
  return Math.min(glow, FIRE_GLOW_MAX);
}

/** Linear RGB tint of the glow: the recipe's display colour at FIRE_GLOW_TINT_HEAT. */
export function fireGlowTint(params: Pick<FlameRenderParams, 'kelvinBase' | 'kelvinPerHeat'>): readonly [number, number, number] {
  const kelvin = BLACKBODY_TEMPERATURE_MIN_K
    + blackbodyLutCoordinate(FIRE_GLOW_TINT_HEAT, params) * (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K);
  return blackbodyChromaticityRec709(kelvin);
}

/** Share of the glow received by a sample: 1 in cool smoke, 0 in the emitting flame body. */
export function fireGlowReceiver(heat: number, params: Pick<FlameRenderParams, 'heatFloor'>): number {
  return 1 - smoothstep(params.heatFloor, params.heatFloor + FIRE_GLOW_COOL_BAND, heat);
}

/** Source radiance (per metre) added by the glow at a sample of the raymarch. */
export function fireGlowSource(glow: number, heat: number, soot: number, params: FlameRenderParams): [number, number, number] {
  if (!(params.fireGlow > 0)) return [0, 0, 0];
  const tint = fireGlowTint(params);
  const scale = params.fireGlow * glow * params.sootExtinction * Math.max(soot, 0) * params.smokeAlbedo * fireGlowReceiver(heat, params);
  return [tint[0] * scale, tint[1] * scale, tint[2] * scale];
}

// ---------------------------------------------------------------------------
// C221 — internally-lit billowing pyroclastic smoke. CPU mirror of the
// `pyroGlow` branches in FlameVolumeRenderer.ts. Neutral at pyroGlow = 0.

export const PYRO_NEAR_TINT = [1.0, 0.36, 0.045] as const;
export const PYRO_DEEP_TINT = [0.85, 0.11, 0.014] as const;
export const PYRO_GLOW_EXP = 0.45;
export const PYRO_GLOW_REF = 1.4;
export const PYRO_DEPTH_SCALE = 0.18;
export const PYRO_GLOW_GAIN = 1.35;
export const PYRO_HOT_BAND = [0.2, 0.15] as const;
export const PYRO_BILLOW_SCALE = 0.52;
export const PYRO_BILLOW_CARVE = 0.28;
export const PYRO_CARVE_CELLS = 3.5;
export const PYRO_CREVICE_RANGE = [1.45, 0.48] as const;
export const PYRO_MULTI_SCATTER_BOOST = 0.5;

/** Share of a sample that receives pyroclastic internal glow (1 in smoke, 0 in hot core). */
export function pyroSmokeMask(heat: number, heatFloor: number): number {
  return 1 - smoothstep(heatFloor * PYRO_HOT_BAND[0], heatFloor + PYRO_HOT_BAND[1], heat);
}

/** Billow density factor in [0, 1] from signed noise components in [-0.5, 0.5]. */
export function pyroBillowFactor(noiseX: number, noiseY: number): number {
  return Math.min(1, Math.max(0, 0.5 + noiseX * 0.9 + noiseY * 0.45));
}

/** Conservative edge carving multiplier in [0, 1] for thin cool billowing smoke. */
export function pyroCarveMultiplier(billow: number, sigmaT: number, cellSize: number, inSmoke: number, pyroGlow: number): number {
  const g = Math.min(1, Math.max(0, pyroGlow));
  const b = Math.min(1, Math.max(0, billow));
  const thin = Math.exp(-Math.max(sigmaT, 0) * cellSize * PYRO_CARVE_CELLS);
  return 1 - g * PYRO_BILLOW_CARVE * inSmoke * (1 - b) * thin;
}

/** Effective multi-scattering weight combining the profile value and pyroclastic boost. */
export function pyroEffectiveMultiScatter(multiScatter: number, pyroGlow: number): number {
  const base = Math.min(1, Math.max(0, multiScatter));
  const boost = Math.min(1, Math.max(0, pyroGlow) * PYRO_MULTI_SCATTER_BOOST);
  return Math.max(base, boost);
}

/** Source radiance (per metre) added by internally-lit pyroclastic smoke. */
export function pyroSmokeSource(glow: number, heat: number, soot: number, billow: number, params: FlameRenderParams): [number, number, number] {
  if (!(params.pyroGlow > 0) || !(glow > 0) || !(soot > 0)) return [0, 0, 0];
  const sigmaT = params.sootExtinction * Math.max(soot, 0);
  const inSmoke = pyroSmokeMask(heat, params.heatFloor);
  const multiGlow = Math.max(glow, 0) ** PYRO_GLOW_EXP;
  const warmth = smoothstep(0.05, PYRO_GLOW_REF, glow);
  const deepness = 1 - Math.exp(-sigmaT * PYRO_DEPTH_SCALE);
  const redden = Math.min(1, Math.max(0, deepness * 0.65 + (1 - warmth) * 0.55));
  const crevice = PYRO_CREVICE_RANGE[0] + (PYRO_CREVICE_RANGE[1] - PYRO_CREVICE_RANGE[0]) * Math.min(1, Math.max(0, billow));
  const scale = params.pyroGlow * PYRO_GLOW_GAIN * multiGlow * crevice * inSmoke * (0.28 + 0.72 * params.smokeAlbedo) * sigmaT;
  return [
    (PYRO_NEAR_TINT[0] + (PYRO_DEEP_TINT[0] - PYRO_NEAR_TINT[0]) * redden) * scale,
    (PYRO_NEAR_TINT[1] + (PYRO_DEEP_TINT[1] - PYRO_NEAR_TINT[1]) * redden) * scale,
    (PYRO_NEAR_TINT[2] + (PYRO_DEEP_TINT[2] - PYRO_NEAR_TINT[2]) * redden) * scale,
  ];
}

// ---------------------------------------------------------------------------
// C75 — edge fade. Mirror of the visual-density fade of the raymarch and of
// the light march. Render only: the simulation is untouched.

/** The top fade is twice as deep as the side fade (cells), like the C48 sponge. */
export const EDGE_FADE_TOP_SCALE = 2;
export type EdgeFace = 'top' | 'x-' | 'x+' | 'z-' | 'z+';

/**
 * Multiplier of the visual density at `position` (fine cells, 0 … dims).
 * A face fades only when the recipe opens it (`topOpen`, `sidesOpen`) and its
 * boundary cell is not solid: `blocked(face)` is the solid mask in the first
 * cell layer behind the face, at the projection of the position (a walled
 * face, like the sides of the corridor, never fades). The floor never fades.
 */
export function edgeFadeFactor(
  position: readonly [number, number, number],
  dims: readonly [number, number, number],
  boundary: BoundaryFlags,
  params: Pick<FlameRenderParams, 'edgeFade' | 'edgeFadeCells'>,
  blocked: (face: EdgeFace) => number = () => 0,
): number {
  if (params.edgeFade !== 1 || !(params.edgeFadeCells > 0)) return 1;
  const width = params.edgeFadeCells;
  const face = (name: EdgeFace, distance: number, reach: number, open: number): number => {
    if (!(open > 0.5) || !(distance < reach)) return 1;
    const ramp = smoothstep(0, reach, distance);
    const solid = Math.min(1, Math.max(0, blocked(name)));
    return ramp + (1 - ramp) * solid;
  };
  return face('top', dims[1] - position[1], width * EDGE_FADE_TOP_SCALE, boundary.topOpen)
    * face('x-', position[0], width, boundary.sidesOpen)
    * face('x+', dims[0] - position[0], width, boundary.sidesOpen)
    * face('z-', position[2], width, boundary.sidesOpen)
    * face('z+', dims[2] - position[2], width, boundary.sidesOpen);
}

// ---------------------------------------------------------------------------
// C76 — sub-voxel sharpening. Mirror of the light-volume low pass (B, A) and of
// the raymarch. Render only: the simulation is untouched.

/**
 * Upper bound of the sharpened value, as a share of the fine value: a peak is
 * raised by half at most, whatever the gain. Heat enters the emission through
 * a power near 3, so an unbounded overshoot would light isolated hot spots.
 */
export const SHARPEN_MAX_BOOST = 0.5;

/**
 * Sharpened value of a non-negative scalar from its fine sample and its low
 * pass at the same coordinate. Bounded below (never under 0: an edge can be
 * carved, not inverted) and above (fine · (1 + SHARPEN_MAX_BOOST)); empty stays
 * empty. Gain 0 returns the fine sample untouched.
 */
export function sharpenScalar(fine: number, low: number, gain: number): number {
  if (!(gain > 0)) return fine;
  const x = Math.max(fine, 0);
  const delta = gain * (x - Math.max(low, 0));
  return x + Math.min(Math.max(delta, -x), SHARPEN_MAX_BOOST * x);
}

/**
 * Factor applied to the fine values by the occupancy criterion of the empty-space
 * skip: a sharpened sample never exceeds fine · (1 + SHARPEN_MAX_BOOST), so a
 * block judged empty with this margin stays empty once sharpened.
 */
export function sharpenOccupancyScale(gain: number): number {
  return gain > 0 ? 1 + SHARPEN_MAX_BOOST : 1;
}

/**
 * Low pass written by the light pass: the mean of the 2³ fine cells of a
 * half-resolution voxel, one trilinear read at the shared corner of the block.
 * `cell(x, y, z)` returns the fine value; `c` is the light-volume voxel.
 */
export function sharpenBlockMean(cell: (x: number, y: number, z: number) => number, c: readonly [number, number, number]): number {
  let sum = 0;
  for (let z = 0; z < 2; z += 1) for (let y = 0; y < 2; y += 1) for (let x = 0; x < 2; x += 1) sum += cell(2 * c[0] + x, 2 * c[1] + y, 2 * c[2] + z);
  return sum / 8;
}
