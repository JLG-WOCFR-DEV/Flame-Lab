/**
 * Look-only placement of the emitter point light.
 *
 * A ground disk has its center on the floor. Parking the light at local Y
 * 0.35 puts an inverse-square hotspot on the plate and washes out the flame
 * foot. Tall meshes keep their own center. Rollback: return localCenterY.
 */

export const FLAME_POINT_LIGHT_METHOD = 'floor-clearance-v1' as const;

/** Minimum local Y above an emitter root pinned to the domain floor. */
export const FLAME_POINT_LIGHT_MIN_LOCAL_Y = 2.05;
export const FLAME_POINT_LIGHT_LEGACY_COLOUR = 0xff7a16;
export const FLAME_POINT_LIGHT_FLICKER_LOW = 0xff8a3d;
export const FLAME_POINT_LIGHT_FLICKER_HIGH = 0xffc070;

export function flamePointLightLocalY(localCenterY: number, rootScaleY = 1, worldClearanceAmount = 0): number {
  const amount = Number.isFinite(worldClearanceAmount) ? Math.min(1, Math.max(0, worldClearanceAmount)) : 0;
  const scale = Number.isFinite(rootScaleY) && Math.abs(rootScaleY) > 1e-6 ? Math.abs(rootScaleY) : 1;
  // The historical clearance was local: an enlarged imported set lifted the
  // lamp several metres above its fire. New looks express it in world units.
  const minimum = amount === 0 ? FLAME_POINT_LIGHT_MIN_LOCAL_Y
    : FLAME_POINT_LIGHT_MIN_LOCAL_Y * (1 - amount) + FLAME_POINT_LIGHT_MIN_LOCAL_Y / scale * amount;
  if (!Number.isFinite(localCenterY)) return minimum;
  return Math.max(minimum, localCenterY);
}
