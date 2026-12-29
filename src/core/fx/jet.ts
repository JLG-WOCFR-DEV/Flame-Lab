/** C250: the stream of a recipe during a shot: its nodes to the grid, and the brushes that go with it. */
import { createBrush, type FlameBrush, type Vec3 } from '../sim/emitters.ts';
import type { Object3D } from 'three/webgpu';
import { createStreamState, launchVelocity, layStream, splashBrush, STREAM_NODES, type StreamSpec, type StreamState } from '../sim/jetStream.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import type { FlamePreset } from '../presets.ts';
import { aftermath, spinBrushes } from './stage.ts';

/** Size of the weapon mesh, whose own barrel is 0.2 m long. */
const JET_WEAPON = 2.6;

export class JetShot {
  readonly state = createStreamState();
  readonly spec: StreamSpec;

  constructor(spec: StreamSpec) { this.spec = spec; }

  /** Lay the stream at the simulated `time` for the next step; returns the pilot light and the fire on the ground. */
  brushes(solver: Pick<FlameSolver, 'stream' | 'grid' | 'gasGiven'>, time: number, dt: number): readonly FlameBrush[] {
    const { spec, state } = this;
    layStream(spec, time, solver.grid.cellSize, state);
    for (let i = 3; i < state.motions.length; i += 4) state.motions[i] *= solver.gasGiven;
    solver.stream?.set(state, spec, time, dt);
    const [x, y, z] = spec.nozzle;
    return [
      createBrush('veilleuse', { kind: 'fuel', shape: 'sphere', a: [x + 0.03 * Math.cos(spec.yaw), y - 0.05, z + 0.03 * Math.sin(spec.yaw)], radius: 0.03, softness: 0.05, fuelRate: 5, heat: 0.9, flicker: 0.5 }),
      splashBrush(spec, time),
    ];
  }

  /** Put the weapon `prop` (its tip at the origin, body toward −Z) behind the nozzle, on its aim. */
  hold(prop: Object3D, time: number): void {
    const [x, y, z] = this.spec.nozzle, v = launchVelocity(this.spec, Math.max(0, time));
    prop.visible = true;
    prop.position.set(x, y, z);
    prop.scale.setScalar(JET_WEAPON);
    prop.lookAt(x + v[0], y + v[1], z + v[2]);
  }
}

/** Brushes a recipe moves or changes by itself on the simulated clock (C212, C250), worked out once per instant. */
export class StagedSources {
  private time = Number.NaN;
  private of: FlamePreset | null = null;
  private blown: number | null = null;
  private last: readonly FlameBrush[] = [];
  private shot: JetShot | null = null;

  /** True when `at` is the one that gives the recipe's brushes. */
  static plays(preset: FlamePreset, blown: number | null | undefined): boolean { return Boolean(preset.spin || preset.stream) || blown != null; }

  at(preset: FlamePreset, solver: FlameSolver, blown: number | null, dt: number): readonly FlameBrush[] {
    const time = solver.simulationTime, { spin, blast, stream, brushes } = preset;
    if (this.time === time && this.of === preset && this.blown === blown) return this.last;
    this.time = time; this.of = preset; this.blown = blown;
    this.shot = stream ? (this.shot?.spec === stream ? this.shot : new JetShot(stream)) : null;
    this.last = this.shot ? this.shot.brushes(solver, time, dt) : blown !== null && blast ? aftermath(blast, time - blown) : spin ? spinBrushes(brushes, spin, time) : brushes;
    return this.last;
  }

  /** Pressure of the stream now, null for a recipe without one: it drives the sound and the gauges. */
  get pressure(): number | null { return this.shot ? this.shot.state.pressure : null; }

  hold(prop: Object3D, time: number): void { this.shot?.hold(prop, time); }
}

/** Basique has no grid: the stream becomes a few pieces of its path, each thrown along it. */
export function streamStandIn(spec: StreamSpec, time: number, state: StreamState): FlameBrush[] {
  layStream(spec, time, 0, state);
  const { places: p, motions: m } = state, last = STREAM_NODES - 1, pieces = 5, out: FlameBrush[] = [];
  for (let k = 0; k < pieces; k += 1) {
    const a = Math.floor(last * k / pieces) * 4;
    let b = Math.floor(last * (k + 1) / pieces) * 4;
    // The last piece stops where the stream lands, not before it.
    while (b > a && !(m[b + 3] > 0)) b -= 4;
    if (!(m[a + 3] > 0) || b === a) continue;
    const v: Vec3 = [m[a], m[a + 1], m[a + 2]];
    out.push(createBrush(`jet-${k}`, { kind: 'fuel', shape: 'capsule', a: [p[a], p[a + 1], p[a + 2]], b: [p[b], p[b + 1], p[b + 2]], radius: 0.15 + 0.045 * k, softness: 0.05, fuelRate: 20 * state.pressure + 6, heat: 1.25, speed: 0.22 * Math.hypot(...v), velocityResponse: 30, direction: v, flicker: 0.4 }));
  }
  out.push(splashBrush(spec, time));
  return out;
}
