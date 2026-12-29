/** C250, C251: the stream of a recipe during a shot, held or not: its nodes to the grid, the brushes, the eye and the weapon that go with it. */
import { createBrush, type FlameBrush, type Vec3 } from '../sim/emitters.ts';
import type { Object3D, PerspectiveCamera, Vector3 } from 'three/webgpu';
import type { CameraPose } from '../engine/FlameEngine.ts';
import type { ScanSource } from '../render/forestPack.ts';
import { Weapon } from '../render/weapon.ts';
import { createStreamState, launchVelocity, layStream, splashBrush, STREAM_NODES, type StreamSpec, type StreamState } from '../sim/jetStream.ts';
import { Handheld, type HandInput, type Splash } from './handheld.ts';
import type { FlameSolver } from '../sim/FlameSolver.ts';
import type { FlamePreset } from '../presets.ts';
import { aftermath, spinBrushes } from './stage.ts';

/** Size of the drawn weapon that stands in for the scanned one, whose own barrel is 0.2 m long. */
const JET_WEAPON = 2.6;

const pilotBrush = ([x, y, z]: Vec3, yaw: number): FlameBrush =>
  createBrush('veilleuse', { kind: 'fuel', shape: 'sphere', a: [x + 0.03 * Math.cos(yaw), y - 0.05, z + 0.03 * Math.sin(yaw)], radius: 0.033, softness: 0.055, fuelRate: 4, heat: 0.95, flicker: 0.5 });

/** The fires the hand leaves on the ground (C251), as brushes. */
export function splashBrushes(spec: StreamSpec, splashes: readonly Splash[]): FlameBrush[] {
  const { radius, fuel } = spec.splash;
  return splashes.map(({ x, z, vx, vz, level }, i) => createBrush(`jet-sol-${i}`, {
    kind: 'fuel', shape: 'sphere', enabled: level > 0.02, a: [x, 0.1, z], radius: radius * (0.5 + 0.5 * level), softness: radius * 0.8,
    fuelRate: fuel * level, heat: 0.95, speed: 2.2 * level, velocityResponse: 5, direction: [vx, 0.8, vz], flicker: 0.8,
  }));
}

export class JetShot {
  readonly state = createStreamState();
  readonly spec: StreamSpec;
  /** C251: the hands that hold the weapon; null while the recipe fires its own shots. */
  hand: Handheld | null = null;

  constructor(spec: StreamSpec) { this.spec = spec; }

  /** Lay the stream at the simulated `time`, without the grid. */
  lay(time: number, dt: number, cell: number): void {
    const { hand, spec, state } = this;
    if (!hand) { layStream(spec, time, cell, state); return; }
    hand.step(dt);
    layStream(spec, time, cell, state, (left) => hand.launch(time - left), hand.flightSpan);
    hand.burn(state, dt);
  }

  /** Lay the stream at the simulated `time` for the next step; returns the pilot light and the fire on the ground. */
  brushes(solver: Pick<FlameSolver, 'stream' | 'grid' | 'gasGiven'>, time: number, dt: number): readonly FlameBrush[] {
    const { hand, spec, state } = this;
    this.lay(time, dt, solver.grid.cellSize);
    for (let i = 3; i < state.motions.length; i += 4) state.motions[i] *= solver.gasGiven;
    solver.stream?.set(state, spec, time, dt);
    if (hand) return [pilotBrush(hand.pose.tip, hand.aim.yaw), ...splashBrushes(spec, hand.splashes)];
    return [pilotBrush(spec.nozzle, spec.yaw), splashBrush(spec, time)];
  }

  /** Tip of the weapon and the way it points. */
  pose(time: number): { readonly tip: Vec3; readonly forward: Vec3 } {
    return this.hand?.pose ?? { tip: this.spec.nozzle, forward: launchVelocity(this.spec, Math.max(0, time)) };
  }
}

/** What the engines read of a stream: its pressure, and how many times the valve has opened and closed. */
export interface JetEar { jets: number; cuts: number; pilot: number }

/** Counts the shots for the sound: the pressure tells it, whoever holds the weapon. */
export function hearJet(ear: JetEar, before: number, now: number): void {
  if (before < 0.2 && now >= 0.2) ear.jets += 1;
  if (before > 0.8 && now <= 0.8) ear.cuts += 1;
  ear.pilot = 1 - 0.85 * now;
}

type Rig = { readonly camera: PerspectiveCamera; readonly controls: { enabled: boolean; target: Vector3; update(): unknown } };

/** Brushes a recipe moves or changes by itself on the simulated clock (C212, C250), worked out once per instant. */
export class StagedSources {
  private time = Number.NaN;
  private of: FlamePreset | null = null;
  private blown: number | null = null;
  private last: readonly FlameBrush[] = [];
  private shot: JetShot | null = null;
  private hand: Handheld | null = null;
  /** Camera of the recipe, given back when the weapon is put down. */
  private rest: CameraPose | null = null;
  private weapon: Weapon | null = null;
  readonly ear: JetEar = { jets: 0, cuts: 0, pilot: 0 };

  /** True when `at` is the one that gives the recipe's brushes. */
  static plays(preset: FlamePreset, blown: number | null | undefined): boolean { return Boolean(preset.spin || preset.stream) || blown != null; }

  at(preset: FlamePreset, solver: FlameSolver, blown: number | null, dt: number): readonly FlameBrush[] {
    const time = solver.simulationTime, { spin, blast, stream, brushes } = preset;
    if (this.time === time && this.of === preset && this.blown === blown) return this.last;
    // The clock went back: the scene starts again, and the weapon with it.
    if (time < this.time) this.hand?.reset();
    const before = this.pressure ?? 0;
    this.time = time; this.of = preset; this.blown = blown;
    this.shot = stream ? (this.shot?.spec === stream ? this.shot : new JetShot(stream)) : null;
    if (this.shot) this.shot.hand = this.hand;
    this.last = this.shot ? this.shot.brushes(solver, time, dt) : blown !== null && blast ? aftermath(blast, time - blown) : spin ? spinBrushes(brushes, spin, time) : brushes;
    if (this.shot) hearJet(this.ear, before, this.shot.state.pressure);
    return this.last;
  }

  /** Basique: the same shots and the same hands, drawn from a few brushes. */
  standIn(stream: StreamSpec, time: number, dt: number): readonly FlameBrush[] {
    if (time < this.time) this.hand?.reset();
    const before = this.pressure ?? 0;
    this.time = time;
    this.shot = this.shot?.spec === stream ? this.shot : new JetShot(stream);
    this.shot.hand = this.hand;
    const brushes = streamStandIn(this.shot, time, dt);
    hearJet(this.ear, before, this.shot.state.pressure);
    return brushes;
  }

  /** Pressure of the stream now, null for a recipe without one: it drives the sound and the gauges. */
  get pressure(): number | null { return this.shot ? this.shot.state.pressure : null; }

  /** C251: somebody takes the weapon, moves it, or puts it down (null): the camera goes with it. */
  take(input: HandInput | null, preset: FlamePreset, half: readonly [number, number], still: boolean, { camera, controls }: Rig): void {
    if (input && preset.stream) {
      if (!this.hand) {
        this.hand = new Handheld(preset.stream, { half });
        const p = camera.position, t = controls.target;
        this.rest = { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], fov: camera.fov };
      }
      this.hand.still = still;
      this.hand.set(input);
    } else this.putDown({ camera, controls });
  }

  /** The weapon leaves the hands, and the camera goes back to where the recipe had it. */
  putDown({ camera, controls }: Rig): void {
    if (!this.hand) return;
    this.hand = null;
    if (this.shot) this.shot.hand = null;
    controls.enabled = true;
    if (this.rest) placeCamera(camera, controls, this.rest);
    this.rest = null;
  }

  get held(): Handheld | null { return this.hand; }
  /** Pose the studio saves and frames: the one of the recipe, not the shoulder. */
  get resting(): CameraPose | null { return this.rest; }
  set resting(pose: CameraPose | null) { if (this.rest && pose) this.rest = pose; }

  /** Puts the eye over the shoulder; false when nobody holds the weapon, or while the picture is frozen and one turns around it. */
  look({ camera, controls }: Rig, paused: boolean, ahead: number): boolean {
    const { hand } = this;
    if (!hand) return false;
    controls.enabled = paused;
    if (paused) return false;
    hand.aspect = camera.aspect;
    const { eye, forward, fov } = hand.view(ahead);
    placeCamera(camera, null, { position: eye, target: [eye[0] + forward[0], eye[1] + forward[1], eye[2] + forward[2]], fov });
    // A frozen picture turns around the fire, three metres ahead.
    controls.target.set(eye[0] + 3 * forward[0], eye[1] + 3 * forward[1], eye[2] + 3 * forward[2]);
    return true;
  }

  /** Tip of the weapon and the way it points; null for a recipe without one. */
  pose(time: number): { readonly tip: Vec3; readonly forward: Vec3 } | null { return this.shot?.pose(time) ?? null; }

  get stream(): StreamState | null { return this.shot?.state ?? null; }

  /** Puts the weapon behind the nozzle: the scanned one when it is there, `prop` until then (tip at the origin, body toward −Z). */
  hold(prop: Object3D, time: number, scans: ScanSource | undefined): void {
    const { shot } = this;
    if (!shot || !prop.parent) { this.weapon?.hide(); return; }
    this.weapon ??= new Weapon(prop.parent, scans);
    const { tip, forward } = shot.pose(time), drawn = this.weapon.ready;
    prop.visible = !drawn;
    const own = drawn ? this.weapon.place(shot.state.pressure, time) : prop;
    own.position.set(...tip);
    if (!drawn) prop.scale.setScalar(JET_WEAPON);
    own.lookAt(tip[0] + forward[0], tip[1] + forward[1], tip[2] + forward[2]);
  }

  /** The recipe goes: nothing of its stream is left for the next one, neither its pressure nor its weapon. */
  leave(rig: Rig): void {
    this.putDown(rig);
    this.shot = null; this.of = null; this.time = Number.NaN; this.ear.pilot = 0;
    this.weapon?.hide();
  }

  dispose(): void { this.weapon?.dispose(); this.weapon = null; }
}

function placeCamera(camera: PerspectiveCamera, controls: Rig['controls'] | null, { position, target, fov }: CameraPose): void {
  camera.position.set(...position);
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  if (controls) { controls.target.set(...target); controls.update(); return; }
  camera.up.set(0, 1, 0);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
}

/** Basique has no grid: the stream becomes a few pieces of its path, each thrown along it. */
export function streamStandIn(shot: JetShot, time: number, dt: number): FlameBrush[] {
  const { hand, spec, state } = shot;
  shot.lay(time, dt, 0);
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
  out.push(...(hand ? splashBrushes(spec, hand.splashes.slice(0, 2)) : [splashBrush(spec, time)]));
  return out;
}
