/**
 * C250: the burning stream of a flamethrower, on the CPU. Packets of fuel leave the nozzle and
 * follow a ballistic path (gravity, linear drag) in closed form: the stream is worked out again
 * from the simulated time alone, so a reset or an export replays the same shot. Its nodes, from
 * the nozzle to the ground, feed the grid (jetStreamNodes.ts) and carry the drawn drops
 * (render/jetDrops.ts). Visual only: nothing here describes a real device or a real fuel.
 */
import { createBrush, type FlameBrush, type Vec3 } from './emitters.ts';

export interface StreamSpec {
  /** Tip of the nozzle (m), and its aim (rad): `yaw` 0 along +x, `pitch` above the horizon. */
  readonly nozzle: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  /** Speed at the nozzle (m/s) and drag of the packets (1/s). */
  readonly speed: number;
  readonly drag: number;
  /** Radius (m) at the nozzle, and growth (m) per second of flight. */
  readonly radius: number;
  readonly spread: number;
  /** Fuel given to the gas per second and per unit weight, and the heat it burns at. */
  readonly fuel: number;
  readonly heat: number;
  /** How fast the gas takes the speed of the packets (1/s). */
  readonly grip: number;
  /** One shot: seconds of trigger, then seconds of rest. */
  readonly shot: readonly [number, number];
  /** Slow movement of the hands (rad). */
  readonly sway: number;
  /** Fire where the stream lands: radius (m) and fuel. */
  readonly splash: { readonly radius: number; readonly fuel: number };
}

/** Points of the stream sent to the GPU, the nozzle first. */
export const STREAM_NODES = 40;
export const STREAM_GRAVITY = 9.81;
/** Height (m) at which a packet has landed. */
export const STREAM_FLOOR = 0.06;
/** Seconds to reach full pressure, and to lose it once the trigger is released. */
export const STREAM_ATTACK = 0.12;
export const STREAM_RELEASE = 0.22;
/** Share of the speed left when the pressure is gone: the tail of the stream droops. */
export const STREAM_DRIBBLE = 0.3;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
/** Smooth value noise in -1…1. */
const wander = (x: number, seed: number) => {
  const at = (n: number) => { const s = Math.sin((n + seed) * 127.1) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  const i = Math.floor(x);
  return at(i) + (at(i + 1) - at(i)) * smooth(x - i);
};

/** Pressure 0…1 at the simulated instant `time`: attack, hold, release, rest, and again. */
export function streamPressure(spec: StreamSpec, time: number): number {
  if (!(time >= 0)) return 0;
  const [on, off] = spec.shot, t = time % (on + off);
  return t < on ? smooth(t / STREAM_ATTACK) : 1 - smooth((t - on) / STREAM_RELEASE);
}

/** Pressure behind the packets: full as soon as the valve opens (a slow first packet would trail under the others), gone at the release. */
function push(spec: StreamSpec, time: number): number {
  const [on, off] = spec.shot, t = Math.max(0, time) % (on + off);
  return t < on ? 1 : 1 - smooth((t - on) / STREAM_RELEASE);
}

/** Speed vector of a packet that leaves at `time` on the aim `yaw`, `pitch`, `push` 0…1 behind it: no two packets leave alike. */
export function launchOn(spec: StreamSpec, time: number, yaw: number, pitch: number, push: number): Vec3 {
  const y = yaw + 0.012 * wander(time * 9, 3), p = pitch + 0.012 * wander(time * 11, 17);
  const speed = spec.speed * (STREAM_DRIBBLE + (1 - STREAM_DRIBBLE) * push) * (1 + 0.03 * wander(time * 13, 29));
  return [speed * Math.cos(p) * Math.cos(y), speed * Math.sin(p), speed * Math.cos(p) * Math.sin(y)];
}

/** Aim of the weapon that sways by itself, in the shots of the recipe. */
export function shotAim(spec: StreamSpec, time: number): { yaw: number; pitch: number } {
  return { yaw: spec.yaw + spec.sway * (Math.sin(time * 0.83) + 0.35 * Math.sin(time * 2.1 + 1)), pitch: spec.pitch + spec.sway * 0.45 * Math.sin(time * 1.27 + 0.6) };
}

/** Speed vector of the packet that leaves at `time`. */
export function launchVelocity(spec: StreamSpec, time: number): Vec3 {
  const { yaw, pitch } = shotAim(spec, time);
  return launchOn(spec, time, yaw, pitch, push(spec, time));
}

/** How a packet left the nozzle: from where, at which speed, under which pressure. */
export interface Launch { readonly from: Vec3; readonly v: Vec3; readonly pressure: number }

/** The packets of the recipe's own shots. */
export const shotLaunch = (spec: StreamSpec) => (time: number): Launch => ({ from: spec.nozzle, v: launchVelocity(spec, Math.max(0, time)), pressure: streamPressure(spec, time) });

/** Place and speed of a packet, `age` seconds after it left `from` at `v`. */
export function flight(from: Vec3, v: Vec3, age: number, drag: number): { p: Vec3; v: Vec3 } {
  const kept = Math.exp(-drag * age), reach = drag > 1e-6 ? (1 - kept) / drag : age;
  const fall = drag > 1e-6 ? (age - reach) / drag : age * age / 2;
  return {
    p: [from[0] + v[0] * reach, from[1] + v[1] * reach - STREAM_GRAVITY * fall, from[2] + v[2] * reach],
    v: [v[0] * kept, v[1] * kept - STREAM_GRAVITY * reach, v[2] * kept],
  };
}

/** Seconds of flight down to STREAM_FLOOR (bisection on the falling half). */
export function flightTime(from: Vec3, v: Vec3, drag: number): number {
  let low = 0, high = 4;
  while (flight(from, v, low, drag).v[1] > 0 && low < high) low += 0.05;
  for (let i = 0; i < 24; i += 1) {
    const mid = (low + high) / 2;
    if (flight(from, v, mid, drag).p[1] > STREAM_FLOOR) low = mid; else high = mid;
  }
  return high;
}

export interface StreamState {
  /** x, y, z, radius of each node, nozzle first. */
  readonly places: Float32Array;
  /** vx, vy, vz, fuel rate; 0: no packet there. */
  readonly motions: Float32Array;
  /** Box around the live nodes, with their radius; empty (min > max) without a live node. */
  readonly min: [number, number, number];
  readonly max: [number, number, number];
  /** Pressure at the nozzle now. */
  pressure: number;
  /** Seconds between two nodes. */
  step: number;
  /** Where the stream reaches the ground now: x, z and its speed along them; null when nothing lands. */
  landing: readonly [number, number, number, number] | null;
}

export const createStreamState = (): StreamState => ({
  places: new Float32Array(STREAM_NODES * 4), motions: new Float32Array(STREAM_NODES * 4),
  min: [1, 1, 1], max: [-1, -1, -1], pressure: 0, step: 0, landing: null,
});

/** Outer edge of the stream, over its radius: beyond it the gas is left alone. */
export const STREAM_EDGE = 1.25;
export const STREAM_CORE = 0.45;

/** The longest flight of the recipe's shots, with room for the sway: a fixed clock keeps the nodes sliding, never jumping. */
export const longestFlight = (spec: StreamSpec, pitch = spec.pitch + spec.sway * 0.7): number =>
  flightTime(spec.nozzle, [spec.speed * Math.cos(spec.pitch), spec.speed * Math.sin(pitch), 0], spec.drag) * 1.04;

/**
 * Write the stream at `time` into `out`; `cell` keeps it at least as wide as the grid can hold.
 * `launch` tells how each packet left (the shots of the recipe, or the hand: fx/handheld.ts),
 * `longest` the seconds of flight its nodes cover.
 */
export function layStream(spec: StreamSpec, time: number, cell: number, out: StreamState, launch: (time: number) => Launch = shotLaunch(spec), longest = longestFlight(spec)): StreamState {
  const step = longest / (STREAM_NODES - 1);
  out.step = step;
  out.pressure = launch(time).pressure;
  out.landing = null;
  let above: Vec3 | null = null;
  for (let axis = 0; axis < 3; axis += 1) { out.min[axis] = Infinity; out.max[axis] = -Infinity; }
  for (let i = 0; i < STREAM_NODES; i += 1) {
    const age = i * step, left = time - age, o = i * 4;
    const { from, v: start, pressure } = launch(left);
    const { p, v } = flight(from, start, age, spec.drag);
    const landed = p[1] < STREAM_FLOOR;
    if (landed && above && !out.landing && pressure > 0.02) {
      const t = (above[1] - STREAM_FLOOR) / Math.max(1e-6, above[1] - p[1]);
      out.landing = [above[0] + (p[0] - above[0]) * t, above[2] + (p[2] - above[2]) * t, v[0], v[2]];
    }
    above = landed ? null : p;
    // Uneven packets: thick ones give the billows, thin ones tear the stream.
    const clump = 1 + 0.75 * wander(left * 11, 41) + 0.3 * wander(left * 27, 53);
    const own = spec.radius + spec.spread * age, radius = Math.max(own * (0.85 + 0.15 * clump), cell * 0.9);
    out.places[o] = p[0]; out.places[o + 1] = Math.max(p[1], STREAM_FLOOR); out.places[o + 2] = p[2]; out.places[o + 3] = radius;
    out.motions[o] = v[0]; out.motions[o + 1] = v[1]; out.motions[o + 2] = v[2];
    // Wider than its real self on a coarse grid: as much paler.
    const rate = landed || pressure <= 0.02 ? 0 : spec.fuel * pressure * Math.max(0.08, clump) * (spec.radius / own) * Math.min(1, own / radius);
    out.motions[o + 3] = rate;
    if (rate > 0) for (let axis = 0; axis < 3; axis += 1) {
      out.min[axis] = Math.min(out.min[axis], out.places[o + axis] - radius * STREAM_EDGE);
      out.max[axis] = Math.max(out.max[axis], out.places[o + axis] + radius * STREAM_EDGE);
    }
  }
  if (out.min[0] > out.max[0]) for (let axis = 0; axis < 3; axis += 1) { out.min[axis] = 1; out.max[axis] = -1; }
  return out;
}

/** CPU mirror of JetStreamNodes.sample(): weight 0…1, speed and fuel rate of the stream at `p`. */
export function streamAt(state: StreamState, p: Vec3): { weight: number; velocity: Vec3; rate: number } {
  let weight = 0, velocity: Vec3 = [0, 0, 0], rate = 0;
  if (p.some((x, axis) => x < state.min[axis] || x > state.max[axis])) return { weight, velocity, rate };
  const { places: a, motions: m } = state;
  for (let i = 0; i < STREAM_NODES - 1; i += 1) {
    const o = i * 4, n = o + 4;
    if (!(m[o + 3] > 0 && m[n + 3] > 0)) continue;
    const ba = [a[n] - a[o], a[n + 1] - a[o + 1], a[n + 2] - a[o + 2]], pa = [p[0] - a[o], p[1] - a[o + 1], p[2] - a[o + 2]];
    const t = clamp01((pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / Math.max(1e-9, ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2));
    const radius = a[o + 3] + (a[n + 3] - a[o + 3]) * t;
    const d = Math.hypot(pa[0] - ba[0] * t, pa[1] - ba[1] * t, pa[2] - ba[2] * t);
    const w = 1 - smooth((d / radius - STREAM_CORE) / (STREAM_EDGE - STREAM_CORE));
    if (w <= weight) continue;
    weight = w;
    velocity = [0, 1, 2].map((k) => m[o + k] + (m[n + k] - m[o + k]) * t) as unknown as Vec3;
    rate = m[o + 3] + (m[n + 3] - m[o + 3]) * t;
  }
  return { weight, velocity, rate };
}

/** What still burns where the stream has landed: it grows with the shot and dies within two seconds. */
export function splashBrush(spec: StreamSpec, time: number): FlameBrush {
  const v = launchVelocity(spec, Math.max(0, time)), hit = flightTime(spec.nozzle, v, spec.drag), left = time - hit;
  const [on, off] = spec.shot, t = left % (on + off);
  const before = left > on + off ? Math.exp(-off / 0.6) : 0;
  const level = left < 0 ? 0 : t < on ? Math.max(before * Math.exp(-t / 0.6), smooth(t / 0.5)) : Math.exp(-(t - on) / 0.6);
  // Aimed as during the shot: the tail that droops does not drag the fire back.
  const aim = launchVelocity({ ...spec, shot: [1e9, 1] }, Math.max(1, left)), at = flight(spec.nozzle, aim, flightTime(spec.nozzle, aim, spec.drag), spec.drag);
  const { radius, fuel } = spec.splash;
  return createBrush('jet-sol', {
    kind: 'fuel', shape: 'sphere', enabled: level > 0.02, a: [at.p[0], 0.1, at.p[2]], radius: radius * (0.5 + 0.5 * level), softness: radius * 0.8,
    fuelRate: fuel * level, heat: 0.95, speed: 2.2 * level, velocityResponse: 5, direction: [at.v[0], 0.8, at.v[2]], flicker: 0.8,
  });
}
