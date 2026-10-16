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

export function flamePointLightLocalY(localCenterY: number): number {
  if (!Number.isFinite(localCenterY)) return FLAME_POINT_LIGHT_MIN_LOCAL_Y;
  return Math.max(FLAME_POINT_LIGHT_MIN_LOCAL_Y, localCenterY);
}
