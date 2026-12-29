/**
 * C251: the flamethrower in the hands. One points, one holds: the stream lands under the cursor.
 * The weapon follows the pointer with the weight of a real one; every packet keeps the aim it left
 * with, so a sweep bends the stream like a whip and never cuts it. The eye stands over the shoulder
 * and turns less than the weapon. Runs on the simulated clock, on the CPU, without a frame of GPU
 * readback. Visual only: neither a real weapon nor a way to handle one.
 */
import type { Vec3 } from '../sim/emitters.ts';
import { flight, flightTime, launchOn, longestFlight, STREAM_ATTACK, STREAM_FLOOR, STREAM_RELEASE, type Launch, type StreamSpec, type StreamState } from '../sim/jetStream.ts';

export interface HandInput {
  /** Pointer in the picture, −1…1 from the left and from the bottom; null: nobody aims, the weapon sweeps by itself. */
  readonly at: readonly [number, number] | null;
  readonly trigger: boolean;
}

export const HANDHELD = {
  /** Shoulder the weapon turns around, over the nozzle of the recipe: behind it by `reach` (m). */
  reach: 1.08,
  /** Eye from the shoulder: behind, above, to the left (m); on a wide picture, then on a narrow one. */
  eye: [1.08, 0.62, 0.72], eyeNarrow: [1.5, 0.85, 0.22],
  fov: 44, fovNarrow: 62,
  /** Where the eye looks for a pointer in the middle, and how far it follows the pointer (rad). */
  gaze: -0.19, turn: 0.24, tilt: 0.08,
  /** Quickness (1/s) of the weapon and of the eye behind it. */
  weapon: 15, look: 5,
  /** Steepest aims (rad), nearest landing from the shoulder and room kept inside the box (m). */
  lowest: -0.62, highest: 0.62, near: 2.2, margin: 0.55,
  /** Sweep of the weapon while nobody holds it (rad, 1/s), and where it lands from the shoulder (m). */
  idle: 0.24, idlePace: 0.62, idleAt: 5.6,
  /** Push of the stream on the arms (m). */
  recoil: 0.035,
} as const;

/** A fire left on the ground by the stream. */
export interface Splash { x: number; z: number; vx: number; vz: number; level: number }
/** Fires kept at once, distance (m) between two of them, seconds to grow and to die. */
export const SPLASHES = { most: 4, apart: 0.45, grow: 0.4, die: 0.9 } as const;

/** Packets remembered: longer than any flight at the fixed step. */
const MEMORY = 160;

const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
/** `x` as long as it is small against `most`, then ever closer to it, never past. */
const ease = (x: number, most: number) => x / (1 + Math.abs(x / most) ** 4) ** 0.25;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Critically damped follower: value and speed after `dt` toward `target` (exact, so any step gives the same path). */
export function follow(at: { x: number; v: number }, target: number, quick: number, dt: number): void {
  const d = at.x - target, c = at.v + quick * d, e = Math.exp(-quick * dt);
  at.x = target + (d + c * dt) * e;
  at.v = (at.v - quick * c * dt) * e;
}

/** Range on the ground (m from the nozzle) of a packet thrown at `pitch` from the height `y`. */
export function rangeAt(spec: StreamSpec, y: number, pitch: number): number {
  const from: Vec3 = [0, y, 0], v: Vec3 = [spec.speed * Math.cos(pitch), spec.speed * Math.sin(pitch), 0];
  return flight(from, v, flightTime(from, v, spec.drag), spec.drag).p[0];
}

export interface HandBox { readonly half: readonly [number, number] }
export interface HandView { readonly eye: Vec3; readonly forward: Vec3; readonly fov: number }

export class Handheld {
  private readonly spec: StreamSpec;
  private readonly pivot: Vec3;
  private readonly box: HandBox;
  private readonly yaw = { x: 0, v: 0 };
  private readonly pitch = { x: 0, v: 0 };
  private readonly turn = { x: 0, v: 0 };
  private readonly tilt = { x: 0, v: 0 };
  private input: HandInput = { at: null, trigger: false };
  /** True once somebody has pressed: from then on the weapon fires only when held. */
  taken = false;
  private valve = 0;
  private time = 0;
  /** Ring of the last steps: time, yaw, pitch, nozzle x, y, z, valve. */
  private readonly past = new Float64Array(MEMORY * 7);
  private steps = 0;
  private readonly longest: number;
  /** Width over height of the picture. */
  aspect = 16 / 9;
  /** No sway, no shake: reduced motion. */
  still = false;
  readonly splashes: Splash[] = [];

  constructor(spec: StreamSpec, box: HandBox) {
    this.spec = spec; this.box = box;
    this.pivot = [spec.nozzle[0] - HANDHELD.reach, spec.nozzle[1], spec.nozzle[2]];
    this.longest = longestFlight(spec, HANDHELD.highest);
    this.reset();
  }

  /** The weapon as at the start of the recipe: nobody has touched it, unless somebody is pressing right now. */
  reset(): void {
    this.taken = this.input.trigger; this.valve = 0; this.time = 0; this.steps = 0; this.splashes.length = 0;
    const aim = this.idle(0);
    this.yaw.x = aim.yaw; this.pitch.x = aim.pitch;
    this.yaw.v = this.pitch.v = this.turn.x = this.turn.v = this.tilt.x = this.tilt.v = 0;
    this.remember();
  }

  set(input: HandInput): void {
    if (input.trigger) this.taken = true;
    const at = input.at && input.at.every(Number.isFinite) ? [clamp(input.at[0], -1, 1), clamp(input.at[1], -1, 1)] as const : null;
    this.input = { at, trigger: input.trigger };
  }

  /** The valve is open: held by somebody, or by the recipe until somebody comes. */
  get open(): boolean { return this.taken ? this.input.trigger : this.time % (this.spec.shot[0] + this.spec.shot[1]) < this.spec.shot[0]; }
  get aim(): { readonly yaw: number; readonly pitch: number } { return { yaw: this.yaw.x, pitch: this.pitch.x }; }
  get pressure(): number { return smooth(this.valve); }

  /** One fixed step of the hands. */
  step(dt: number): void {
    this.time += dt;
    const { at } = this.input, goal = at ? this.aimFor(at) : this.idle(this.still ? 0 : this.time);
    follow(this.yaw, goal.yaw, HANDHELD.weapon, dt);
    follow(this.pitch, goal.pitch, HANDHELD.weapon, dt);
    follow(this.turn, at ? HANDHELD.turn * at[0] : goal.yaw * 0.5, HANDHELD.look, dt);
    follow(this.tilt, at ? HANDHELD.tilt * at[1] : 0, HANDHELD.look, dt);
    this.valve = clamp(this.valve + (this.open ? dt / STREAM_ATTACK : -dt / STREAM_RELEASE), 0, 1);
    this.steps += 1;
    this.remember();
  }

  /** Fires on the ground after the stream has been laid. */
  burn(state: StreamState, dt: number): void {
    const { landing } = state, { splashes } = this;
    for (const spot of splashes) spot.level *= Math.exp(-dt / SPLASHES.die);
    if (landing) {
      const [x, z, vx, vz] = landing;
      let spot = splashes[0];
      if (!spot || Math.hypot(spot.x - x, spot.z - z) > SPLASHES.apart) {
        spot = { x, z, vx, vz, level: 0 };
        splashes.unshift(spot);
        splashes.length = Math.min(splashes.length, SPLASHES.most);
      }
      // The fire it feeds spreads towards where it lands, without leaving a hole in a slow sweep.
      const pull = 1 - Math.exp(-dt / 0.12);
      spot.x += (x - spot.x) * pull; spot.z += (z - spot.z) * pull; spot.vx = vx; spot.vz = vz;
      spot.level += (1 - spot.level) * (1 - Math.exp(-dt / (SPLASHES.grow * 0.5)));
    }
    while (splashes.length && splashes[splashes.length - 1].level < 0.02) splashes.pop();
  }

  /** Tip of the nozzle for an aim, pushed back by the stream. */
  nozzle(yaw: number, pitch: number, pressure: number): Vec3 {
    const r = HANDHELD.reach - HANDHELD.recoil * pressure, [x, y, z] = this.pivot;
    return [x + r * Math.cos(pitch) * Math.cos(yaw), y + r * Math.sin(pitch), z + r * Math.cos(pitch) * Math.sin(yaw)];
  }

  private remember(): void {
    const { past } = this, o = (this.steps % MEMORY) * 7, sway = this.still ? 0 : 0.006;
    const yaw = this.yaw.x + sway * Math.sin(this.time * 1.7), pitch = this.pitch.x + sway * Math.sin(this.time * 2.3 + 1);
    const tip = this.nozzle(yaw, pitch, this.pressure);
    past[o] = this.time; past[o + 1] = yaw; past[o + 2] = pitch; past[o + 3] = tip[0]; past[o + 4] = tip[1]; past[o + 5] = tip[2]; past[o + 6] = this.valve;
  }

  /** How the packet of `age` seconds left the nozzle: between the two steps around it. */
  readonly launch = (age: number): Launch => {
    const { past, spec } = this, kept = Math.min(this.steps, MEMORY - 1), left = this.time - age;
    const last = this.steps;
    // The steps are regular: straight to the right pair, then a check for the odd one.
    let back = Math.min(kept, Math.max(0, Math.floor(age / Math.max(1e-6, this.spacing()))));
    const slot = (k: number) => ((last - k) % MEMORY) * 7;
    while (back < kept && past[slot(back)] > left) back += 1;
    while (back > 0 && past[slot(back - 1)] <= left) back -= 1;
    const a = slot(back), b = slot(Math.max(0, back - 1)), span = past[b] - past[a];
    const t = span > 1e-9 ? clamp((left - past[a]) / span, 0, 1) : 0, at = (k: number) => lerp(past[a + k], past[b + k], t);
    const gone = left < past[a] - 1e-6, valve = gone ? 0 : at(6), opening = past[b + 6] >= past[a + 6];
    // As in the shots of the recipe: full speed as soon as the valve opens, a drooping tail when it closes.
    return { from: [at(3), at(4), at(5)], v: launchOn(spec, left, at(1), at(2), opening ? 1 : smooth(valve)), pressure: smooth(valve) };
  };

  private spacing(): number {
    const { past } = this;
    return this.steps > 0 ? past[(this.steps % MEMORY) * 7] - past[((this.steps - 1) % MEMORY) * 7] : 1;
  }

  /** Seconds of flight the nodes of the stream cover. */
  get flightSpan(): number { return this.longest; }

  /** Weapon as drawn: tip, and the way it points. */
  get pose(): { readonly tip: Vec3; readonly forward: Vec3 } {
    const { past } = this, o = (this.steps % MEMORY) * 7, yaw = past[o + 1], pitch = past[o + 2];
    return { tip: [past[o + 3], past[o + 4], past[o + 5]], forward: [Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)] };
  }

  private narrow(): number { return clamp((1.45 - this.aspect) / 0.8, 0, 1); }

  private viewFor(turn: number, tilt: number): HandView {
    const n = this.narrow(), wide = HANDHELD.eye, tight = HANDHELD.eyeNarrow, [x, y, z] = this.pivot;
    const back = lerp(wide[0], tight[0], n), up = lerp(wide[1], tight[1], n), left = lerp(wide[2], tight[2], n);
    const c = Math.cos(turn), s = Math.sin(turn), pitch = HANDHELD.gaze - 0.06 * n + tilt;
    return {
      eye: [x - back * c + left * s, y + up, z - back * s - left * c],
      forward: [Math.cos(pitch) * c, Math.sin(pitch), Math.cos(pitch) * s],
      fov: lerp(HANDHELD.fov, HANDHELD.fovNarrow, n),
    };
  }

  /** The eye, `ahead` seconds after the last step (what the fixed steps have not covered yet), with the shake of the roar. */
  view(ahead = 0): HandView {
    const shake = this.still ? 0 : 0.0016 * this.pressure, t = this.time + ahead;
    return this.viewFor(this.turn.x + this.turn.v * ahead + shake * Math.sin(t * 61), this.tilt.x + this.tilt.v * ahead + shake * Math.sin(t * 47 + 2));
  }

  /** The place on the ground nearest to the one asked where the stream may land: it eases towards the sides of the box, so the hand never meets a wall. */
  private within(x: number, z: number): readonly [number, number] {
    const [hx, hz] = this.box.half, { margin, near } = HANDHELD, [px, , pz] = this.pivot, wide = hz - margin;
    return [Math.max(near, ease(x, hx - margin - px)), Math.max(-wide, Math.min(wide, wide * ease((z + pz) / wide, 1))) - pz];
  }

  /** Aim whose stream lands `far` metres from the shoulder: the lower of the two arcs. */
  pitchFor(far: number): number {
    const land = (pitch: number) => HANDHELD.reach * Math.cos(pitch) + rangeAt(this.spec, this.pivot[1] + HANDHELD.reach * Math.sin(pitch), pitch);
    let low = HANDHELD.lowest as number, high = HANDHELD.highest as number;
    for (let i = 0; i < 18; i += 1) { const mid = (low + high) / 2; if (land(mid) < far) low = mid; else high = mid; }
    return (low + high) / 2;
  }

  /** The aim that lands the stream under the pointer, as the picture will be once the eye has turned. */
  aimFor(at: readonly [number, number]): { yaw: number; pitch: number; far: number } {
    const { eye, forward: f, fov } = this.viewFor(HANDHELD.turn * at[0], HANDHELD.tilt * at[1]), t = Math.tan(fov * Math.PI / 360);
    const level = Math.hypot(f[0], f[2]), right = [-f[2] / level, 0, f[0] / level], up = [-f[1] * f[0] / level, level, -f[1] * f[2] / level];
    const ray = [0, 1, 2].map((k) => f[k] + right[k] * at[0] * t * this.aspect + up[k] * at[1] * t);
    const flat = Math.hypot(ray[0], ray[2]), [px, , pz] = this.pivot;
    // On the ground when the pointer is on it and near enough; else straight above the farthest landing.
    const hit = ray[1] < -1e-4 ? (STREAM_FLOOR - eye[1]) / ray[1] : Infinity, reach = Math.min(hit, 12 / flat);
    const [x, z] = this.within(eye[0] + ray[0] * reach - px, eye[2] + ray[2] * reach - pz);
    return this.aimAt(x, z);
  }

  /** The aim that lands the stream `x` ahead of the shoulder and `z` to its right. */
  private aimAt(x: number, z: number): { yaw: number; pitch: number; far: number } {
    const far = Math.hypot(x, z);
    return { yaw: Math.atan2(z, x), pitch: this.pitchFor(far), far };
  }

  private idle(time: number): { yaw: number; pitch: number } {
    const [x, z] = this.within(HANDHELD.idleAt + 0.6 * Math.sin(time * 0.41), HANDHELD.idleAt * Math.tan(HANDHELD.idle * Math.sin(time * HANDHELD.idlePace)));
    return this.aimAt(x, z);
  }
}
