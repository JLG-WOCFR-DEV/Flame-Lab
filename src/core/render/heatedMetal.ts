import {
  Fn, cos, instanceIndex, int, ivec2, mix, normalWorld, positionGeometry, positionWorld, select, sin,
  smoothstep, texture, texture3D, textureLoad, textureStore, uint, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { PaddleMotion } from '../paddleMotion.ts';
import { HalfFloatType, LinearFilter, StorageTexture, Vector3, type WebGPURenderer, type MeshStandardNodeMaterial } from 'three/webgpu';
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

/** Seconds of simulated time to cover 1 - exp(-1) of the temperature difference. */
const WARM_SECONDS = 1.5;
const COOL_SECONDS = 5;

export function stepMetalHeat(previous: number, target: number, dt: number): number {
  const seconds = target > previous ? WARM_SECONDS : COOL_SECONDS;
  return previous + (target - previous) * -Math.expm1(-dt / seconds);
}

/** A small thermal field in blade-local XZ. Moving the tool carries its hot spots with it. */
export function createPaddleHeat(material: MeshStandardNodeMaterial, solver: FlameSolver,
  renderer: WebGPURenderer, pose: PaddleMotion, dt: number) {
  const width = 24, depth = 16;
  const field = new StorageTexture(width, depth);
  field.type = HalfFloatType;
  field.minFilter = field.magFilter = LinearFilter;
  const scratch = new StorageTexture(width, depth);
  scratch.type = HalfFloatType;
  const center = uniform(new Vector3());
  const angle = uniform(0);
  const { min, size } = solver.bounds;
  const origin = vec3(min.x, min.y, min.z), extent = vec3(size.x, size.y, size.z);
  const [hx, hy, hz] = pose.halfSize;
  const face = hy + 2 * solver.grid.cellSize;
  const cell = () => ivec2(int(instanceIndex.mod(width)), int(instanceIndex.div(uint(width))));
  const integrate = Fn(() => {
    const at = cell();
    const plane = vec2(at).add(0.5).div(vec2(width, depth)).mul(2).sub(1);
    const x = plane.x.mul(hx), z = plane.y.mul(hz);
    const middle = center.add(vec3(x.mul(cos(angle)), x.mul(sin(angle)), z));
    const normal = vec3(sin(angle).negate(), cos(angle), 0).mul(face);
    const gas = (side: number) => texture3D(solver.scalars,
      middle.add(normal.mul(side)).sub(origin).div(extent).clamp(0, 1), 0).y;
    const target = smoothstep(0.1, 1.25, gas(1).max(gas(-1)));
    const previous = textureLoad(field, at).r;
    const gain = select(target.greaterThan(previous), stepMetalHeat(0, 1, dt), 1 - stepMetalHeat(1, 0, dt));
    textureStore(scratch, at, vec4(mix(previous, target, gain), 0, 0, 1)).toWriteOnly();
  })().compute(width * depth).setName('palette/chauffe');
  const publish = Fn(() => {
    textureStore(field, cell(), textureLoad(scratch, cell())).toWriteOnly();
  })().compute(width * depth);
  const clear = Fn(() => { textureStore(field, cell(), vec4(0)).toWriteOnly(); })().compute(width * depth);
  const uv = positionGeometry.xz.div(vec2(2 * hx, 2 * hz)).add(0.5);
  const heat = texture(field, uv).r;
  material.emissiveNode = vec3(heat.mul(2.5), heat.pow(3).mul(0.43), heat.pow(5).mul(0.035));
  const passes = [integrate, publish];
  return {
    field,
    step() {
      center.value.set(...pose.center);
      angle.value = pose.angle;
      renderer.compute(passes);
    },
    reset() { renderer.compute(clear); },
    dispose() {
      integrate.dispose();
      publish.dispose();
      clear.dispose();
      field.dispose();
      scratch.dispose();
    },
  };
}
