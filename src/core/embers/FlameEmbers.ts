/**
 * Embers (C77), GPU side: one compute pass per fixed step and one HDR pass of
 * instanced quads. Built only for recipes with an ember rate; without it the
 * core holds none of these resources. Formulas: emberModel.ts (CPU mirror).
 *
 *   core/embers-step-ab | -ba   state, velocity, scalars, solid, wood → other state
 *   core/embers-reset           both states dead
 *   core/embers                 quads, additive, read against the scene depth
 *
 * Invariants: no readback, no allocation per step, one storage texture per
 * pass, reset() replays the same embers, dispose() idempotent.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, exp, float, floor, instanceIndex, int, ivec2, ivec3,
  length, max, min, pass, positionGeometry, screenSize, select, sin, smoothstep, sqrt, texture, texture3D, textureStore, uint, uniform,
  varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import { BLACKBODY_LUT_SIZE, BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K, generateBlackbodyLut } from '../../shared/blackbody.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import type { FlameBrush } from '../sim/emitters.ts';
import type { MovingObstacleNodes } from '../sim/movingObstacleNodes.ts';
import {
  EMBER_ATTEMPTS, EMBER_COLD_K, EMBER_FADE_IN, EMBER_FADE_OUT, EMBER_MAX_SPEED, EMBER_OUTSIDE_LENGTH, EMBER_ROW, EMBER_SMOKE_STEPS,
  birthWindow, emberCapacity, packEmberSources, resolveEmbers, type EmberParams,
} from './emberModel.ts';

// TSL r185 nodes are dynamically typed, as in FlameSolver.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

export interface FlameEmbersOptions {
  renderer: THREE.WebGPURenderer;
  solver: FlameSolver;
  /** Permanent fuel brushes of the recipe. */
  brushes: readonly FlameBrush[];
  params: Partial<EmberParams>;
  /** C74 moving wall, when the solver has one. */
  obstacle?: Pick<MovingObstacleNodes, 'coverage'>;
}

/** Smallest drawn half-width, in pixels; dimmer instead of thinner below it. */
const MIN_PIXEL_RADIUS = 1.1;

export class FlameEmbers {
  readonly params: EmberParams;
  readonly capacity: number;
  /** Quads only; rendered by the pass built by radiance(). */
  readonly scene = new THREE.Scene();

  private readonly renderer: THREE.WebGPURenderer;
  private readonly solver: FlameSolver;
  private readonly obstacle: FlameEmbersOptions['obstacle'];
  private readonly states: [THREE.Storage3DTexture, THREE.Storage3DTexture];
  private readonly stateView: Node;
  private readonly sources: Node[];
  private readonly sourceCount: number;
  private readonly u: { dt: Node; step: Node; birthStart: Node; birthCount: Node; extinction: Node };
  private readonly passes: { reset: Node; ab: Node; ba: Node };
  private readonly batch: Node[] = [];
  private readonly lut: THREE.DataTexture;
  private mesh: THREE.Mesh | null = null;
  private scenePass: Node = null;
  private current: 0 | 1 = 0;
  private stepIndex = 0;
  private clearPending = true;
  private disposed = false;

  constructor(options: FlameEmbersOptions) {
    this.params = resolveEmbers(options.params);
    this.capacity = emberCapacity(this.params);
    if (this.capacity === 0) throw new RangeError('Braises : débit nul, rien à construire.');
    this.renderer = options.renderer;
    this.solver = options.solver;
    this.obstacle = options.obstacle;
    const state = (name: string) => {
      const field = new THREE.Storage3DTexture(EMBER_ROW, this.capacity / EMBER_ROW, 2);
      field.name = name;
      field.format = THREE.RGBAFormat;
      field.type = THREE.FloatType; // rgba32float: core storage, loads only
      field.minFilter = field.magFilter = THREE.NearestFilter;
      return field;
    };
    this.states = [state('core/embers-a'), state('core/embers-b')];
    this.stateView = texture3D(this.states[0]);
    const packed = packEmberSources(options.brushes);
    this.sourceCount = packed.count;
    this.sources = Array.from({ length: packed.count * 3 }, (_, i) => uniform(new THREE.Vector4().fromArray(packed.data, i * 4)));
    this.u = { dt: uniform(1 / 60), step: uniform(0, 'uint'), birthStart: uniform(0, 'uint'), birthCount: uniform(0, 'uint'), extinction: uniform(0) };
    this.lut = new THREE.DataTexture(generateBlackbodyLut(), BLACKBODY_LUT_SIZE, 1, THREE.RGBAFormat, THREE.FloatType);
    this.lut.name = 'core/embers-lut';
    this.lut.minFilter = this.lut.magFilter = THREE.NearestFilter;
    this.lut.generateMipmaps = false;
    this.lut.needsUpdate = true;
    this.passes = {
      reset: this.resetPass(),
      ab: this.stepPass(0).setName('core/embers-step-ab'),
      ba: this.stepPass(1).setName('core/embers-step-ba'),
    };
  }

  /** Simulated steps since the last reset. */
  get steps(): number { return this.stepIndex; }
  /** State texture holding the last step (RGBA32F, 64 × capacity/64 × 2). */
  get stateTexture(): THREE.Storage3DTexture { return this.states[this.current]; }

  /** Every compute pass, for pipeline warm-up. Leaves no ember alive once reset() is called. */
  warmupPasses(dt: number): Node[] {
    this.u.dt.value = dt;
    this.u.birthCount.value = 0;
    return [this.passes.reset, this.passes.ab, this.passes.ba];
  }

  /** One fixed step, after the solver's. */
  step(dt: number): void {
    if (this.disposed) throw new Error('Braises détruites.');
    const window = birthWindow(this.stepIndex, this.params.rate, dt, this.capacity);
    this.u.dt.value = dt;
    this.u.step.value = this.stepIndex;
    this.u.birthStart.value = window.start;
    this.u.birthCount.value = window.count;
    let count = 0;
    if (this.clearPending) this.batch[count++] = this.passes.reset;
    this.batch[count++] = this.current === 0 ? this.passes.ab : this.passes.ba;
    this.batch.length = count;
    this.clearPending = false;
    this.renderer.compute(this.batch);
    this.show(this.current === 0 ? 1 : 0);
    this.stepIndex += 1;
  }

  /** Back to the initial state on the next step. */
  reset(): void {
    this.stepIndex = 0;
    this.clearPending = true;
    this.show(0);
  }

  /** Empty the visible state now, without stepping (paused reset). */
  clearNow(): void {
    if (this.disposed) throw new Error('Braises détruites.');
    this.renderer.compute(this.passes.reset);
    this.clearPending = false;
    this.stepIndex = 0;
    this.show(0);
  }

  /** Soot extinction of the volume, once per frame (smoke in front of the embers). */
  setExtinction(extinction: number): void { this.u.extinction.value = extinction; }

  /**
   * HDR radiance of the embers (linear RGB, already hidden by the scene depth
   * and dimmed by the smoke), for the `extraRadiance` seam of the volume
   * renderer. Built once; the pass belongs to this object. During an export
   * it is drawn at the image size (`sizeWithExport`, C77×C79).
   */
  radiance(context: { camera: THREE.PerspectiveCamera; sceneViewZ: Node; sizeWithExport?: (pass: THREE.PassNode) => void }): Node {
    if (this.scenePass) throw new Error('Radiance des braises déjà construite.');
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = this.capacity;
    this.mesh = new THREE.Mesh(geometry, this.buildMaterial(context.sceneViewZ));
    this.mesh.frustumCulled = false;
    this.mesh.name = 'core/embers';
    this.scene.add(this.mesh);
    this.scenePass = pass(this.scene, context.camera, { depthBuffer: false } as Node);
    context.sizeWithExport?.(this.scenePass);
    return this.scenePass.getTextureNode().rgb;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material).dispose();
      this.mesh = null;
    }
    this.scenePass?.dispose();
    for (const node of Object.values(this.passes)) node.dispose?.();
    for (const field of this.states) field.dispose();
    this.lut.dispose();
  }

  // ---------------------------------------------------------------------------

  private show(index: 0 | 1): void {
    this.current = index;
    this.stateView.value = this.states[index];
  }

  private texel(slot: Node, slice: number): Node {
    return ivec3(slot.mod(int(EMBER_ROW)), slot.div(int(EMBER_ROW)), int(slice));
  }

  private resetPass(): Node {
    const [a, b] = this.states;
    return Fn(() => {
      const slot: Node = int(instanceIndex);
      for (const field of [a, b]) {
        textureStore(field, this.texel(slot, 0), vec4(0, 0, 0, -1)).toWriteOnly();
        textureStore(field, this.texel(slot, 1), vec4(0)).toWriteOnly();
      }
    })().compute(this.capacity).setName('core/embers-reset');
  }

  // --- emberModel.ts mirrors ---------------------------------------------------------

  private pcg(value: Node): Node {
    const state: Node = value.mul(uint(747796405)).add(uint(2891336453)).toVar();
    const word: Node = state.shiftRight(state.shiftRight(uint(28)).add(uint(4))).bitXor(state).mul(uint(277803737)).toVar();
    return word.shiftRight(uint(22)).bitXor(word);
  }

  private unitFloat(value: Node): Node {
    return float(value).mul(2 ** -32).min(1 - 2 ** -24);
  }

  private random(seed: Node): () => Node {
    const state: Node = seed.toVar();
    return () => {
      state.assign(this.pcg(state));
      return this.unitFloat(state).toVar();
    };
  }

  private traits(slot: Node): { life: Node; fall: Node; size: Node; phase: Node } {
    const p = this.params;
    const random = this.random(this.pcg(uint(slot).add(uint(0x5bd1e995))));
    const a = random(), b = random(), c = random(), d = random();
    return {
      life: a.mul(a).mul(p.lifeMax - p.lifeMin).add(p.lifeMin),
      fall: b.add(0.5).mul(p.fall),
      size: c.mul(c).mul(c).mul(1.1).add(0.45).mul(p.radius),
      phase: d,
    };
  }

  private direction(r0: Node, r1: Node, lift: number): Node {
    const y = r0.mul(2).sub(1);
    const ring = sqrt(float(1).sub(y.mul(y)).max(0));
    const angle = r1.mul(2 * Math.PI);
    const d: Node = vec3(ring.mul(cos(angle)), y.add(lift), ring.mul(sin(angle)));
    return d.div(max(length(d), 1e-6));
  }

  private uvw(p: Node): Node {
    return p.sub(this.solver.uniforms.origin).div(this.solver.uniforms.worldSize);
  }

  private outside(p: Node): Node {
    const low = this.solver.uniforms.origin;
    const high = low.add(this.solver.uniforms.worldSize);
    const above: Node = p.sub(high), below: Node = low.sub(p);
    return length(max(vec3(max(above.x, below.x), above.y, max(above.z, below.z)), vec3(0)));
  }

  private solidAt(p: Node): Node {
    const mask = texture3D(this.solver.solidMask, this.uvw(p), 0).r;
    return this.obstacle ? max(mask, this.obstacle.coverage(p, this.solver.uniforms.h, true)) : mask;
  }

  private brushCandidate(r: readonly Node[]): Node {
    const a: Node = this.sources[0].toVar(), b: Node = this.sources[1].toVar(), c: Node = this.sources[2].toVar();
    for (let slot = 1; slot < this.sourceCount; slot += 1) {
      // Cumulative shares: the last slot whose predecessor's share is passed wins.
      If(r[0].greaterThanEqual(this.sources[slot * 3 - 1].x), () => {
        a.assign(this.sources[slot * 3]);
        b.assign(this.sources[slot * 3 + 1]);
        c.assign(this.sources[slot * 3 + 2]);
      });
    }
    const d = this.direction(r[2], r[3], 0.35);
    const box = a.xyz.add(vec3(r[1].mul(2).sub(1).mul(b.x), r[4].mul(b.y.add(a.w).add(c.y)), r[2].mul(2).sub(1).mul(b.z)));
    const t = select(b.w.greaterThan(0.5), r[1], float(0));
    const round = a.xyz.add(b.xyz.sub(a.xyz).mul(t)).add(d.mul(a.w.add(c.y.mul(r[4].mul(2).sub(1))).max(0)));
    return select(b.w.greaterThan(1.5), box, round);
  }

  private stepPass(source: 0 | 1): Node {
    const from = this.states[source], to = this.states[1 - source];
    const { solver, params: p } = this;
    const wood = solver.woodField;
    const { origin, h } = solver.uniforms;
    return Fn(() => {
      const slot: Node = int(instanceIndex);
      const dt = this.u.dt;
      const s0: Node = texture3D(from).load(this.texel(slot, 0)).level(float(0)).toVar();
      const s1: Node = texture3D(from).load(this.texel(slot, 1)).level(float(0)).toVar();
      const out0: Node = vec4(0, 0, 0, -1).toVar();
      const out1: Node = vec4(0).toVar();
      const ring: Node = uint(slot).add(uint(this.capacity)).sub(this.u.birthStart).mod(uint(this.capacity));

      If(ring.lessThan(this.u.birthCount), () => {
        const random = this.random(this.pcg(uint(slot).add(this.pcg(this.u.step))));
        const pick = random();
        const found = int(0).toVar();
        const loop = Loop as (...args: Node[]) => Node;
        loop({ start: int(0), end: int(EMBER_ATTEMPTS), type: 'int', condition: '<' }, () => {
          If(found.equal(int(0)), () => {
            const r = [random(), random(), random(), random(), random()];
            const accept = random();
            const position: Node = vec3(0).toVar();
            const valid: Node = float(0).toVar();
            if (wood) {
              If(pick.lessThan(p.woodShare), () => {
                const cell: Node = (ivec3(vec3(r[0], r[1], r[2]).mul(vec3(...wood.dims))) as Node).min(ivec3(...wood.dims.map((d) => d - 1) as [number, number, number]));
                position.assign(origin.add(vec3(cell).add(vec3(...wood.offset)).add(0.5).mul(h)).add(this.direction(r[3], r[4], 0.5).mul(h.mul(1.6))));
                const emission = texture3D(wood.texture).load(cell).level(float(0)).z;
                const heat = texture3D(solver.scalars, this.uvw(position), 0).y;
                valid.assign(select(emission.greaterThan(p.woodEmission).and(heat.greaterThan(p.woodHeat)), float(1), float(0)));
              }).Else(() => { if (this.sourceCount > 0) this.tryBrush(r, accept, position, valid); });
            } else if (this.sourceCount > 0) this.tryBrush(r, accept, position, valid);
            const uvw: Node = this.uvw(position);
            const inside = uvw.x.greaterThan(0).and(uvw.x.lessThan(1)).and(uvw.y.greaterThan(0)).and(uvw.y.lessThan(1)).and(uvw.z.greaterThan(0)).and(uvw.z.lessThan(1));
            If(valid.greaterThan(0.5).and(inside).and(this.solidAt(position).lessThanEqual(0.5)), () => {
              found.assign(int(1));
              const gas = texture3D(solver.velocity, uvw, 0).xyz;
              const speed = r[0].add(0.4).mul(p.kick);
              out0.assign(vec4(position, 0));
              out1.assign(vec4(gas.mul(0.6).add(this.direction(r[3], r[1], 0.8).mul(speed)), r[4].mul(p.heatMax - p.heatMin).add(p.heatMin)));
            });
          });
        });
      }).ElseIf(s0.w.greaterThanEqual(0), () => {
        const traits = this.traits(slot);
        const position: Node = s0.xyz.toVar();
        const weight = exp(this.outside(position).div(-EMBER_OUTSIDE_LENGTH)).toVar();
        const gas = texture3D(solver.velocity, this.uvw(position), 0).xyz;
        const blend = float(1).sub(exp(dt.mul(-p.response)));
        const noise = texture3D(solver.noise, position.mul(p.flutterScale).add(traits.phase), 0).xyz.sub(0.5);
        const target = gas.mul(weight).sub(vec3(0, traits.fall, 0));
        const velocity: Node = s1.xyz.add(target.sub(s1.xyz).mul(blend)).add(noise.mul(dt.mul(p.flutter))).toVar();
        velocity.mulAssign(min(float(EMBER_MAX_SPEED).div(max(length(velocity), 1e-6)), 1));
        const next: Node = position.add(velocity.mul(dt)).toVar();
        const dead = float(0).toVar();
        If(next.y.lessThan(origin.y), () => {
          next.y.assign(origin.y);
          velocity.assign(vec3(0));
        });
        const blocked = (at: Node) => this.outside(at).lessThanEqual(0).and(this.solidAt(at).greaterThan(0.5));
        If(blocked(next), () => {
          If(blocked(position), () => { dead.assign(1); });
          next.assign(position);
          velocity.assign(vec3(0));
        });
        const heat = texture3D(solver.scalars, this.uvw(next), 0).y.mul(weight);
        const sheltered = float(1).sub(smoothstep(0.2, 1, heat).mul(p.shelter));
        const temperature = s1.w.add(float(p.ambient).sub(s1.w).mul(float(1).sub(exp(sheltered.mul(dt).mul(-p.cooling))))).toVar();
        const age = s0.w.add(dt).toVar();
        If(dead.lessThan(0.5).and(age.lessThan(traits.life)).and(temperature.greaterThan(EMBER_COLD_K)), () => {
          out0.assign(vec4(next, age));
          out1.assign(vec4(velocity, temperature));
        });
      });
      textureStore(to, this.texel(slot, 0), out0).toWriteOnly();
      textureStore(to, this.texel(slot, 1), out1).toWriteOnly();
    })().compute(this.capacity);
  }

  private tryBrush(r: readonly Node[], accept: Node, position: Node, valid: Node): void {
    const { params: p, solver } = this;
    position.assign(this.brushCandidate(r));
    const reaction = texture3D(solver.scalars, this.uvw(position), 0).w;
    valid.assign(select(accept.lessThan(smoothstep(p.reactionMin, p.reactionFull, reaction)), float(1), float(0)));
  }

  // --- drawing -----------------------------------------------------------------------

  /** emberTransmittance() in the vertex stage: soot between the box entry and the ember. */
  private smoke(position: Node): Node {
    const { origin, worldSize } = this.solver.uniforms;
    const delta: Node = position.sub(cameraPosition);
    const distance: Node = length(delta).max(1e-6).toVar();
    const direction: Node = delta.div(distance).toVar();
    const inv: Node = vec3(1).div(select(direction.abs().lessThan(vec3(1e-6)) as Node, vec3(1e-6), direction));
    const t0: Node = origin.sub(cameraPosition).mul(inv);
    const t1: Node = origin.add(worldSize).sub(cameraPosition).mul(inv);
    const low: Node = min(t0, t1), high: Node = max(t0, t1);
    const near: Node = max(low.x, max(low.y, low.z)).max(0).toVar();
    const far: Node = min(distance, min(high.x, min(high.y, high.z)));
    const ds: Node = far.sub(near).max(0).div(EMBER_SMOKE_STEPS).toVar();
    const depth: Node = float(0).toVar();
    const loop = Loop as (...args: Node[]) => Node;
    loop({ start: int(0), end: int(EMBER_SMOKE_STEPS), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const at = cameraPosition.add(direction.mul(near.add(ds.mul(float(i).add(0.5)))));
      depth.addAssign(texture3D(this.solver.scalars, this.uvw(at), 0).z.max(0).mul(ds));
    });
    return exp(depth.mul(this.u.extinction).negate());
  }

  private buildMaterial(sceneViewZ: Node): THREE.MeshBasicNodeMaterial {
    const p = this.params;
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    material.name = 'core/embers';
    material.fog = false;
    material.toneMapped = false;
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = material.blendDst = THREE.OneFactor;
    material.blendSrcAlpha = material.blendDstAlpha = THREE.OneFactor;
    const vColor: Node = varyingProperty('vec3', 'vEmberColor');
    const vCorner: Node = varyingProperty('vec2', 'vEmberCorner');
    /** x: half-length over half-width of the streak; y: view z; z: half-width (m). */
    const vShape: Node = varyingProperty('vec3', 'vEmberShape');

    material.vertexNode = Fn(() => {
      const slot: Node = int(instanceIndex);
      const s0: Node = this.stateView.load(this.texel(slot, 0)).level(float(0)).toVar();
      const s1: Node = this.stateView.load(this.texel(slot, 1)).level(float(0)).toVar();
      const clip: Node = vec4(2, 2, 2, 1).toVar(); // outside the clip volume: dead embers draw nothing
      vColor.assign(vec3(0));
      vCorner.assign(vec2(0));
      vShape.assign(vec3(1, 0, 1));
      If(s0.w.greaterThanEqual(0).and(s1.w.greaterThan(EMBER_COLD_K)), () => {
        const traits = this.traits(slot);
        const view: Node = cameraViewMatrix.mul(vec4(s0.xyz, 1)).xyz.toVar();
        const motion: Node = cameraViewMatrix.mul(vec4(s1.xyz, 0)).xyz.mul(p.shutter).toVar();
        const depth: Node = view.z.negate().max(1e-4).toVar();
        // Screen-plane motion at the ember's depth.
        const drift: Node = motion.xy.add(view.xy.mul(motion.z.div(depth))).toVar();
        const streak: Node = length(drift).toVar();
        const axis: Node = select(streak.greaterThan(1e-6), drift.div(streak.max(1e-6)), vec2(0, 1)).toVar();
        const pixel: Node = depth.mul(2).div((cameraProjectionMatrix as Node).element(1).element(1).mul(screenSize.y));
        const half: Node = max(traits.size, pixel.mul(MIN_PIXEL_RADIUS)).toVar();
        const along: Node = half.add(streak.mul(0.5)).toVar();
        const corner: Node = positionGeometry.xy;
        const offset: Node = axis.mul(corner.y.mul(along)).add(vec2(axis.y, axis.x.negate()).mul(corner.x.mul(half)));
        clip.assign(cameraProjectionMatrix.mul(vec4(view.xy.add(offset), view.z, 1)));

        const heat: Node = s1.w.sub(EMBER_COLD_K).div(Math.max(1, p.heatMax - EMBER_COLD_K)).max(0);
        const fade = smoothstep(0, EMBER_FADE_IN, s0.w).mul(float(1).sub(smoothstep(traits.life.mul(1 - EMBER_FADE_OUT), traits.life, s0.w)));
        const twinkle = sin(s0.w.mul(traits.phase.mul(14).add(9)).add(traits.phase.mul(40))).mul(0.2).add(0.8);
        const radiance = heat.pow(2.2).mul(p.intensity).mul(fade).mul(twinkle);
        // A thin or fast ember keeps its energy: dimmer, not brighter.
        const energy = traits.size.div(half).pow(2).mul(half.div(along).max(0.35));
        const entry: Node = floor(s1.w.sub(BLACKBODY_TEMPERATURE_MIN_K).div(BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K)
          .clamp(0, 1).mul(BLACKBODY_LUT_SIZE - 1).add(0.5));
        const chroma = texture(this.lut).load(ivec2(int(entry), int(0))).level(float(0)).rgb;
        vColor.assign(chroma.mul(radiance).mul(energy).mul(this.smoke(s0.xyz)));
        vCorner.assign(corner);
        vShape.assign(vec3(along.div(half), view.z, half));
      });
      return clip;
    })();

    material.fragmentNode = Fn(() => {
      const ratio = vShape.x;
      const y = vCorner.y.mul(ratio);
      const rest = y.sub(y.clamp(ratio.sub(1).negate(), ratio.sub(1)));
      const profile = float(1).sub(vCorner.x.mul(vCorner.x).add(rest.mul(rest))).max(0);
      // Opaque scene in front of the ember: hidden, over one ember width.
      const visible = vShape.y.sub(sceneViewZ).div(vShape.z.mul(2)).add(0.5).clamp(0, 1);
      return vec4(vColor.mul(profile.mul(profile)).mul(visible), 0);
    })();
    return material;
  }
}
