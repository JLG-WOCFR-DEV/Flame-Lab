/**
 * C203: look of a house of logs that burns on its own wood (« Cabane »): bark, sawn ends, charcoal and
 * ash of the hearth (logSurface.ts), water that darkens the walls, a stone base. The logs of one collapse
 * group are one mesh and one material: their frames travel on the vertices. No CPU work per frame.
 */
import * as THREE from 'three/webgpu';
import { float, floor, ivec3, mix, mx_noise_float, positionWorld, select, smoothstep, texture3D, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FlamePreset } from '../presets.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import type { SolidShape } from '../sim/solids.ts';
import { logFrame } from '../sim/woodWetness.ts';
import { createBarkTexture } from './barkTexture.ts';
import { applyFall, type LogFall } from './collapseMotion.ts';
import { createLogSurfaceMaterial, setLogAttributes } from './logSurface.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other render files.
type Node = any;

/** Recipes drawn this way: burning logs that hold each other up. */
export const hasCabinLook = (preset: Pick<FlamePreset, 'collapse' | 'solidFuel'>): boolean => Boolean(preset.collapse?.length && preset.solidFuel);

/** One log, in world space: a trunk with sawn ends, slightly uneven, inside the capsule the solver knows. */
export function logGeometry(solid: SolidShape, seed: number): THREE.BufferGeometry {
  const frame = logFrame(solid), geometry = new THREE.CylinderGeometry(1, 1, 2, 20, 8), p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i += 1) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), angle = Math.atan2(z, x);
    const swell = frame.radius * (1.02 + 0.035 * Math.sin(y * 4.1 + seed * 2.3) + 0.02 * Math.sin(angle * 3 + y * 6 + seed));
    const along = y * frame.half, c1 = x * swell, c2 = z * swell;
    // (axis, e1, e2) is right-handed: x → e1, y → axis, z → −e2 keeps the faces outside.
    p.setXYZ(i, ...([0, 1, 2].map((k) => frame.mid[k] + frame.axis[k] * along + frame.e1[k] * c1 - frame.e2[k] * c2) as [number, number, number]));
  }
  geometry.computeVertexNormals();
  setLogAttributes(geometry, frame, seed);
  geometry.deleteAttribute('uv');
  return geometry;
}

export class CabinLook {
  readonly group = new THREE.Group();
  private readonly bark = createBarkTexture();
  private readonly owned: { dispose(): void }[] = [this.bark];

  constructor(preset: FlamePreset, solver: FlameSolver) {
    this.group.name = 'core/cabin';
    const groups = preset.collapse ?? [], view = solver.collapseView!;
    const logs = preset.solids.filter((solid) => solid.combustible && solid.shape === 'capsule');
    const groupOf = (solid: SolidShape) => groups.findIndex((group) => solid.tag !== undefined && group.members.includes(solid.tag));
    const seeds = new Map(logs.map((log, i) => [log, i + 1]));
    const add = (solids: readonly SolidShape[], name: string, fall?: LogFall) => {
      if (solids.length === 0) return;
      const parts = solids.map((solid, i) => logGeometry(solid, seeds.get(solid) ?? 100 + i)), geometry = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      const material = this.material(solver);
      if (fall) applyFall(material, view, fall);
      this.mesh(geometry, material, name);
    };
    add(logs.filter((log) => groupOf(log) < 0), 'walls');
    groups.forEach((group, index) => {
      add(logs.filter((log) => groupOf(log) === index), group.id, { kind: 'member', index, group });
      add(group.debris, `${group.id}-debris`, { kind: 'debris', index, group });
    });
    for (const prop of preset.props) {
      if (prop.solid.combustible || prop.solid.shape !== 'box') continue;
      const { a, b } = prop.solid;
      this.mesh(new THREE.BoxGeometry(b[0] * 2, b[1] * 2, b[2] * 2), this.stone(prop.color), 'base').position.set(...a);
    }
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `core/cabin-${name}`;
    this.group.add(mesh);
    this.owned.push(geometry, material);
    return mesh;
  }

  private material(solver: FlameSolver): THREE.MeshStandardNodeMaterial {
    const material = createLogSurfaceMaterial({
      noise: solver.noise, bark: this.bark, cellSize: solver.grid.cellSize, min: solver.bounds.min, wood: solver.woodField!, woodLoad: solver.woodLoadNode,
      time: solver.uniforms.time, frame: null, seed: 3, erosion: solver.collapseView!.erosionThreshold,
      ...(solver.wallWater ? { wetness: (rest: Node) => waterAt(solver, rest) } : {}),
    });
    // Where a log has burnt through, its far side shows from inside.
    material.side = THREE.DoubleSide;
    return material;
  }

  private stone(color: string): THREE.MeshStandardNodeMaterial {
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
    const p = positionWorld as Node, grain: Node = mx_noise_float(p.mul(34)), patch: Node = mx_noise_float(p.mul(7));
    material.colorNode = vec3(...new THREE.Color(color).toArray() as [number, number, number]).mul(mix(float(0.45), float(1.15), smoothstep(-0.5, 0.6, grain.mul(0.5).add(patch))));
    return material;
  }

  /** Idempotent. */
  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    for (const item of this.owned.splice(0)) item.dispose();
  }
}

/** Water in the wall at a rest position: between cells, over the wood cells only. */
function waterAt(solver: FlameSolver, rest: Node): Node {
  const { min } = solver.bounds, h = solver.grid.cellSize, field = solver.woodField!, last = vec3(field.dims[0] - 1, field.dims[1] - 1, field.dims[2] - 1);
  const u = rest.sub(vec3(min.x, min.y, min.z)).div(h).sub(vec3(...field.offset)).sub(0.5), base = floor(u), f = u.sub(base);
  let sum: Node = float(0), weight: Node = float(0);
  for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]) {
    const cell = ivec3(base.add(vec3(dx, dy, dz)).clamp(vec3(0), last));
    const w = (dx ? f.x : f.x.oneMinus()).mul(dy ? f.y : f.y.oneMinus()).mul(dz ? f.z : f.z.oneMinus())
      .mul(select((texture3D(field.init) as Node).load(cell).level(float(0)).r.greaterThan(0.5), float(1), float(0)));
    sum = sum.add((texture3D(solver.wallWater!) as Node).load(cell).level(float(0)).r.mul(w)); weight = weight.add(w);
  }
  return sum.div(weight.max(1e-4)).clamp(0, 1);
}
