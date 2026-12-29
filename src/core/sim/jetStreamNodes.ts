/** C250: GPU side of jetStream.ts. Uniforms only, written once per step; the solver kernels and the drops read them. */
import * as THREE from 'three/webgpu';
import { If, Loop, float, int, length, max, mix, smoothstep, uniform, uniformArray, vec3 } from 'three/tsl';
import { STREAM_CORE, STREAM_EDGE, STREAM_NODES, type StreamSpec, type StreamState } from './jetStream.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TSL node typing, as in the other GPU files.
type Node = any;

export class JetStreamNodes {
  private readonly placeValues = Array.from({ length: STREAM_NODES }, () => new THREE.Vector4());
  private readonly motionValues = Array.from({ length: STREAM_NODES }, () => new THREE.Vector4());
  /** x, y, z, radius and vx, vy, vz, fuel rate of each node, the nozzle first. */
  readonly places: Node = uniformArray(this.placeValues, 'vec4');
  readonly motions: Node = uniformArray(this.motionValues, 'vec4');
  private readonly min: Node = uniform(new THREE.Vector3(1, 1, 1));
  private readonly max: Node = uniform(new THREE.Vector3(-1, -1, -1));
  /** Heat of the burning packets, and share of their speed the gas takes in one step. */
  readonly heat: Node = uniform(0);
  readonly grip: Node = uniform(0);
  /** Fuel rate at full pressure. */
  readonly fuel: Node = uniform(1);
  /** Simulated time and seconds between two nodes, for the drops. */
  readonly time: Node = uniform(0);
  readonly step: Node = uniform(1);

  set(state: StreamState, spec: StreamSpec, time: number, dt: number): void {
    for (let i = 0; i < STREAM_NODES; i += 1) {
      this.placeValues[i].fromArray(state.places, i * 4);
      this.motionValues[i].fromArray(state.motions, i * 4);
    }
    this.min.value.set(...state.min);
    this.max.value.set(...state.max);
    this.heat.value = spec.heat;
    this.fuel.value = Math.max(1e-6, spec.fuel);
    this.grip.value = 1 - Math.exp(-spec.grip * dt);
    this.time.value = time;
    this.step.value = state.step;
  }

  /** streamAt(): weight, speed and fuel rate of the stream at the world place `p`. */
  sample(p: Node): { weight: Node; velocity: Node; rate: Node } {
    const weight: Node = float(0).toVar(), velocity: Node = vec3(0).toVar(), rate: Node = float(0).toVar();
    const inside = p.greaterThanEqual(this.min).all().and(p.lessThanEqual(this.max).all());
    If(inside, () => {
      const loop = Loop as (...args: Node[]) => Node;
      loop({ start: int(0), end: int(STREAM_NODES - 1), type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
        const a: Node = this.places.element(i).toVar(), b: Node = this.places.element(i.add(1)).toVar();
        const m: Node = this.motions.element(i).toVar(), n: Node = this.motions.element(i.add(1)).toVar();
        const ba: Node = b.xyz.sub(a.xyz).toVar(), pa: Node = p.sub(a.xyz).toVar();
        const t: Node = pa.dot(ba).div(max(ba.dot(ba), 1e-9)).clamp(0, 1).toVar();
        const radius = (mix as (...args: Node[]) => Node)(a.w, b.w, t);
        const w: Node = float(1).sub(smoothstep(STREAM_CORE, STREAM_EDGE, length(pa.sub(ba.mul(t))).div(radius))).toVar();
        If(w.greaterThan(weight).and(m.w.greaterThan(0)).and(n.w.greaterThan(0)), () => {
          const at: Node = (mix as (...args: Node[]) => Node)(m, n, t).toVar();
          weight.assign(w); velocity.assign(at.xyz); rate.assign(at.w);
        });
      });
    });
    return { weight, velocity, rate };
  }
}
