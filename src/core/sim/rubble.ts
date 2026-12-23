/**
 * C209: what a fallen group of logs becomes. Each log breaks into a few pieces, and the fall of every
 * piece (knocks, rolling, rest) is worked out once, on the CPU, when the scene is built: the fall of a
 * group always starts from the same place, only its date is decided on the GPU (collapse.ts). The images
 * then read the poses at « time since the fall »; nothing is simulated nor read back while it plays.
 *
 * Visual effect only: rods with two heavy ends, pushed out of the ground, of the logs that still stand
 * and of each other. No strength of materials, and one group ignores the pieces of the others.
 */
import type { CollapseGroup } from './collapse.ts';
import { logFrame } from './woodWetness.ts';
import type { SolidShape } from './solids.ts';
import type { Vec3 } from './emitters.ts';

export const RUBBLE = {
  /** Poses per second and seconds of fall kept; the last pose holds for ever. */
  rate: 60, seconds: 3,
  /** Steps of the solver between two poses. */
  substeps: 2,
  /** A house of one metre stands for a real one of four: things fall more slowly than on a desk (m/s²). */
  gravity: 3.2,
  /** Length left at each end of a long log, which breaks first where the walls held it (m). */
  stub: 0.16,
  /** Wanted length of the other pieces, and how far a break may stray (share of it). */
  piece: 0.3, stray: 0.5,
  /** Latest start of a log after the fall of its group (s): the roof gives way log after log. */
  stagger: 0.34,
  /** Speed given to the two ends of a piece as it breaks (m/s). */
  scatter: 0.42,
  friction: 0.45, bounce: 0.26,
  /** From here on time runs slower and slower, so that the last pose is a rest (s). */
  settle: 2.1,
  /** Slowest contact that counts as a knock, and the fastest a piece may go (m/s). */
  knock: 0.45, fastest: 4,
} as const;

export interface RubblePiece {
  /** Collapse group and log it comes from. */
  readonly group: number;
  readonly log: SolidShape;
  /** Part of the log, from −1 to 1 along its axis; `true` where that end is a break. */
  readonly from: number;
  readonly to: number;
  readonly broken: readonly [boolean, boolean];
  /** Middle of the piece before the fall. */
  readonly rest: Vec3;
}

/** A piece meets the ground or a standing log. */
export interface Knock { readonly group: number; readonly time: number; readonly point: Vec3; readonly power: number }

export interface Rubble {
  readonly pieces: readonly RubblePiece[];
  readonly frames: number;
  /** Two rows of RGBA per piece, one column per pose: middle of the piece, then rotation since the start (x, y, z, w). */
  readonly poses: Float32Array;
  readonly knocks: readonly Knock[];
  /** Per group: when half of it has hit something (s after the fall), 0 without a piece. */
  readonly landing: readonly number[];
}

type V = [number, number, number];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): V => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

type Quat = [number, number, number, number];
const quatMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** Shortest rotation from one unit vector to another. */
function quatBetween(a: Vec3, b: Vec3): Quat {
  const c = cross(a, b), w = 1 + dot(a, b);
  if (w < 1e-6) return [1, 0, 0, 0];
  const l = Math.hypot(c[0], c[1], c[2], w);
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}
const quatNormal = (q: Quat): Quat => { const l = Math.hypot(...q) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
export function rotate(q: readonly number[], v: Vec3): V {
  const u: V = [q[0], q[1], q[2]], t = cross(u, v).map((x) => 2 * x) as V, s = cross(u, t);
  return [v[0] + q[3] * t[0] + s[0], v[1] + q[3] * t[1] + s[1], v[2] + q[3] * t[2] + s[2]];
}

/** Breaks of a log, from −1 to 1, ends included: pieces of uneven lengths, never tiny. */
export function breakLog(log: SolidShape, seed: number): number[] {
  const { half } = logFrame(log), stray = (n: number) => RUBBLE.stray * (hash(seed * 7.3 + n) - 0.5);
  const inner = half - RUBBLE.stub, held = inner > RUBBLE.piece / 2, reach = held ? inner / half : 1;
  const count = Math.max(1, Math.round(2 * reach * half / RUBBLE.piece)), cuts = [-1];
  if (held) cuts.push(-reach + stray(20) * RUBBLE.stub / half);
  for (let i = 1; i < count; i += 1) cuts.push(reach * (-1 + (2 / count) * (i + stray(i))));
  if (held) cuts.push(reach + stray(21) * RUBBLE.stub / half);
  return [...cuts, 1];
}

/** Closest points of the segments p → p+u and q → q+v: `near.s`, `near.t`, and the vector from the second to the first. */
const near = { s: 0, t: 0, x: 0, y: 0, z: 0, far: 0 };
function closest(px: number, py: number, pz: number, ux: number, uy: number, uz: number, qx: number, qy: number, qz: number, vx: number, vy: number, vz: number): void {
  const wx = px - qx, wy = py - qy, wz = pz - qz;
  const a = ux * ux + uy * uy + uz * uz, b = ux * vx + uy * vy + uz * vz, c = vx * vx + vy * vy + vz * vz, d = ux * wx + uy * wy + uz * wz, e = vx * wx + vy * wy + vz * wz;
  const det = a * c - b * b;
  let s = det > 1e-10 ? clamp01((b * e - c * d) / det) : 0.5;
  const t = c > 1e-12 ? clamp01((b * s + e) / c) : 0;
  s = a > 1e-12 ? clamp01((b * t - d) / a) : 0;
  near.s = s; near.t = t;
  near.x = wx + ux * s - vx * t; near.y = wy + uy * s - vy * t; near.z = wz + uz * s - vz * t;
  near.far = Math.sqrt(near.x * near.x + near.y * near.y + near.z * near.z);
}

/** Fall of one group. `standing`: the solids that do not move. */
function fall(pieces: readonly RubblePiece[], standing: readonly SolidShape[], frames: number, write: (piece: number, frame: number, middle: Vec3, q: Quat) => void, onKnock: (knock: Knock) => void): void {
  const whole = 1 / (RUBBLE.rate * RUBBLE.substeps), n = pieces.length;
  // The log that lies furthest from the ground goes first, its neighbours follow.
  const order = [...new Set(pieces.map((piece) => piece.log))].sort((x, y) => logFrame(y).mid[1] - logFrame(x).mid[1]);
  // Two ends per piece, three coordinates per end: where they are, where they were, how fast they go.
  const p = new Float64Array(n * 6), old = new Float64Array(n * 6), v = new Float64Array(n * 6), length = new Float64Array(n), radius = new Float64Array(n), start = new Float64Array(n), mass = new Float64Array(n);
  const roll = new Float64Array(n), bounced = new Float64Array(n * 2), knocked = new Uint8Array(n * 2), axes: V[] = [], turns: Quat[] = pieces.map(() => [0, 0, 0, 1]);
  pieces.forEach((piece, i) => {
    const { mid, axis, half, radius: r } = logFrame(piece.log), seed = i * 13.7 + piece.group * 101.3;
    for (let e = 0; e < 2; e += 1) for (let c = 0; c < 3; c += 1) {
      p[i * 6 + e * 3 + c] = mid[c] + axis[c] * half * (e ? piece.to : piece.from);
      v[i * 6 + e * 3 + c] = (hash(seed + e * 3 + c + 1) - 0.5) * 2 * RUBBLE.scatter * (c === 1 ? 0.4 : 1);
    }
    axes.push([axis[0], axis[1], axis[2]]); length[i] = half * (piece.to - piece.from); radius[i] = r * 0.96; mass[i] = length[i] * r * r;
    start[i] = RUBBLE.stagger * (order.indexOf(piece.log) / Math.max(1, order.length - 1) * 0.8 + 0.2 * hash(seed + 9));
  });
  const heaviest = Math.max(...mass), walls = standing.filter((solid) => solid.shape === 'capsule'), boxes = standing.filter((solid) => solid.shape === 'box');
  // Middle and reach of each standing log, to leave out at once those that are far away.
  const wall = Float64Array.from(walls.flatMap(({ a, b, radius: r }) => [a[0], a[1], a[2], b[0] - a[0], b[1] - a[1], b[2] - a[2], r, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 2 + r]));

  let dt: number = whole;
  /** Pushes the point `s` of a piece by `push` along (nx, ny, nz), holds it back sideways and lets it roll. */
  const contact = (i: number, s: number, nx: number, ny: number, nz: number, push: number, time: number, fixed: boolean) => {
    const o = i * 6, w0 = 1 - s, w1 = s, spread = w0 * w0 + w1 * w1;
    const dx = w0 * (p[o] - old[o]) + w1 * (p[o + 3] - old[o + 3]), dy = w0 * (p[o + 1] - old[o + 1]) + w1 * (p[o + 4] - old[o + 4]), dz = w0 * (p[o + 2] - old[o + 2]) + w1 * (p[o + 5] - old[o + 5]);
    const normal = dx * nx + dy * ny + dz * nz, sx = dx - nx * normal, sy = dy - ny * normal, sz = dz - nz * normal, side = Math.sqrt(sx * sx + sy * sy + sz * sz);
    const held = side > 0 ? Math.min(1, RUBBLE.friction * Math.max(push, -normal) / side) : 0;
    // Only what stops the approach changes the speed; an overlap that was there before is undone without a kick.
    const stop = Math.min(push, Math.max(0, -normal)) / spread, undo = push / spread - stop;
    for (let e = 0; e < 2; e += 1) {
      const w = e ? w1 : w0, k = o + e * 3;
      p[k] += w * (nx * (stop + undo) - sx * held); p[k + 1] += w * (ny * (stop + undo) - sy * held); p[k + 2] += w * (nz * (stop + undo) - sz * held);
      old[k] += w * nx * undo; old[k + 1] += w * ny * undo; old[k + 2] += w * nz * undo;
    }
    const [ax, ay, az] = axes[i];
    roll[i] += (sx * (ay * nz - az * ny) + sy * (az * nx - ax * nz) + sz * (ax * ny - ay * nx)) / radius[i] * (1 - 0.5 * held);
    if (!fixed) return;
    const speed = -normal / dt, end = i * 2 + (s < 0.5 ? 0 : 1);
    if (speed > RUBBLE.knock * 0.4) bounced[end] = Math.max(bounced[end], speed * RUBBLE.bounce);
    if (speed > RUBBLE.knock && !knocked[end]) {
      knocked[end] = 1; const r = radius[i];
      onKnock({ group: pieces[i].group, time, power: speed * mass[i] / heaviest, point: [p[o] * w0 + p[o + 3] * w1 - nx * r, p[o + 1] * w0 + p[o + 4] * w1 - ny * r, p[o + 2] * w0 + p[o + 5] * w1 - nz * r] });
    }
  };
  pieces.forEach((piece, i) => write(i, 0, piece.rest, turns[i]));
  // Who may meet whom during one frame: found once per frame, wide enough for the fastest pieces.
  const nearWalls: number[][] = pieces.map(() => []), nearPieces: number[][] = pieces.map(() => []), margin = 1.2 * RUBBLE.fastest / RUBBLE.rate;
  const middle = (i: number, c: number) => (p[i * 6 + c] + p[i * 6 + 3 + c]) / 2;
  const within = (dx: number, dy: number, dz: number, most: number) => dx * dx + dy * dy + dz * dz < most * most;
  for (let frame = 1; frame < frames; frame += 1) {
    const late = frame / RUBBLE.rate;
    for (let i = 0; i < n; i += 1) {
      nearWalls[i].length = nearPieces[i].length = 0;
      if (late < start[i]) continue;
      const x = middle(i, 0), y = middle(i, 1), z = middle(i, 2), reach = length[i] / 2 + radius[i] + margin;
      for (let k = 0; k < wall.length; k += 11) if (within(x - wall[k + 7], y - wall[k + 8], z - wall[k + 9], reach + wall[k + 10])) nearWalls[i].push(k);
      for (let j = i + 1; j < n; j += 1) if (within(x - middle(j, 0), y - middle(j, 1), z - middle(j, 2), reach + length[j] / 2 + radius[j])) nearPieces[i].push(j);
    }
    for (let step = 0; step < RUBBLE.substeps; step += 1) {
      const time = (frame - 1) / RUBBLE.rate + (step + 1) * whole;
      dt = whole * Math.max(0.01, 1 - clamp01((time - RUBBLE.settle) / (RUBBLE.seconds - RUBBLE.settle)) ** 0.7);
      const calm = Math.exp(-0.35 * dt);
      for (let i = 0; i < n; i += 1) {
        const falls = time >= start[i];
        for (let k = i * 6; k < i * 6 + 6; k += 1) {
          old[k] = p[k];
          if (!falls) continue;
          v[k] = (v[k] - (k % 3 === 1 ? RUBBLE.gravity * dt : 0)) * calm;
          p[k] += v[k] * dt;
        }
      }
      for (let i = 0; i < n; i += 1) {
        if (time < start[i]) continue;
        const o = i * 6, r = radius[i];
        for (let s = 0; s <= 1; s += 0.5) {
          const x = p[o] * (1 - s) + p[o + 3] * s, y = p[o + 1] * (1 - s) + p[o + 4] * s, z = p[o + 2] * (1 - s) + p[o + 5] * s;
          if (y < r) contact(i, s, 0, 1, 0, r - y, time, true);
          for (const { a, b } of boxes) {
            // Out of a box by its nearest point; from inside, by the top: the boxes are bases.
            const ex = Math.max(0, Math.abs(x - a[0]) - b[0]) * Math.sign(x - a[0]), ey = Math.max(0, Math.abs(y - a[1]) - b[1]) * Math.sign(y - a[1]), ez = Math.max(0, Math.abs(z - a[2]) - b[2]) * Math.sign(z - a[2]);
            const far = Math.sqrt(ex * ex + ey * ey + ez * ez);
            if (far >= r) continue;
            if (far > 1e-6) contact(i, s, ex / far, ey / far, ez / far, r - far, time, true);
            else contact(i, s, 0, 1, 0, b[1] - (y - a[1]) + r, time, true);
          }
        }
        for (const k of nearWalls[i]) {
          closest(p[o], p[o + 1], p[o + 2], p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2], wall[k], wall[k + 1], wall[k + 2], wall[k + 3], wall[k + 4], wall[k + 5]);
          const push = r + wall[k + 6] - near.far;
          if (push <= 0) continue;
          // Sideways only: nothing stays on top of a wall that will burn away under it. On its axis, towards the side of the middle.
          const mx = middle(i, 0) - wall[k + 7], mz = middle(i, 2) - wall[k + 9], along = (mx * wall[k + 3] + mz * wall[k + 5]) / (wall[k + 3] ** 2 + wall[k + 5] ** 2 || 1);
          const ox = mx - along * wall[k + 3], oz = mz - along * wall[k + 5], flat = Math.hypot(ox, oz);
          if (flat > 1e-6) contact(i, near.s, ox / flat, 0, oz / flat, Math.min(push, 0.01), time, true);
        }
        for (const j of nearPieces[i]) {
          const q = j * 6;
          if (time < start[j]) continue;
          // Two pieces of one log touch by their break: they only meet once turned.
          if (pieces[i].log === pieces[j].log && time < start[i] + 0.3) continue;
          closest(p[o], p[o + 1], p[o + 2], p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2], p[q], p[q + 1], p[q + 2], p[q + 3] - p[q], p[q + 4] - p[q + 1], p[q + 5] - p[q + 2]);
          const { s, t, far } = near, push = Math.min(r + radius[j] - far, 0.006);
          if (push <= 0 || far < 1e-6) continue;
          const nx = near.x / far, ny = near.y / far, nz = near.z / far, share = mass[j] / (mass[i] + mass[j]);
          contact(i, s, nx, ny, nz, push * share, time, false);
          contact(j, t, -nx, -ny, -nz, push * (1 - share), time, false);
        }
        // The piece keeps its length.
        const dx = p[o + 3] - p[o], dy = p[o + 4] - p[o + 1], dz = p[o + 5] - p[o + 2], now = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, k = (now - length[i]) / now / 2;
        p[o] += dx * k; p[o + 1] += dy * k; p[o + 2] += dz * k; p[o + 3] -= dx * k; p[o + 4] -= dy * k; p[o + 5] -= dz * k;
      }
      for (let i = 0; i < n; i += 1) {
        if (time < start[i]) continue;
        const o = i * 6;
        for (let k = o; k < o + 6; k += 1) v[k] = Math.max(-RUBBLE.fastest, Math.min(RUBBLE.fastest, (p[k] - old[k]) / dt));
        for (let e = 0; e < 2; e += 1) { if (bounced[i * 2 + e] > 0) v[o + e * 3 + 1] = Math.max(v[o + e * 3 + 1], bounced[i * 2 + e]); bounced[i * 2 + e] = 0; }
        const axis = unit([p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]]), half = roll[i] / 2, sin = Math.sin(half);
        turns[i] = quatNormal(quatMul([axis[0] * sin, axis[1] * sin, axis[2] * sin, Math.cos(half)], quatMul(quatBetween(axes[i], axis), turns[i])));
        axes[i] = axis; roll[i] = 0;
      }
    }
    for (let i = 0; i < n; i += 1) { const o = i * 6; write(i, frame, [(p[o] + p[o + 3]) / 2, (p[o + 1] + p[o + 4]) / 2, (p[o + 2] + p[o + 5]) / 2], turns[i]); }
  }
}

/** Every group of a recipe, each one alone: the others may stand or lie, nobody knows beforehand. */
export function buildRubble(solids: readonly SolidShape[], groups: readonly CollapseGroup[]): Rubble {
  const inGroup = (solid: SolidShape, group: CollapseGroup) => solid.tag !== undefined && group.members.includes(solid.tag);
  const frames = Math.round(RUBBLE.rate * RUBBLE.seconds), pieces: RubblePiece[] = [], knocks: Knock[] = [];
  const standing = solids.filter((solid) => !groups.some((group) => inGroup(solid, group)));
  groups.forEach((group, g) => {
    for (const [index, log] of solids.entries()) {
      if (!inGroup(log, group) || log.shape !== 'capsule') continue;
      const cuts = breakLog(log, index + 1), { mid, axis, half } = logFrame(log);
      for (let i = 1; i < cuts.length; i += 1) {
        const at = (cuts[i - 1] + cuts[i]) / 2 * half;
        pieces.push({ group: g, log, from: cuts[i - 1], to: cuts[i], broken: [i > 1, i < cuts.length - 1], rest: [mid[0] + axis[0] * at, mid[1] + axis[1] * at, mid[2] + axis[2] * at] });
      }
    }
  });
  const poses = new Float32Array(frames * pieces.length * 2 * 4);
  const landing = groups.map((_, g) => {
    const first = pieces.findIndex((piece) => piece.group === g);
    if (first < 0) return 0;
    const from = knocks.length;
    fall(pieces.filter((piece) => piece.group === g), standing, frames, (i, frame, middle, q) => {
      const row = (first + i) * 2;
      poses.set(middle, (row * frames + frame) * 4);
      poses.set(q, ((row + 1) * frames + frame) * 4);
    }, (event) => knocks.push(event));
    const mine = knocks.slice(from).sort((a, b) => a.time - b.time);
    let left = mine.reduce((sum, event) => sum + event.power, 0) / 2;
    return mine.find((event) => (left -= event.power) <= 0)?.time ?? 0;
  });
  return { pieces, frames, poses, knocks, landing };
}
