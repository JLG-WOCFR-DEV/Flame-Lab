import * as THREE from 'three/webgpu';
import { BUCHE, type PropModel } from '../props/buche.ts';
import { placeCapsuleProp } from '../props/placeProp.ts';
import type { Vec3 } from '../sim/emitters.ts';
import type { SolidShape } from '../sim/solids.ts';

/**
 * C170.1: what lies under the pointer, on the drawn geometry. CPU only: the
 * same meshes as the props (C55 log model and its pose, placeProp.ts), never
 * rendered, plus the floor of the domain. Three.js culls each mesh by its
 * bounding sphere before testing triangles. No GPU access, no readback.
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
  /** Brush radius at the impact (tools.ts, from the domain height). */
  readonly radius: number;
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
  private readonly raycaster = new THREE.Raycaster();
  private readonly ray = { origin: new THREE.Vector3(), direction: new THREE.Vector3() };
  private readonly normalMatrix = new THREE.Matrix3();
  private readonly floor: PickFloor | null;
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
  }

  /** First surface along a ray (direction need not be unit), or null. */
  pick(origin: Vec3, direction: Vec3, far = Infinity): SurfacePick | null {
    const { raycaster, ray } = this;
    ray.origin.set(...origin);
    ray.direction.set(...direction).normalize();
    raycaster.set(ray.origin, ray.direction);
    raycaster.far = far;
    const hit = raycaster.intersectObjects(this.root.children, false)[0];
    let best: SurfacePick | null = null;
    if (hit?.face) {
      const mesh = hit.object as THREE.Mesh;
      const normal = this.normalMatrix.getNormalMatrix(mesh.matrixWorld).clone();
      const n = hit.face.normal.clone().applyMatrix3(normal).normalize();
      if (n.dot(ray.direction) > 0) n.negate();
      const local = mesh.worldToLocal(hit.point.clone());
      best = { id: mesh.userData.id, kind: mesh.userData.kind, point: [hit.point.x, hit.point.y, hit.point.z],
        local: [local.x, local.y, local.z], normal: [n.x, n.y, n.z], distance: hit.distance, revision: this.revision };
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
