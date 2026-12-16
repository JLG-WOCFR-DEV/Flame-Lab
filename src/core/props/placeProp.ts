import * as THREE from 'three/webgpu';
import type { SolidShape } from '../sim/solids.ts';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Pose of a capsule prop: centred between its ends, +Y along the axis. A C55
 * model is a unit log (radius 1, half-length 1 on +Y) scaled so its sawn ends
 * stay inside the capsule caps, rolled by an angle derived from the endpoints.
 * Shared by the drawn mesh (FlameCore) and the aim (surfacePick) so both see
 * the same surface. Returns the axis length.
 */
export function placeCapsuleProp(object: THREE.Object3D, solid: SolidShape, modelled: boolean): number {
  const a = new THREE.Vector3(...solid.a);
  const b = new THREE.Vector3(...solid.b);
  const length = a.distanceTo(b);
  object.position.copy(a).add(b).multiplyScalar(0.5);
  if (length > 1e-6) object.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  if (modelled) {
    object.scale.set(solid.radius, (length + solid.radius) / 2, solid.radius);
    object.rotateY((a.x * 13.7 + a.z * 7.3 + b.y * 3.1) % (2 * Math.PI));
  }
  return length;
}
