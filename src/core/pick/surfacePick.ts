import * as THREE from 'three/webgpu';
import { BUCHE, type PropModel } from '../props/buche.ts';
import { placeCapsuleProp } from '../props/placeProp.ts';
import { TriangleTree } from './triangleTree.ts';
import type { Vec3 } from '../sim/emitters.ts';
import type { SolidShape } from '../sim/solids.ts';
import type { PourPlan } from './pourPath.ts';

/**
 * C170.1: what lies under the pointer, on the drawn geometry. CPU only: the
 * same meshes as the props (C55 log model and its pose, placeProp.ts), never
 * rendered, plus the floor of the domain. Rays go through a triangle tree per
 * geometry (triangleTree.ts, front faces like Three.js). No GPU access, no readback.
 *
 * `bois` receives water and burns, `obstacle` is any other solid prop (it
 * receives water and blocks it), `sol` is the floor inside the domain. A ray
 * that meets nothing inside the domain returns null: the water is not folded
 * back onto the grid boundary.
 */
export type SurfaceKind = 'bois' | 'obstacle' | 'sol';

export interface SurfacePick {
  /** Stable identity: `piece-<index of the prop>` or `sol`. */
  readonly id: string;
  readonly kind: SurfaceKind;
  /** World point on the drawn surface. */
  readonly point: Vec3;
  /** Same point in the object's own frame (unit model for a C55 log, world for the floor). */
  readonly local: Vec3;
  /** World normal facing the ray (non-uniform scales use the normal matrix). */
  readonly normal: Vec3;
  /** Positive distance along the ray. */
  readonly distance: number;
  /** Revision of the scene the pick was made in; a rebuild invalidates older picks. */
  readonly revision: number;
}

/** Water aim: the surface under the pointer and where a pour from above lands first. */
export interface WaterAim {
  readonly aim: SurfacePick;
  readonly impact: SurfacePick;
  /** The pour meets another object before the aimed one. */
  readonly blocked: boolean;
  /** C214: the pointer was on the flames: the wood right under them is aimed at, not the point under the pointer. */
  readonly throughFlames?: boolean;
  /** Brush radius at the impact (tools.ts, from the domain height). */
  readonly radius: number;
  /** C170.3: the arc from the spout to the impact; absent with the vertical pour of C170. */
  readonly plan?: PourPlan;
}

export interface PickProp {
  readonly solid: SolidShape;
  readonly model?: 'buche';
}

export interface PickFloor {
  readonly y: number;
  readonly min: Vec3;
  readonly max: Vec3;
}

const models: Record<'buche', () => PropModel> = { buche: () => BUCHE };

export class SurfacePicker {
  private readonly root = new THREE.Group();
  private readonly owned: THREE.BufferGeometry[] = [];
  private readonly material = new THREE.MeshBasicMaterial();
  private readonly ray = { origin: new THREE.Vector3(), direction: new THREE.Vector3() };
  /** C170.3: per mesh, its triangle tree (shared by geometry), inverse world matrix and normal matrix. */
  private readonly trees: TriangleTree[] = [];
  private readonly inverses: THREE.Matrix4[] = [];
  private readonly normals: THREE.Matrix3[] = [];
  private readonly localOrigin = new THREE.Vector3();
  private readonly localDirection = new THREE.Vector3();
  private readonly inverse3 = new THREE.Matrix3();
  private readonly floor: PickFloor | null;
  /** C214: bounds of the wood, for a pointer on the flames above it. */
  private readonly wood = new THREE.Box3();
  readonly revision: number;

  constructor(props: readonly PickProp[], floor: PickFloor | null, revision: number) {
    this.floor = floor;
    this.revision = revision;
    const shared = new Map<string, THREE.BufferGeometry>();
    props.forEach((prop, index) => {
      const { solid } = prop;
      let geometry: THREE.BufferGeometry;
      if (solid.shape === 'capsule') {
        const length = Math.hypot(solid.b[0] - solid.a[0], solid.b[1] - solid.a[1], solid.b[2] - solid.a[2]);
        if (prop.model) {
          geometry = shared.get(prop.model) ?? modelGeometry(models[prop.model]());
          shared.set(prop.model, geometry);
        } else this.owned.push(geometry = new THREE.CapsuleGeometry(solid.radius, length, 8, 24));
      } else if (solid.shape === 'sphere') this.owned.push(geometry = new THREE.SphereGeometry(solid.radius, 24, 16));
      else this.owned.push(geometry = new THREE.BoxGeometry(solid.b[0] * 2, solid.b[1] * 2, solid.b[2] * 2));
      const mesh = new THREE.Mesh(geometry, this.material);
      if (solid.shape === 'capsule') placeCapsuleProp(mesh, solid, Boolean(prop.model));
      else mesh.position.set(...solid.a);
      mesh.userData = { id: `piece-${index}`, kind: prop.model === 'buche' || solid.combustible ? 'bois' : 'obstacle' };
      this.root.add(mesh);
    });
    for (const geometry of shared.values()) this.owned.push(geometry);
    this.root.updateMatrixWorld(true);
    const treeOf = new Map<THREE.BufferGeometry, TriangleTree>();
    for (const child of this.root.children) {
      const { geometry, matrixWorld } = child as THREE.Mesh;
      let tree = treeOf.get(geometry);
      if (!tree) treeOf.set(geometry, tree = new TriangleTree(geometry.attributes.position.array, geometry.index?.array ?? null));
      this.trees.push(tree);
      this.inverses.push(matrixWorld.clone().invert());
      this.normals.push(new THREE.Matrix3().getNormalMatrix(matrixWorld));
      if (child.userData.kind === 'bois') this.wood.expandByObject(child);
    }
  }

  /** First surface along a ray (direction need not be unit), or null. */
  pick(origin: Vec3, direction: Vec3, far = Infinity): SurfacePick | null {
    const { ray } = this;
    ray.origin.set(...origin);
    ray.direction.set(...direction).normalize();
    // C170.3: each piece answers from its triangle tree, in its own frame. An affine map
    // keeps the ray parameter, so t stays the world distance along the unit direction.
    let bestT = far, bestIndex = -1, nx = 0, ny = 0, nz = 0;
    const o = this.localOrigin, d = this.localDirection;
    for (let index = 0; index < this.trees.length; index += 1) {
      const inverse = this.inverses[index];
      o.copy(ray.origin).applyMatrix4(inverse);
      d.copy(ray.direction).applyMatrix3(this.inverse3.setFromMatrix4(inverse));
      const hit = this.trees[index].raycast(o.x, o.y, o.z, d.x, d.y, d.z, bestT);
      if (hit) { bestT = hit.t; bestIndex = index; nx = hit.nx; ny = hit.ny; nz = hit.nz; }
    }
    let best: SurfacePick | null = null;
    if (bestIndex >= 0) {
      const mesh = this.root.children[bestIndex] as THREE.Mesh;
      const point = ray.origin.clone().addScaledVector(ray.direction, bestT);
      const n = new THREE.Vector3(nx, ny, nz).applyMatrix3(this.normals[bestIndex]).normalize();
      if (n.dot(ray.direction) > 0) n.negate();
      const local = point.clone().applyMatrix4(this.inverses[bestIndex]);
      best = { id: mesh.userData.id, kind: mesh.userData.kind, point: [point.x, point.y, point.z],
        local: [local.x, local.y, local.z], normal: [n.x, n.y, n.z], distance: bestT, revision: this.revision };
    }
    const floor = this.floor;
    if (floor && ray.direction.y < -1e-9) {
      const t = (floor.y - ray.origin.y) / ray.direction.y;
      const x = ray.origin.x + ray.direction.x * t, z = ray.origin.z + ray.direction.z * t;
      if (t > 0 && t <= far && (!best || t < best.distance) && x >= floor.min[0] && x <= floor.max[0] && z >= floor.min[2] && z <= floor.max[2]) {
        best = { id: 'sol', kind: 'sol', point: [x, floor.y, z], local: [x, floor.y, z], normal: [0, 1, 0], distance: t, revision: this.revision };
      }
    }
    return best;
  }

  /**
   * C214: the wood under the flames a ray goes through, for a ray that meets no surface: its point
   * in the upright plane of the hearth, straight down, slid towards the middle of the wood when it
   * falls in a gap. Null beside the wood or more than `height` above it.
   */
  underFlames(origin: Vec3, direction: Vec3, height: number): SurfacePick | null {
    const { wood } = this, length = Math.hypot(direction[0], direction[2]);
    if (wood.isEmpty() || length < 1e-6) return null;
    const x = (wood.min.x + wood.max.x) / 2, z = (wood.min.z + wood.max.z) / 2;
    const t = ((x - origin[0]) * direction[0] + (z - origin[2]) * direction[2]) / length ** 2;
    const at = [origin[0] + direction[0] * t, origin[1] + direction[1] * t, origin[2] + direction[2] * t];
    if (t <= 0 || at[1] < wood.min.y || at[1] > wood.max.y + height
      || at[0] < wood.min.x || at[0] > wood.max.x || at[2] < wood.min.z || at[2] > wood.max.z) return null;
    for (let step = 0; step <= 8; step += 1) {
      const hit = this.pick([at[0] + (x - at[0]) * step / 8, wood.max.y + 0.01, at[2] + (z - at[2]) * step / 8], [0, -1, 0]);
      if (hit?.kind === 'bois') return hit;
    }
    return null;
  }

  /**
   * Where water poured from `height` above the aim lands: the first surface met
   * going straight down. The aimed point itself when nothing stands above it.
   */
  pour(aim: SurfacePick, height: number, radius: number): WaterAim {
    const origin: Vec3 = [aim.point[0], aim.point[1] + height, aim.point[2]];
    const first = this.pick(origin, [0, -1, 0], height + 1e-3);
    // The aimed surface met again within a millimetre is the aim itself.
    const impact = !first || (first.id === aim.id && Math.abs(first.distance - height) <= 1e-3) ? aim : first;
    return { aim, impact, blocked: impact.id !== aim.id, radius };
  }

  dispose(): void {
    for (const geometry of this.owned) geometry.dispose();
    this.material.dispose();
    this.root.clear();
  }
}

function modelGeometry(model: PropModel): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(model.positions, 3));
  geometry.setIndex([...model.indices]);
  geometry.computeBoundingSphere();
  return geometry;
}
