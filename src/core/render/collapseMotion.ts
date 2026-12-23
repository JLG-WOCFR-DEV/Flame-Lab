/**
 * C53: how the logs of a collapse group move, in the vertex shader (mirror: collapse.ts fallProgress).
 * Members rotate and drop for COLLAPSE_FALL_SECONDS, then vanish; debris appears at the end of the fall.
 * No CPU work per frame: the flags and the times of the falls are read where the GPU wrote them.
 */
import type * as THREE from 'three/webgpu';
import { cos, cross, float, ivec3, modelWorldMatrix, modelWorldMatrixInverse, positionGeometry, select, sin, texture3D, vec3, vec4 } from 'three/tsl';
import type { CollapseView } from '../sim/FlameSolver.ts';
import { COLLAPSE_FALL_SECONDS, type CollapseGroup } from '../sim/collapse.ts';

/** How a log takes part in a collapse group. */
export interface LogFall {
  readonly kind: 'member' | 'debris';
  readonly index: number;
  readonly group: CollapseGroup;
}

export function applyFall(material: THREE.MeshStandardNodeMaterial, view: CollapseView, fall: LogFall): void {
  const restWorld = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz;
  const state = texture3D(view.state).load(ivec3(fall.index, 0, 0)).level(float(0));
  const fallen = state.x.greaterThan(0.5);
  const t = view.time.sub(state.y).div(COLLAPSE_FALL_SECONDS).clamp(0, 1);
  const done = fallen.and(t.greaterThanEqual(1));
  if (fall.kind === 'debris') {
    material.positionNode = select(done, positionGeometry, vec3(0));
    return;
  }
  // collapse.ts fallProgress: quadratic rotation around the pivot axis plus a drop.
  const { pivot, axis, angle, drop } = fall.group;
  const length = Math.hypot(...axis) || 1;
  const k = vec3(axis[0] / length, axis[1] / length, axis[2] / length);
  const progress = t.mul(t);
  const theta = progress.mul(angle);
  const v = restWorld.sub(vec3(...pivot));
  const rotated = v.mul(cos(theta)).add(cross(k, v).mul(sin(theta))).add(k.mul(k.dot(v)).mul(float(1).sub(cos(theta))))
    .add(vec3(...pivot)).sub(vec3(0, progress.mul(drop), 0));
  const moved = modelWorldMatrixInverse.mul(vec4(select(fallen, rotated, restWorld), 1)).xyz;
  material.positionNode = select(done, vec3(0), moved);
}
