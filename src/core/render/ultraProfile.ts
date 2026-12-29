/**
 * C218b: TSL-only extensions for Détaillé (L) and Ultra (XL). Kept outside
 * RENDER_PROFILES / resolveProfileRenderPatch so the frozen Rust contract
 * (`crates/flame-core/assets/render-profiles.json`) and C37 Balanced/M stay untouched.
 *
 * Visual effects only; pure CPU helpers.
 */
import type { FlamePreset } from '../presets.ts';
import { RENDER_PROFILES, type RenderProfileId } from '../renderProfiles.ts';
import { DEFAULT_COMBUSTION } from '../sim/combustion.ts';
import type { GridTier } from '../sim/gridSpec.ts';
import type { FlameRenderParams } from './flameShading.ts';
import { recipeSheets } from './flameSheets.ts';
import { SMOKE_LOOK, type SmokeLookParams } from './smokeLook.ts';

export interface UltraProfileExtras {
  /** Multiplier applied to recipe `pyroGlow` when already positive. */
  readonly pyroGlowFactor: number;
  /** Minimum `pyroGlow` enabled on sooty fire recipes lacking an explicit value. */
  readonly pyroGlowFloor: number;
  /** Minimum `multiScatter` weight applied in this profile. */
  readonly multiScatterFloor: number;
  /** Warm-balanced C189 sculpted smoke parameters for fire recipes (null = recipe default only). */
  readonly fireSmokeLook: Readonly<SmokeLookParams> | null;
  /** Cube shadow map face resolution for FireFieldLight (0 = disabled). */
  readonly shadowMapSize: number;
  /** Vogel-disk PCF radius in shadow-map texels. */
  readonly shadowRadius: number;
  /** Minimum visibility floor in full shadow so ambient bounce remains readable (0..1). */
  readonly shadowFloor: number;
  /** Scale `fireGlowRadius` with finer L/XL grids to keep physical light reach consistent. */
  readonly scaleGlowWithGrid: boolean;
  /** Raymarch step count when running on grid XL (null = keep profile default). */
  readonly xlRaySteps: number | null;
  /** Raymarch step count for Brasier on grid XL (null = keep xlRaySteps). */
  readonly xlBrasierRaySteps: number | null;
}

const NEUTRAL: UltraProfileExtras = Object.freeze({
  pyroGlowFactor: 1,
  pyroGlowFloor: 0,
  multiScatterFloor: 0,
  fireSmokeLook: null,
  shadowMapSize: 0,
  shadowRadius: 0,
  shadowFloor: 1,
  scaleGlowWithGrid: false,
  xlRaySteps: null,
  xlBrasierRaySteps: null,
});

export const ULTRA_PROFILES: Readonly<Record<RenderProfileId, UltraProfileExtras>> = Object.freeze({
  approx: NEUTRAL,
  fluid: NEUTRAL,
  balanced: NEUTRAL,
  detailed: Object.freeze({
    pyroGlowFactor: 1.45,
    pyroGlowFloor: 0.65,
    multiScatterFloor: 0.55,
    fireSmokeLook: Object.freeze({ rim: 0.25, openness: 0.78, tears: 0.55, tone: 0.65, shoulder: 0.25 }),
    shadowMapSize: 512,
    shadowRadius: 2.8,
    shadowFloor: 0.22,
    scaleGlowWithGrid: true,
    xlRaySteps: 144,
    xlBrasierRaySteps: 112,
  }),
  ultra: Object.freeze({
    pyroGlowFactor: 1.75,
    pyroGlowFloor: 0.95,
    multiScatterFloor: 0.88,
    fireSmokeLook: Object.freeze({ rim: 0.4, openness: 0.94, tears: 0.75, tone: 0.85, shoulder: 0.32 }),
    shadowMapSize: 1024,
    shadowRadius: 3.4,
    shadowFloor: 0.16,
    scaleGlowWithGrid: true,
    xlRaySteps: 160,
    xlBrasierRaySteps: 128,
  }),
});

/** Cell-radius scaling so `fireGlowRadius` covers comparable world distance on L and XL. */
export function tierGlowRadiusScale(tier: GridTier): number {
  switch (tier) {
    case 'L': return 1.35;
    case 'XL': return 1.75;
    default: return 1;
  }
}

/**
 * Additional TSL-only render patch applied on top of `resolveProfileRenderPatch`
 * for Détaillé and Ultra. Returns `{}` for Basique, Fluide and Équilibré.
 */
export function resolveUltraRenderPatch(
  profileId: RenderProfileId,
  tier: GridTier,
  preset: Pick<FlamePreset, 'id' | 'combustion' | 'flameSheets'>,
  baseRender: Readonly<FlameRenderParams>,
): Partial<FlameRenderParams> {
  const spec = ULTRA_PROFILES[profileId];
  if (profileId !== 'detailed' && profileId !== 'ultra') {
    return { pyroGlow: baseRender.pyroGlow, fireGlowRadius: baseRender.fireGlowRadius };
  }
  const patch: Partial<FlameRenderParams> = {};
  // C243: under the film, the glow of the smoke filled the dark gaps between the skins with red: the recipe's own is kept.
  const filmed = recipeSheets(preset).contrast > 0;
  const sootYield = preset.combustion.sootYield ?? DEFAULT_COMBUSTION.sootYield;
  const pyroEligible = sootYield >= 0.25 && preset.id !== 'bougie' && preset.id !== 'chalumeau' && preset.id !== 'fumee';
  if (baseRender.pyroGlow > 0) {
    patch.pyroGlow = Math.min(3, baseRender.pyroGlow * (filmed ? 1 : spec.pyroGlowFactor));
  } else if (pyroEligible && spec.pyroGlowFloor > 0) {
    patch.pyroGlow = spec.pyroGlowFloor;
  }
  const baseMs = RENDER_PROFILES[profileId].multiScatter;
  if (spec.multiScatterFloor > 0 && !filmed) {
    patch.multiScatter = Math.max(baseMs, spec.multiScatterFloor);
  }
  if (spec.scaleGlowWithGrid && (tier === 'L' || tier === 'XL')) {
    patch.fireGlowRadius = Math.min(32, Math.round(baseRender.fireGlowRadius * tierGlowRadiusScale(tier)));
  }
  if (tier === 'XL' && spec.xlRaySteps !== null) {
    patch.raySteps = preset.id === 'brasier' ? (spec.xlBrasierRaySteps ?? spec.xlRaySteps) : spec.xlRaySteps;
  }
  return patch;
}

/**
 * Decide sculpted smoke (C178/C189) enablement and parameters for a profile and recipe.
 * Explicit user/query choice always wins.
 */
export function resolveProfileSmokeLook(
  profileId: RenderProfileId,
  preset: Pick<FlamePreset, 'id' | 'smokeLook' | 'combustion'>,
  explicitChoice: boolean | null,
): { enabled: boolean; params: SmokeLookParams } {
  if (explicitChoice !== null) return { enabled: explicitChoice, params: { ...SMOKE_LOOK } };
  if (preset.smokeLook) return { enabled: true, params: { ...SMOKE_LOOK } };
  const fireSmoke = ULTRA_PROFILES[profileId].fireSmokeLook;
  const sootYield = preset.combustion.sootYield ?? DEFAULT_COMBUSTION.sootYield;
  if (fireSmoke && sootYield >= 0.2 && preset.id !== 'bougie' && preset.id !== 'chalumeau') {
    return { enabled: true, params: { ...fireSmoke } };
  }
  return { enabled: false, params: { ...SMOKE_LOOK } };
}
