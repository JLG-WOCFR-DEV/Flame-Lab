/**
 * Flame Core v2 emission model, CPU mirror of the raymarch shading in
 * FlameVolumeRenderer.ts. Look-only (VFX): heat is mapped to a display
 * colour temperature, not a calibrated gas temperature.
 *
 *   B(heat)  = chroma(K(heat)) · exposure · max(heat − floor, 0)^γ
 *   σ_t      = sootExtinction · soot,  σ_a = (1 − albedo) · σ_t,  σ_s = albedo · σ_t
 *   emission = B · (σ_a + gasGlow)              (Kirchhoff: thick soot → radiance B)
 *   blue     = blueColour · blueStrength · reaction · (1 − smoothstep(0, blueSootCut, soot))
 */
import {
  BLACKBODY_TEMPERATURE_MAX_K,
  BLACKBODY_TEMPERATURE_MIN_K,
  blackbodyChromaticityRec709,
} from '../../shared/blackbody.ts';
import { smoothstep } from '../sim/combustion.ts';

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
};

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
