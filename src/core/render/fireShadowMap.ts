/**
 * C218b: configuration and animated origin for the dynamic cube shadow map on
 * FireFieldLight (Détaillé 512, Ultra 1024). Pure CPU mirror: zero GPU→CPU readback.
 * Visual effects only.
 */
import { DEFAULT_DECOR_LIGHT, type FlamePreset } from '../presets.ts';
import type { RenderProfileId } from '../renderProfiles.ts';
import { ULTRA_PROFILES } from './ultraProfile.ts';

export interface FireShadowConfig {
  readonly enabled: boolean;
  readonly mapSize: number;
  readonly radius: number;
  readonly shadowFloor: number;
  readonly near: number;
  readonly far: number;
  readonly bias: number;
  readonly normalBias: number;
}

const DISABLED_SHADOW: FireShadowConfig = Object.freeze({
  enabled: false,
  mapSize: 0,
  radius: 0,
  shadowFloor: 1,
  near: 0.05,
  far: 10,
  bias: 0,
  normalBias: 0,
});

/**
 * Determine whether FireFieldLight should cast a dynamic PointShadowNode cube map.
 * Candle scenes keep their analytic C208 FlameShadows untouched.
 */
export function fireShadowConfig(
  profileId: RenderProfileId,
  preset: Pick<FlamePreset, 'worldHeight' | 'candle' | 'decorLight'>,
  flameShadowsDressed: boolean,
): FireShadowConfig {
  const spec = ULTRA_PROFILES[profileId];
  const decorGain = preset.decorLight ?? DEFAULT_DECOR_LIGHT;
  if (
    spec.shadowMapSize <= 0
    || flameShadowsDressed
    || Boolean(preset.candle)
    || preset.worldHeight < 0.4
    || decorGain <= 0
  ) {
    return DISABLED_SHADOW;
  }
  const h = preset.worldHeight;
  return {
    enabled: true,
    mapSize: spec.shadowMapSize,
    radius: spec.shadowRadius,
    shadowFloor: spec.shadowFloor,
    near: Math.max(0.04, h * 0.035),
    far: Math.max(8, h * 15),
    bias: -0.0006,
    normalBias: Math.max(0.012, h * 0.009),
  };
}

/**
 * Deterministic animated position of the cube shadow origin in world metres.
 * Follows the hearth center, wind lean and multi-harmonic flicker without readback.
 */
export function fireShadowOrigin(
  preset: Pick<FlamePreset, 'id' | 'worldHeight' | 'burnCurve' | 'collapse'>,
  baseXZ: readonly [number, number],
  time: number,
  wind: readonly [number, number, number],
  activity: number,
  near: number,
  overrideY?: number | null,
): [number, number, number] {
  const h = preset.worldHeight;
  const isCabin = Boolean(preset.collapse?.length);
  const bx = isCabin ? baseXZ[0] + 0.04 : baseXZ[0];
  const bz = isCabin ? baseXZ[1] - 0.08 : baseXZ[1];
  const defaultY = isCabin ? 0.34 : (preset.burnCurve !== undefined || preset.id === 'bois') ? h * 0.25 : h * 0.22;
  const y0 = typeof overrideY === 'number' && Number.isFinite(overrideY) && overrideY > 0 ? overrideY : defaultY;
  const life = Math.max(0, Math.min(1.5, Number.isFinite(activity) ? activity : 0));
  const amp = Math.min(1, life);
  const t = Number.isFinite(time) ? time : 0;
  const swayScale = (isCabin ? 0.045 : h * 0.022) * amp;
  const sx = (Math.sin(t * 3.7) * 0.55 + Math.sin(t * 8.3 + 1.1) * 0.3 + Math.sin(t * 14.9 + 2.4) * 0.15) * swayScale;
  const sz = (Math.cos(t * 3.1 + 0.7) * 0.55 + Math.sin(t * 7.9 + 2.9) * 0.3 + Math.cos(t * 13.7 + 0.4) * 0.15) * swayScale;
  const sy = (Math.sin(t * 5.2 + 0.3) * 0.6 + Math.sin(t * 11.4 + 1.7) * 0.4) * (isCabin ? 0.035 : h * 0.026) * amp;
  const maxLean = h * 0.18;
  const clampLean = (v: number) => Math.max(-maxLean, Math.min(maxLean, Number.isFinite(v) ? v : 0));
  const windX = clampLean(wind[0] * h * 0.035 * amp);
  const windZ = clampLean(wind[2] * h * 0.035 * amp);
  const y = Math.max(near * 1.6, y0 + sy);
  return [bx + sx + windX, y, bz + sz + windZ];
}
