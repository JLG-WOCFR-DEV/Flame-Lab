import { select, vec3 } from 'three/tsl';
import type { TslNode } from '../engine/volumeEngineHost';

/** Exact homogeneous interval weight, with a protected transparent limit. */
export function homogeneousSegmentWeight(sigma: TslNode, distance: TslNode): TslNode {
  const tau = sigma.mul(distance);
  const tau2 = tau.mul(tau);
  return select(tau.lessThan(0.1),
    vec3(distance).mul(vec3(1).sub(tau.mul(0.5)).add(tau2.div(6))
      .sub(tau2.mul(tau).div(24)).add(tau2.mul(tau2).div(120))),
    vec3(1).sub(tau.negate().exp()).div(sigma.max(0.00000001)));
}
