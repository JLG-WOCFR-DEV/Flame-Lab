/**
 * C126 heat haze: the deviation of the view rays by the hot air, from the
 * simulated heat. One small fragment pass (HAZE_RESOLUTION_SCALE of the drawing
 * buffer per axis, RGBA16F), drawn only while the haze is in the composition:
 *
 *   RG  ∫ ∇⊥ν ds on the camera's right and up axes, faded at the contact of the
 *       opaque scene (the march stops at the scene depth)
 *   B   Σ |∇⊥ν| ds · view depth      A   Σ |∇⊥ν| ds      (B / A: mean depth of the haze)
 *
 * No jitter, no history, no storage texture, no readback: the same field gives
 * the same deviation. Per-axis choices use step()/mix(), never a select() on a
 * vector condition (one choice for the three axes in this TSL, journal C125).
 *
 * CPU mirror: heatHaze.ts (hazeMarch). The composition that reads this target
 * lives in FlameVolumeRenderer.ts (mirror: hazeLookup).
 */
import * as THREE from 'three/webgpu';
import { Fn, If, Loop, cameraPosition, dot, float, int, length, max, min, mix, pass, positionWorld, step, texture3D, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import { HAZE_AMBIENT, HAZE_CONTACT_CELLS, HAZE_RESOLUTION_SCALE, HAZE_STENCIL_CELLS, HAZE_STEPS } from './heatHaze.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

/** Name of the haze scene: the benches recognise its render pass by it. */
export const HEAT_HAZE_PASS_NAME = 'core/heat-haze';

export interface HeatHazeFieldOptions {
  solver: FlameSolver;
  camera: THREE.PerspectiveCamera;
  /** View z of the opaque scene at the current fragment (the node the raymarch clips its rays with). */
  sceneViewZ: Node;
  /** Shared with the raymarch: the box and the camera's forward axis. */
  uniforms: { boxMin: Node; boxSize: Node; cameraForward: Node };
}

export class HeatHazeField {
  /** The box alone, drawn by `pass`. */
  readonly scene = new THREE.Scene();
  readonly pass: THREE.PassNode;
  /** Bench only: 1 writes (scene distance, entry, exit, cosine) instead of the deviation. */
  readonly debug = uniform(0);
  /** Depth of the contact fade (m): HAZE_CONTACT_CELLS fine cells. */
  readonly contact: number;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraRight = uniform(new THREE.Vector3(1, 0, 0));
  private readonly cameraUp = uniform(new THREE.Vector3(0, 1, 0));
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicNodeMaterial;
  private disposed = false;

  constructor(options: HeatHazeFieldOptions) {
    const { solver, uniforms: u } = options;
    this.camera = options.camera;
    const cell = solver.grid.cellSize;
    this.contact = HAZE_CONTACT_CELLS * cell;
    const reach = HAZE_STENCIL_CELLS * cell;

    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: false, depthWrite: false, depthTest: false });
    material.name = HEAT_HAZE_PASS_NAME;
    // Raw signed values: nothing is blended, tone mapped or fogged.
    material.blending = THREE.NoBlending;
    material.fog = false;
    material.toneMapped = false;
    material.fragmentNode = Fn(() => {
      const origin = cameraPosition;
      const direction = positionWorld.sub(cameraPosition).normalize();
      // A component near zero takes 1e-6 (mirror: hazeBoxSpan); per axis, by step and mix.
      const tiny: Node = float(1).sub((step as Node)(vec3(1e-6), direction.abs()));
      const inv = vec3(1).div(mix(direction, vec3(1e-6), tiny));
      const t0 = u.boxMin.sub(origin).mul(inv);
      const t1 = u.boxMin.add(u.boxSize).sub(origin).mul(inv);
      const near: Node = min(t0, t1);
      const far: Node = max(t0, t1);
      const tNear = max(near.x, max(near.y, near.z)).max(0);
      const tBox = min(far.x, min(far.y, far.z));
      const cosine: Node = dot(direction, u.cameraForward);
      const tScene = options.sceneViewZ.negate().div(max(cosine, 1e-4));
      const tFar = min(tBox, tScene);
      const ds = tFar.sub(tNear).max(0).div(HAZE_STEPS);
      const right = this.cameraRight.mul(reach).div(u.boxSize);
      const up = this.cameraUp.mul(reach).div(u.boxSize);
      // ν = 1 − T₀/T of the filtered heat (mirror: hazeIndex).
      const index = (uvw: Node): Node => {
        const heat = texture3D(solver.scalars, uvw, 0).y.max(0);
        return heat.div(heat.add(HAZE_AMBIENT));
      };
      const sum: Node = vec4(0).toVar();
      Loop({ start: int(0), end: int(HAZE_STEPS), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        const t = tNear.add(ds.mul(float(i).add(0.5)));
        const uvw = origin.add(direction.mul(t)).sub(u.boxMin).div(u.boxSize);
        const gx = index(uvw.add(right)).sub(index(uvw.sub(right))).div(2 * reach);
        const gy = index(uvw.add(up)).sub(index(uvw.sub(up))).div(2 * reach);
        // Contact fade (mirror: hazeContactWeight): the gas at the surface does not displace it.
        const weight: Node = tScene.sub(t).div(this.contact).clamp(0, 1).mul(ds);
        const magnitude: Node = length(vec2(gx, gy)).mul(weight);
        sum.addAssign(vec4(gx.mul(weight), gy.mul(weight), magnitude.mul(t).mul(cosine), magnitude));
      });
      If(this.debug.greaterThan(0.5), () => { sum.assign(vec4(tScene, tNear, tBox, cosine)); });
      return sum;
    })();
    this.material = material;

    const bounds = solver.bounds;
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(bounds.size.x, bounds.size.y, bounds.size.z), material);
    this.mesh.position.copy(bounds.min).addScaledVector(bounds.size, 0.5);
    this.mesh.frustumCulled = false;
    this.scene.name = HEAT_HAZE_PASS_NAME;
    this.scene.add(this.mesh);

    this.pass = pass(this.scene, this.camera, { depthBuffer: false } as Node);
    this.pass.setResolutionScale(HAZE_RESOLUTION_SCALE);
  }

  /** The deviation target, read at the default screen coordinate. */
  get texture(): Node { return this.pass.getTextureNode(); }

  /**
   * Suspended, the pass draws nothing (its target is cleared: no deviation) and keeps its
   * place in the composition, so suspending and resuming compile no shader.
   */
  set drawn(value: boolean) { this.mesh.visible = value; }
  get drawn(): boolean { return this.mesh.visible; }

  /** Camera axes of this image; call before the pipeline renders. */
  sync(): void {
    const e = this.camera.matrixWorld.elements;
    this.cameraRight.value.set(e[0], e[1], e[2]).normalize();
    this.cameraUp.value.set(e[4], e[5], e[6]).normalize();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.pass.dispose();
  }
}
