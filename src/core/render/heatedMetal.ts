import {
  Fn, float, materialOpacity, cos, instanceIndex, int, ivec2, mix, normalWorld, positionGeometry, positionWorld, select, sin,
  uv as spriteUv, smoothstep, texture, texture3D, textureLoad, textureStore, uint, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { FlameBrush } from '../sim/emitters.ts';
import type { PaddleMotion } from '../paddleMotion.ts';
import { Group, Sprite, SpriteNodeMaterial, HalfFloatType, LinearFilter, StorageTexture, Vector3, type WebGPURenderer, type MeshStandardNodeMaterial } from 'three/webgpu';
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

const WATER_COOL_SECONDS = 0.35;
const STEAM_SECONDS = 0.45;

export function stepMetalHeat(previous: number, dryTarget: number, dt: number, wet = 0): number {
  const target = dryTarget * (1 - wet);
  const seconds = target > previous ? WARM_SECONDS : COOL_SECONDS;
  const gain = -Math.expm1(-dt / seconds) * (1 - wet) - Math.expm1(-dt / WATER_COOL_SECONDS) * wet;
  return previous + (target - previous) * gain;
}

/** Explicit 1D diffusion, using insulated ends and a stable convex stencil. */
export function barConductionGain(dt: number) { return Math.min(0.48, 16 * dt); }
export function conductBarCell(left: number, middle: number, right: number, dt: number) {
  return middle + barConductionGain(dt) * (left + right - 2 * middle);
}

/** A small thermal field in blade-local XZ. Moving the tool carries its hot spots with it. */
export function createPaddleHeat(material: MeshStandardNodeMaterial, solver: FlameSolver,
  renderer: WebGPURenderer, pose: PaddleMotion, dt: number, bar = false) {
  const width = 24, depth = bar ? 1 : 16;
  const field = new StorageTexture(width, depth);
  field.type = HalfFloatType;
  field.minFilter = field.magFilter = LinearFilter;
  const scratch = new StorageTexture(width, depth);
  scratch.type = HalfFloatType;
  const center = uniform(new Vector3());
  const angle = uniform(0);
  const jetStart = uniform(new Vector3()), jetEnd = uniform(new Vector3());
  const radiusStart = uniform(0), radiusEnd = uniform(0), flow = uniform(0);
  let steamTail = 0, elapsed = 0;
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
    const dryTarget = smoothstep(0.1, 1.25, gas(1).max(gas(-1)));
    const axis = jetEnd.sub(jetStart);
    const along = middle.sub(jetStart).dot(axis).div(axis.dot(axis).max(1e-8)).clamp(0, 1);
    const distance = middle.sub(jetStart.add(axis.mul(along))).length();
    const reach = mix(radiusStart, radiusEnd, along).add(hy);
    const wet = smoothstep(reach.mul(0.5), reach, distance).oneMinus().mul(flow);
    const old = textureLoad(field, at);
    let previous = old.r;
    if (bar) {
      const left = textureLoad(field, ivec2(int(float(at.x).sub(1).max(0)), at.y)).r;
      const right = textureLoad(field, ivec2(int(float(at.x).add(1).min(width-1)), at.y)).r;
      previous = old.r.add(left.add(right).sub(old.r.mul(2)).mul(barConductionGain(dt)));
    }
    const target = dryTarget.mul(wet.oneMinus());
    const gain = select(target.greaterThan(previous), stepMetalHeat(0, 1, dt), bar ? -Math.expm1(-dt / 16) : 1 - stepMetalHeat(1, 0, dt));
    const cooled = mix(previous, target, mix(gain, -Math.expm1(-dt / WATER_COOL_SECONDS), wet));
    const vapour = old.g.mul(Math.exp(-dt / STEAM_SECONDS)).max(smoothstep(0.06, 0.55, previous).mul(wet));
    textureStore(scratch, at, vec4(cooled, vapour, 0, 1)).toWriteOnly();
  })().compute(width * depth).setName('palette/chauffe');
  const publish = Fn(() => {
    textureStore(field, cell(), textureLoad(scratch, cell())).toWriteOnly();
  })().compute(width * depth);
  const clear = Fn(() => { textureStore(field, cell(), vec4(0)).toWriteOnly(); })().compute(width * depth);
  const uv = positionGeometry.xz.div(vec2(2 * hx, 2 * hz)).add(0.5);
  const heat = texture(field, uv).r;
  material.emissiveNode = vec3(heat.mul(2.5), heat.pow(3).mul(0.43), heat.pow(5).mul(0.035));
  const steam = new Group();
  steam.name = 'Vapeur de la palette';
  steam.visible = false;
  const wisps: Sprite[] = [];
  for (let i = 0; i < 15; i++) {
    const u = ((i % 5) + 0.5) / 5, v = (Math.floor(i / 5) + 0.5) / 3;
    const mat = new SpriteNodeMaterial({ transparent: true, depthWrite: false, color: 0xe3edf2 });
    const radial = spriteUv().sub(0.5).length();
    mat.opacityNode = smoothstep(0.05, 0.5, radial).oneMinus()
      .mul(texture(field, vec2(u, v)).g).mul(materialOpacity).mul(0.52);
    const puff = new Sprite(mat);
    puff.raycast = () => {}; // Vapour must never intercept a grab aimed at the blade.
    puff.position.set((2 * u - 1) * hx, hy, (2 * v - 1) * hz);
    steam.add(puff);
    wisps.push(puff);
  }
  const passes = [integrate, publish];
  return {
    field, steam,
    step(brushes: readonly FlameBrush[] = []) {
      const first = brushes.find(b => b.id === 'outil-eau' && b.enabled);
      flow.value = first ? Math.min(1, first.strength / 7) : 0;
      if (first) {
        let last = first;
        for (const brush of brushes) if (brush.enabled && brush.id.startsWith('outil-eau-')) last = brush;
        jetStart.value.set(...first.a);
        jetEnd.value.set(...last.b);
        radiusStart.value = first.radius + first.softness;
        radiusEnd.value = last.radius + last.softness;
      }
      steamTail = first ? 1.5 : Math.max(0, steamTail - dt);
      steam.visible = steamTail > 0;
      elapsed += dt;
      if (steam.visible) wisps.forEach((puff, i) => {
        const phase = (elapsed * 1.4 + i * 0.618) % 1;
        puff.center.set(0.5 + 0.12 * Math.sin(i + elapsed * 3), -phase * 1.1);
        puff.scale.setScalar(hx * (bar ? 0.45 : 1) * (0.34 + 0.65 * phase));
        puff.material.opacity = Math.sin(Math.PI * phase);
      });
      center.value.set(...pose.center);
      angle.value = pose.angle;
      renderer.compute(passes);
    },
    reset() { steam.visible = false; steamTail = elapsed = 0; renderer.compute(clear); },
    dispose() {
      steam.removeFromParent();
      for (const puff of wisps) puff.material.dispose();
      integrate.dispose();
      publish.dispose();
      clear.dispose();
      field.dispose();
      scratch.dispose();
    },
  };
}
