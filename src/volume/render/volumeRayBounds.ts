import type { TslNode } from '../engine/volumeEngineHost';

/** World-unit tolerance for an axis parallel to the segment. No reciprocal of zero. */
export const VOLUME_RAY_PARALLEL_EPSILON = 1e-6;
export const VOLUME_RAY_BOUNDS_METHOD = 'domain-slab-segment-v1';

export interface RayBoundsNodeOps {
  float(value: number): TslNode;
  If(condition: TslNode, body: () => void): { Else(body: () => void): unknown };
}

export const OPAQUE_RAY_DEPTH_METHOD = 'camera-forward-opaque-segment-v1';

/** Perspective view Z varies linearly along a world-space ray segment. */
export function opaqueRaySegmentFraction(
  startViewZ: TslNode,
  endViewZ: TslNode,
  opaqueViewZ: TslNode,
  ops: RayBoundsNodeOps,
): TslNode {
  const fraction = ops.float(1).toVar();
  const delta = endViewZ.sub(startViewZ);
  ops.If(delta.abs().greaterThan(VOLUME_RAY_PARALLEL_EPSILON), () => {
    fraction.assign(opaqueViewZ.sub(startViewZ).div(delta).max(0).min(1));
  });
  return fraction;
}

/**
 * Build the slab intersection for start + t * delta, 0 <= t <= 1.
 * Scalar node operations are injected so edge cases exercise this exact
 * construction recipe without a GPU. They do not certify shader compilation.
 * Misses return entry == exit; their world length and integrated light are zero.
 */
export function clipVolumeRaySegment(
  start: TslNode,
  delta: TslNode,
  lower: TslNode,
  upper: TslNode,
  ops: RayBoundsNodeOps,
): { entry: TslNode; exit: TslNode } {
  const entry = ops.float(0).toVar();
  const exit = ops.float(1).toVar();
  for (const axis of ['x', 'y', 'z'] as const) {
    ops.If(delta[axis].abs().lessThan(VOLUME_RAY_PARALLEL_EPSILON), () => {
      ops.If(start[axis].lessThan(lower[axis]).or(start[axis].greaterThan(upper[axis])), () => {
        entry.assign(1);
        exit.assign(0);
      });
    }).Else(() => {
      const near = lower[axis].sub(start[axis]).div(delta[axis]);
      const far = upper[axis].sub(start[axis]).div(delta[axis]);
      entry.assign(entry.max(near.min(far)));
      exit.assign(exit.min(near.max(far)));
    });
  }
  entry.assign(entry.max(0).min(1));
  exit.assign(exit.max(entry).min(1));
  return { entry, exit };
}
