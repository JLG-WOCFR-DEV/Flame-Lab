/**
 * Hardware-scaling render profiles (from low-end approximated mode to high-end
 * multi-scattered ultra rendering). Switching between WebGPU profiles happens
 * hot without rebuilding the grid or resetting the live simulation.
 */
import type { PresetId } from './presets.ts';
import type { GridTier } from './sim/gridSpec.ts';
import type { FlameRenderParams } from './render/flameShading.ts';

export type RenderProfileId = 'approx' | 'fluid' | 'balanced' | 'detailed' | 'ultra';

export const RENDER_PROFILE_IDS: readonly RenderProfileId[] = ['approx', 'fluid', 'balanced', 'detailed', 'ultra'];

export interface RenderProfileSpec {
  readonly id: RenderProfileId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  /** True when the profile targets the zero-WebGPU approximated engine. */
  readonly approximated: boolean;
  /** Suggested grid tier when selecting this profile as a complete preset. */
  readonly recommendedTier: GridTier;
  /** Volume pass resolution scale override (null = preserve recipe default). */
  readonly renderScale: number | null;
  /** Raymarch steps override (null = preserve recipe default). */
  readonly raySteps: number | null;
  /** Light volume steps override (null = preserve recipe default). */
  readonly lightSteps: number | null;
  /** Max devicePixelRatio for the renderer. */
  readonly maxPixelRatio: number;
  /** Bloom pass resolution scale. */
  readonly bloomScale: number;
  /** Multiplier applied to recipe bloomStrength (0 disables halo). */
  readonly bloomFactor: number;
  /** Multiplier applied to recipe fireGlow (0 disables gather). */
  readonly fireGlowFactor: number;
  /** Multiplier applied to recipe sharpen (0 disables low-pass sharpen). */
  readonly sharpenFactor: number;
  /** Detail noise octaves (0 = off, 1 = standard, 2 = 2-octave FBM). */
  readonly detailOctaves: 0 | 1 | 2;
  /**
   * C127: detail noise read in its two lattices (1) instead of the 64³ volume (0, the recipes' own
   * read). Same noise to the 8-bit rounding; two octaves then cost less than one did in the volume.
   * A setting of the profile, like the bloom scale: not a render parameter, not saved in a scene.
   */
  readonly detailLattice: 0 | 1;
  /** Smoke multi-scattering approximation weight (0..1). */
  readonly multiScatter: number;
  /** Light-volume refresh stride in frames (1 = every frame, 2 = half-rate). */
  readonly lightUpdateStride: number;
  /** Volumetric smoke shadow projected onto the studio floor (0..1). */
  readonly floorShadow: number;
  /**
   * C125: multiplier of the recipe's decor light gain. 0 keeps the CPU point
   * light of before (no field pass, no field read in the scene materials).
   */
  readonly decorLight: number;
  /** C125: frames between two refreshes of the decor light field (1 = every frame). */
  readonly decorLightStride: number;
  /**
   * C126: multiplier of the recipe's heat haze gain. 0 keeps the composition
   * of before: no deviation pass, no displaced lookup. Not a step of the quality
   * governor: it costs 0.1 to 0.3 ms per frame, and on a machine where the
   * governor holds a scene below its ceiling for good (the Brasier on the
   * reference Mac) a step taken before the resolution would remove it for good.
   */
  readonly heatHaze: number;
  /** Enable bounded MacCormack scalar correction. */
  readonly maccormack: boolean;
  /** Pressure V-cycles per step. */
  readonly pressureCycles: 1 | 2;
}

export const RENDER_PROFILES: Readonly<Record<RenderProfileId, RenderProfileSpec>> = Object.freeze({
  approx: Object.freeze({
    id: 'approx',
    label: 'Basique · Approximé',
    shortLabel: 'Basique',
    description: 'Rendu léger approximé (sans WebGPU requis), fluide sur petites machines.',
    approximated: true,
    recommendedTier: 'S',
    renderScale: 0.38,
    raySteps: 32,
    lightSteps: 8,
    maxPixelRatio: 1,
    bloomScale: 0.25,
    bloomFactor: 0,
    fireGlowFactor: 0,
    sharpenFactor: 0,
    detailOctaves: 0,
    detailLattice: 0,
    multiScatter: 0,
    lightUpdateStride: 2,
    floorShadow: 0,
    decorLight: 0,
    decorLightStride: 1,
    heatHaze: 0,
    maccormack: false,
    pressureCycles: 1,
  }),
  fluid: Object.freeze({
    id: 'fluid',
    label: 'Fluide · GPU modeste',
    shortLabel: 'Fluide',
    description: 'Priorité aux images/s : volume allégé, lumière amortie 1/2 frame.',
    approximated: false,
    recommendedTier: 'S',
    renderScale: 0.45,
    raySteps: 48,
    lightSteps: 10,
    maxPixelRatio: 1,
    bloomScale: 0.35,
    bloomFactor: 0.75,
    fireGlowFactor: 0.5,
    sharpenFactor: 0,
    detailOctaves: 0,
    detailLattice: 0,
    multiScatter: 0,
    lightUpdateStride: 2,
    floorShadow: 0,
    decorLight: 0,
    decorLightStride: 1,
    heatHaze: 0,
    maccormack: false,
    pressureCycles: 1,
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Équilibré · Standard',
    shortLabel: 'Équilibré',
    description: 'Compromis de référence : détails, lueur du feu et fluidité.',
    approximated: false,
    recommendedTier: 'M',
    renderScale: null,
    raySteps: null,
    lightSteps: null,
    maxPixelRatio: 1.5,
    bloomScale: 0.5,
    bloomFactor: 1,
    fireGlowFactor: 1,
    sharpenFactor: 1,
    detailOctaves: 1,
    // C168: the detail noise is read in its lattices (C127), as in Détaillé and Ultra: the march costs
    // half to a third of the reads in the 64³ volume, which leave the texture cache. `?detailNoise=volume`
    // gives back the kernel of before (rollback, A/B benches).
    detailLattice: 1,
    multiScatter: 0,
    lightUpdateStride: 1,
    floorShadow: 0,
    decorLight: 1,
    // C125: the light on the decor follows a flicker of a few hertz: refreshed every other frame here.
    decorLightStride: 2,
    heatHaze: 0,
    maccormack: true,
    pressureCycles: 1,
  }),
  detailed: Object.freeze({
    id: 'detailed',
    label: 'Détaillé · GPU dédié',
    shortLabel: 'Détaillé',
    description: 'Haute netteté : résolution 0,85, jusqu’à 128 pas, 2 octaves de détail, diffusion multiple et ombres au sol.',
    approximated: false,
    recommendedTier: 'L',
    renderScale: 0.85,
    raySteps: 128,
    lightSteps: 20,
    maxPixelRatio: 1.75,
    bloomScale: 0.5,
    bloomFactor: 1,
    fireGlowFactor: 1.1,
    sharpenFactor: 1.05,
    // C127: two octaves again. Read in the lattices they cost less than the single octave C83
    // had left here, read in the volume (journal C127); the governor drops the second first.
    detailOctaves: 2,
    detailLattice: 1,
    multiScatter: 0.35,
    lightUpdateStride: 1,
    floorShadow: 0.5,
    decorLight: 1,
    decorLightStride: 1,
    heatHaze: 1,
    maccormack: true,
    pressureCycles: 1,
  }),
  ultra: Object.freeze({
    id: 'ultra',
    label: 'Ultra · Grosse config',
    shortLabel: 'Ultra',
    description: 'Qualité maximale : résolution native, jusqu’à 128 pas, 2 octaves de détail tant que le budget tient, diffusion multiple poussée.',
    approximated: false,
    recommendedTier: 'XL',
    renderScale: 1,
    // C83: 128 steps. 192 cost a third more raymarch for an image within 0.006/255 on
    // average and the same sharpness to 0.1 % (journal C83).
    raySteps: 128,
    lightSteps: 28,
    maxPixelRatio: 2,
    bloomScale: 0.75,
    bloomFactor: 1.1,
    fireGlowFactor: 1.2,
    sharpenFactor: 1.15,
    // C83: two octaves while the budget holds. The governor drops the second one under
    // overload, before any render-scale step, and retries it with a backoff (quality.ts).
    detailOctaves: 2,
    detailLattice: 1,
    multiScatter: 0.65,
    lightUpdateStride: 1,
    floorShadow: 0.75,
    decorLight: 1,
    decorLightStride: 1,
    heatHaze: 1,
    maccormack: true,
    pressureCycles: 2,
  }),
});

export function isRenderProfileId(value: unknown): value is RenderProfileId {
  return typeof value === 'string' && Object.hasOwn(RENDER_PROFILES, value);
}

/**
 * Compute the hot-swappable render patch for a profile relative to a recipe's
 * base render parameters. `balanced` restores the recipe's exact defaults.
 */
export function resolveProfileRenderPatch(
  profileId: RenderProfileId,
  baseRender: Readonly<FlameRenderParams>,
  presetId?: PresetId,
): Partial<FlameRenderParams> {
  const spec = RENDER_PROFILES[profileId];
  // C86: 96 samples resolve the broad Brasier plume at both high-profile scales.
  const brasierHighQuality = presetId === 'brasier' && (profileId === 'detailed' || profileId === 'ultra');
  return {
    renderScale: spec.renderScale ?? baseRender.renderScale,
    raySteps: brasierHighQuality ? 96 : spec.raySteps ?? baseRender.raySteps,
    lightSteps: spec.lightSteps ?? baseRender.lightSteps,
    bloomStrength: Math.min(5, Math.max(0, baseRender.bloomStrength * spec.bloomFactor)),
    fireGlow: Math.min(4, Math.max(0, baseRender.fireGlow * spec.fireGlowFactor)),
    sharpen: Math.min(2, Math.max(0, baseRender.sharpen * spec.sharpenFactor)),
    detailOctaves: spec.detailOctaves,
    multiScatter: spec.multiScatter,
    lightUpdateStride: spec.lightUpdateStride,
    floorShadow: spec.floorShadow,
  };
}

/** Suggest a lower WebGPU profile when overloaded, or null if already at the bottom. */
export function lowerRenderProfile(profileId: RenderProfileId): RenderProfileId | null {
  const index = RENDER_PROFILE_IDS.indexOf(profileId);
  return index > 0 ? RENDER_PROFILE_IDS[index - 1] : null;
}
