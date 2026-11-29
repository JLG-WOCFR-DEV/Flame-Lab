import { normalWorld, positionWorld, smoothstep, texture3D, vec3 } from 'three/tsl';
import type { MeshStandardNodeMaterial } from 'three/webgpu';
import type { FlameSolver } from '../sim/FlameSolver.ts';

/** Solid cells contain no gas. Sample the fluid just outside either face of the sheet. */
export function bindHeatedMetal(material: MeshStandardNodeMaterial, solver: FlameSolver) {
  const { min, size } = solver.bounds;
  const extent = vec3(size.x, size.y, size.z);
  const uv = positionWorld.sub(vec3(min.x, min.y, min.z)).div(extent);
  const offset = normalWorld.mul(2 * solver.grid.cellSize).div(extent);
  const front = texture3D(solver.scalars, uv.add(offset).clamp(0, 1), 0).y;
  const back = texture3D(solver.scalars, uv.sub(offset).clamp(0, 1), 0).y;
  const heat = smoothstep(0.10, 1.25, front.max(back));
  material.emissiveNode = vec3(heat.mul(2.5), heat.pow(3).mul(0.43), heat.pow(5).mul(0.035));
}
