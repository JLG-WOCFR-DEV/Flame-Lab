import * as THREE from 'three/webgpu';
import type { Vec3 } from './sim/emitters.ts';
import type { GridSpec } from './sim/gridSpec.ts';
import { clampPaddleTarget, createPaddleMotion, PADDLE_HALF_SIZE, stepPaddle, type MutableVec3 } from './paddleMotion.ts';

export function createPaddleMesh(halfSize: Vec3, handleMaterial = new THREE.MeshStandardNodeMaterial({
  color: 0x504646, roughness: 0.65, metalness: 0.2,
})) {
  const paddle = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(2 * halfSize[0], 2 * halfSize[1], 2 * halfSize[2]),
    new THREE.MeshStandardNodeMaterial({ color: 0xb0b1b5, metalness: 0.25, roughness: 0.4 }));
  const scale = halfSize[0] / PADDLE_HALF_SIZE[0];
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022 * scale, 0.022 * scale, 0.62 * scale, 12), handleMaterial);
  handle.rotation.z = Math.PI / 2;
  handle.position.x = 0.61 * scale;
  // Only the blade occupies cells. Both pieces can be grabbed.
  paddle.add(blade, handle);
  paddle.name = 'palette';
  return paddle;
}

export interface PaddlePose {
  readonly center: Vec3;
  readonly angle: number;
  readonly target: Vec3;
  readonly targetAngle: number;
}

/** The CPU pose is shared by the scene mesh and C74's analytic wall at each fixed step. */
export class ScenePaddle {
  readonly mesh: ReturnType<typeof createPaddleMesh>;
  private readonly motion = createPaddleMotion();
  private readonly cellSize: number;
  private disposed = false;
  readonly depthLimit: number;

  constructor(grid: GridSpec, pose?: PaddlePose) {
    this.cellSize = grid.cellSize;
    const [width, height, depth] = grid.worldSize;
    // Scale C74 to the studio's differently sized domains, including Bougie.
    const scale = Math.min(height / 2.4, width / 1.65, depth / 1.25);
    const halfSize: MutableVec3 = [PADDLE_HALF_SIZE[0] * scale,
      Math.max(this.cellSize, PADDLE_HALF_SIZE[1] * scale), PADDLE_HALF_SIZE[2] * scale];
    this.motion.halfSize = halfSize;
    const radius = Math.hypot(halfSize[0], halfSize[1]);
    const x = width / 2 - radius, z = depth / 2 - halfSize[2];
    this.depthLimit = z;
    this.motion.limits = { min: [-x, Math.max(radius, height * 0.24), -z], max: [x, height - radius, z] };
    this.setTarget(pose?.center ?? [x * 0.58, height * 0.32, 0], pose?.angle ?? 0);
    this.motion.center = [...this.motion.target];
    this.motion.angle = this.motion.targetAngle;
    if (pose) this.setTarget(pose.target, pose.targetAngle);
    this.mesh = createPaddleMesh(halfSize);
    this.syncMesh();
  }

  get body() { return this.motion; }
  get pose(): PaddlePose {
    return { center: [...this.motion.center], angle: this.motion.angle,
      target: [...this.motion.target], targetAngle: this.motion.targetAngle };
  }
  get target(): Vec3 { return this.motion.target; }
  get targetAngle(): number { return this.motion.targetAngle; }

  setTarget(point: Vec3, angle = this.targetAngle): void {
    if (!point.every(Number.isFinite) || !Number.isFinite(angle)) throw new RangeError('Cible de palette non finie.');
    this.motion.target = [...point];
    this.motion.targetAngle = angle;
    clampPaddleTarget(this.motion);
  }

  step(dt: number) {
    const body = stepPaddle(this.motion, dt, this.cellSize);
    this.syncMesh();
    return body;
  }

  private syncMesh(): void {
    this.mesh.position.set(...this.motion.center);
    this.mesh.rotation.z = this.motion.angle;
    this.mesh.updateMatrixWorld(true);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    for (const piece of this.mesh.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      piece.geometry.dispose();
      piece.material.dispose();
    }
  }
}
