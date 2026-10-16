import { float, floor, ivec3, vec3 } from 'three/tsl';
import { loadFlameTexel } from './volumeFlameOps';
import type { TslNode } from './volumeEngineHost';

/** R32F is not core-filterable: 27 bounded explicit loads, versus eight for linear. */
export function sampleFlameQuadratic(host: { gridX: number; gridY: number; gridZ: number },
  field: TslNode, uvw: TslNode): TslNode {
  const grid = vec3(host.gridX, host.gridY, host.gridZ);
  const p = uvw.mul(grid).sub(0.5).clamp(vec3(0), grid.sub(1));
  const center = floor(p.add(0.5));
  const d = p.sub(center);
  const weights = [vec3(0.5).sub(d).pow(2).mul(0.5), vec3(0.75).sub(d.mul(d)),
    vec3(0.5).add(d).pow(2).mul(0.5)];
  const value = float(0).toVar();
  for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    const coord = ivec3(center.add(vec3(x - 1, y - 1, z - 1)).clamp(vec3(0), grid.sub(1)));
    value.addAssign(loadFlameTexel(field, coord).r.mul(weights[x].x).mul(weights[y].y).mul(weights[z].z));
  }
  return value.clamp(0, 1);
}
