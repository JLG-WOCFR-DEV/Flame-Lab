import { float, length, max, smoothstep, vec3 } from 'three/tsl';
import type { TslNode } from './engine/volumeEngineHost';

/** Historical expression, including its downward column. Missing setting keeps it. */
export function legacySurfaceSeedFalloffNode(local: TslNode, radius: TslNode, halfHeight: TslNode): TslNode {
  const radial = length(vec3(local.x, float(0), local.z)).div(radius);
  const vertical = local.y.div(halfHeight.mul(1.65));
  const ellipsoid = length(vec3(radial, vertical.mul(0.9), float(0)));
  const shell = float(1).sub(smoothstep(float(0.35), float(1.05), ellipsoid));
  const disk = float(1).sub(smoothstep(radius.mul(0.3), radius.mul(1.1),
    length(vec3(local.x, float(0), local.z)))).mul(
    float(1).sub(smoothstep(float(0), halfHeight.mul(0.55), local.y)));
  return max(shell, disk.mul(0.85));
}

/** Prescribed VFX for a horizontal wick. Exactly zero below one grid cell. */
export function upwardDiscSeedFalloffNode(offset: TslNode, radius: TslNode, cellHeight: TslNode): TslNode {
  const radial = float(1).sub(smoothstep(radius.mul(.3), radius.mul(1.1),
    length(vec3(offset.x, float(0), offset.z))));
  const vertical = smoothstep(cellHeight.max(.0001).negate(), float(0), offset.y)
    .mul(float(1).sub(smoothstep(float(0), radius.mul(2.2), offset.y)));
  return radial.mul(vertical);
}
