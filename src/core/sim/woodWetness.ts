/**
 * C171.3: water left on a log, in the log's own frame (C171.0: two crossing
 * logs share 21 % of their grid cells, so a wetness carried by the grid could
 * not tell which one is wet). One small surface grid per log, CPU only,
 * deterministic, uploaded to the GPU as one compact texture when it changes.
 *
 * Texture of one log, `WET_WIDTH` × `WET.sectors` texels:
 *   u ∈ [0, rings)                  sawn end A, from its centre to its rim;
 *   u ∈ [rings, rings + segments)   bark, along the axis from end A to end B;
 *   u ∈ [rings + segments, width)   sawn end B, from its rim to its centre;
 *   v                               angle around the axis (wraps).
 * Logs sit side by side along u; v repeats. Texel centres at i + 0.5.
 *
 * The same value is read by the log material (darker, glossier bark, glow
 * dimmed) and by the GPU pyrolysis (heating and release held back), so the
 * colour, the glow and the emission follow one zone. Visual effects only.
 */
import type { Vec3 } from './emitters.ts';

export const WET = Object.freeze({
  segments: 32,
  sectors: 16,
  rings: 4,
  /** A point is on a sawn end within this share of the radius (bark beyond). */
  capRadius: 0.85,
  /** …and within this share of the radius of the end plane. */
  capDepth: 0.15,
  /** Deposit per second per unit of water brush strength at the centre of the footprint. */
  gain: 0.08,
  /** Upper bound of the deposit of one simulated step. */
  perStep: 0.05,
  /** Footprint: Gaussian of standard deviation `spread` × the brush radius. */
  spread: 0.5,
  /** Texels whose normal is not turned towards the impact normal by at least this cosine stay dry. */
  exposure: 0.2,
  /** Drying (wetness lost per simulated second, uniform: the CPU does not know where the wood is hot). */
  dryRate: 0.01,
});

export const WET_WIDTH = WET.rings * 2 + WET.segments;

/** A log in its own frame: middle, unit axis, two unit radial axes, half-length of the drawn model, radius. */
export interface LogFrame {
  readonly mid: Vec3;
  readonly axis: Vec3;
  readonly e1: Vec3;
  readonly e2: Vec3;
  readonly half: number;
  readonly radius: number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => scale(a, 1 / Math.hypot(a[0], a[1], a[2]));

/**
 * Frame of a capsule log drawn with the C55 model: the model ends at
 * (length + radius) / 2 from the middle (placeCapsuleProp).
 */
export function logFrame(solid: { readonly a: Vec3; readonly b: Vec3; readonly radius: number }): LogFrame {
  const along = sub(solid.b, solid.a);
  const length = Math.hypot(along[0], along[1], along[2]);
  if (!(length > 1e-6) || !(solid.radius > 0)) throw new RangeError('Bûche dégénérée.');
  const axis = unit(along);
  const helper: Vec3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e1 = unit(cross(helper, axis));
  const e2 = cross(axis, e1);
  return { mid: scale(add(solid.a, solid.b), 0.5), axis, e1, e2, half: (length + solid.radius) / 2, radius: solid.radius };
}

/** Continuous texel coordinates (u, v) of a world point in the texture of its log. */
export function wetCoord(frame: LogFrame, p: Vec3): [number, number] {
  const d = sub(p, frame.mid);
  const x = dot(d, frame.axis);
  const c1 = dot(d, frame.e1), c2 = dot(d, frame.e2);
  const rho = Math.hypot(c1, c2) / frame.radius;
  const turn = Math.atan2(c2, c1) / (2 * Math.PI);
  const v = (turn - Math.floor(turn)) * WET.sectors;
  const end = frame.half - WET.capDepth * frame.radius;
  const disc = Math.min(1, rho / WET.capRadius);
  let u: number;
  if (x < -end && rho < WET.capRadius) u = disc * WET.rings;
  else if (x > end && rho < WET.capRadius) u = WET.rings + WET.segments + (1 - disc) * WET.rings;
  else u = WET.rings + Math.min(1, Math.max(0, (x + frame.half) / (2 * frame.half))) * WET.segments;
  return [u, v];
}

/** Surface point and outward normal represented by texel (i, j) of a log. */
export function texelSurface(frame: LogFrame, i: number, j: number): { point: Vec3; normal: Vec3 } {
  const angle = (j + 0.5) / WET.sectors * 2 * Math.PI;
  const radial = add(scale(frame.e1, Math.cos(angle)), scale(frame.e2, Math.sin(angle)));
  const { rings, segments, capRadius } = WET;
  if (i < rings) {
    const rho = (i + 0.5) / rings * capRadius;
    return { point: add(add(frame.mid, scale(frame.axis, -frame.half)), scale(radial, rho * frame.radius)), normal: scale(frame.axis, -1) };
  }
  if (i >= rings + segments) {
    const rho = (1 - (i - rings - segments + 0.5) / rings) * capRadius;
    return { point: add(add(frame.mid, scale(frame.axis, frame.half)), scale(radial, rho * frame.radius)), normal: frame.axis };
  }
  const x = -frame.half + (i - rings + 0.5) / segments * 2 * frame.half;
  return { point: add(add(frame.mid, scale(frame.axis, x)), scale(radial, frame.radius)), normal: radial };
}

/** Wetness of every log, 0 (dry) … 1 (soaked), and its 8-bit image for the GPU. */
export class WoodWetness {
  readonly frames: readonly LogFrame[];
  /** Prop index of each log (the `piece-<n>` of the aim). */
  readonly pieces: readonly number[];
  readonly width: number;
  readonly height = WET.sectors;
  /** Texels, log after log along u: index = j × width + log × WET_WIDTH + i. */
  readonly values: Float32Array;
  /** 8-bit copy uploaded to the GPU (r8unorm); `revision` grows when it changes. */
  readonly bytes: Uint8Array;
  revision = 0;
  private readonly surface: { point: Vec3; normal: Vec3 }[][];

  constructor(logs: readonly { piece: number; frame: LogFrame }[]) {
    this.frames = logs.map((log) => log.frame);
    this.pieces = logs.map((log) => log.piece);
    this.width = Math.max(1, logs.length) * WET_WIDTH;
    this.values = new Float32Array(this.width * this.height);
    this.bytes = new Uint8Array(this.width * this.height);
    this.surface = this.frames.map((frame) => {
      const texels: { point: Vec3; normal: Vec3 }[] = [];
      for (let j = 0; j < WET.sectors; j += 1) for (let i = 0; i < WET_WIDTH; i += 1) texels.push(texelSurface(frame, i, j));
      return texels;
    });
  }

  /** Log index of a `piece-<n>` aim id, or -1. */
  logOf(id: string): number {
    const match = /^piece-(\d+)$/.exec(id);
    return match ? this.pieces.indexOf(Number(match[1])) : -1;
  }

  /**
   * One step of water on log `log`, centred on the impact (world point and
   * normal) with the brush strength and radius. Only texels turned towards the
   * impact are wetted; the deposit of one step is bounded. True if anything changed.
   */
  deposit(log: number, point: Vec3, normal: Vec3, strength: number, radius: number, dt: number): boolean {
    if (log < 0 || log >= this.frames.length || !(strength > 0) || !(dt > 0) || !(radius > 0)) return false;
    const sigma = radius * WET.spread;
    const scaleOf = -1 / (2 * sigma * sigma);
    const texels = this.surface[log];
    let changed = false;
    for (let k = 0; k < texels.length; k += 1) {
      const texel = texels[k];
      if (dot(texel.normal, normal) < WET.exposure) continue;
      const d = sub(texel.point, point);
      const weight = Math.exp(dot(d, d) * scaleOf);
      const amount = Math.min(WET.perStep, WET.gain * strength * dt * weight);
      if (amount < 1e-6) continue;
      const index = (k / WET_WIDTH | 0) * this.width + log * WET_WIDTH + k % WET_WIDTH;
      const next = Math.min(1, this.values[index] + amount);
      if (next !== this.values[index]) { this.values[index] = next; changed = true; }
    }
    return changed;
  }

  /** Uniform drying over `dt` simulated seconds. True if anything changed. */
  dry(dt: number): boolean {
    const loss = WET.dryRate * dt;
    let changed = false;
    for (let i = 0; i < this.values.length; i += 1) {
      if (this.values[i] <= 0) continue;
      this.values[i] = Math.max(0, this.values[i] - loss);
      changed = true;
    }
    return changed;
  }

  clear(): void {
    this.values.fill(0);
    this.sync();
  }

  /** C176.2: dry one log (a fresh one takes its place). */
  clearLog(log: number): void {
    for (let j = 0; j < this.height; j += 1) this.values.fill(0, j * this.width + log * WET_WIDTH, j * this.width + (log + 1) * WET_WIDTH);
  }

  /** Refresh the 8-bit copy; true (and a new revision) only when a byte changed. */
  sync(): boolean {
    let changed = false;
    for (let i = 0; i < this.values.length; i += 1) {
      const byte = Math.round(Math.min(1, Math.max(0, this.values[i])) * 255);
      if (byte !== this.bytes[i]) { this.bytes[i] = byte; changed = true; }
    }
    if (changed) this.revision += 1;
    return changed;
  }

  /**
   * The value the GPU reads at a world point of log `log`: bilinear over the
   * 8-bit copy, u clamped to the log's texels, v wrapping (CPU mirror of the
   * linear sampler).
   */
  sample(log: number, p: Vec3): number {
    const [u, v] = wetCoord(this.frames[log], p);
    const x = Math.min(WET_WIDTH - 0.5, Math.max(0.5, u)) - 0.5;
    const y = v - 0.5;
    const i0 = Math.floor(x), j0 = Math.floor(y);
    const fx = x - i0, fy = y - j0;
    const at = (i: number, j: number) => {
      const jj = ((j % this.height) + this.height) % this.height;
      const ii = Math.min(WET_WIDTH - 1, Math.max(0, i));
      return this.bytes[jj * this.width + log * WET_WIDTH + ii] / 255;
    };
    return (at(i0, j0) * (1 - fx) + at(i0 + 1, j0) * fx) * (1 - fy) + (at(i0, j0 + 1) * (1 - fx) + at(i0 + 1, j0 + 1) * fx) * fy;
  }

  /** Index of the log whose surface is nearest to `p` (capsule distance), the one whose wetness applies there (C176.2: among the first `count`). */
  nearest(p: Vec3, count = this.frames.length): number {
    let best = 0, distance = Infinity;
    this.frames.forEach((frame, log) => {
      if (log >= count) return;
      const d = sub(p, frame.mid);
      const x = Math.min(frame.half, Math.max(-frame.half, dot(d, frame.axis)));
      const r = sub(d, scale(frame.axis, x));
      const gap = Math.hypot(r[0], r[1], r[2]) - frame.radius;
      if (gap < distance) { distance = gap; best = log; }
    });
    return best;
  }
}
