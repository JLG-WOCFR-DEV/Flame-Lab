/**
 * F01 trial: sheets of paper thrown in the fire (CPU only, no GPU state, no readback).
 * Each sheet carries a small surface grid, independent of the 3D grid. A cell browns
 * by patches where the heat rises, catches, burns, chars and turns to grey ash; the
 * burnt sheet keeps its shape, crumples, sags, then crumbles. The same grid drives the
 * picture (one compact texture) and the flames (fuel brushes over the burning cells).
 * Motion is prepared, not simulated cloth. Every effect is visual: no real temperature.
 */
import { createBrush, type FlameBrush, type Vec3 } from './emitters.ts';
import type { SolidShape } from './solids.ts';

export const PAPER_CELLS = 64;
export const MAX_SHEETS = 3;
/** Brushes one sheet may hold while it burns. */
export const SHEET_BRUSHES = 2;
export const SHEET_WIDTH = 0.24, SHEET_HEIGHT = 0.34;
export const FALL_SECONDS = 0.95;
/** Life of the ash after the last flame, then its crumbling (seconds). */
export const ASH_SECONDS = 12, CRUMBLE_SECONDS = 5;
export const MAX_FLAKES = 64;

const COUNT = PAPER_CELLS * PAPER_CELLS;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1]. */
export function paperNoise(x: number, y: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j, seed), hash(i + 1, j, seed), a), mix(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), a), b);
}

/** Relative heat a point receives from the fuel brushes (0 far away, about 1 over a log). Estimate, not a field read. */
export function heatAt(p: Vec3, sources: readonly FlameBrush[], fire: number): number {
  let heat = 0;
  for (const s of sources) {
    if (s.kind !== 'fuel' || !s.enabled) continue;
    let x = s.a[0], y = s.a[1], z = s.a[2];
    if (s.shape === 'capsule') {
      const bx = s.b[0] - x, by = s.b[1] - y, bz = s.b[2] - z;
      const t = clamp01(((p[0] - x) * bx + (p[1] - y) * by + (p[2] - z) * bz) / Math.max(1e-9, bx * bx + by * by + bz * bz));
      x += bx * t; y += by * t; z += bz * t;
    }
    const dy = p[1] - y, side = Math.hypot(p[0] - x, p[2] - z);
    heat += Math.exp(-((side / 0.15) ** 2)) * (dy < 0 ? Math.exp(dy / 0.08) : Math.exp(-dy / 0.5));
  }
  return Math.min(1.5, heat) * Math.max(0, Math.min(1.5, fire));
}

export interface PaperFlake { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; phase: number }

/** Flame strength of a cell over its burning life (0…1): quick rise, slower fall. */
export const flameOf = (b: number) => b <= 0 || b >= 1 ? 0 : smooth(0, 0.18, b) * (1 - smooth(0.45, 1, b));

export class PaperSheet {
  readonly seed: number;
  /** Browning 0…1 (catches at 1), burning life 0…1, ash 0…1, per cell. */
  readonly scorch = new Float32Array(COUNT);
  readonly burn = new Float32Array(COUNT);
  readonly ash = new Float32Array(COUNT);
  private readonly patch = new Float32Array(COUNT);
  private readonly pace = new Float32Array(COUNT);
  readonly hole = new Float32Array(COUNT);
  private readonly heat = new Float32Array(COUNT);
  /** RGBA8 picture of the state: scorch, burning life, ash, hole. */
  readonly pixels = new Uint8Array(COUNT * 4);
  version = 1;
  age = 0;
  /** Seconds since the last flame went out on a burnt sheet, or -1. */
  ashAge = -1;
  burning = 0;
  burnt = 0;
  flame = 0;
  private lit = false;
  private steps = 0;
  private readonly rest: Vec3;
  private readonly right: Vec3;
  private readonly toward: Vec3;
  private readonly solids: readonly SolidShape[];

  constructor(seed: number, rest: Vec3, yaw: number, solids: readonly SolidShape[]) {
    this.seed = seed; this.rest = rest; this.solids = solids;
    this.toward = [Math.sin(yaw), 0, Math.cos(yaw)];
    this.right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    for (let j = 0; j < PAPER_CELLS; j += 1) for (let i = 0; i < PAPER_CELLS; i += 1) {
      const c = i + PAPER_CELLS * j, u = i / PAPER_CELLS, v = j / PAPER_CELLS;
      // Broad blotches, then a finer grain: the sheet browns by patches, never evenly.
      const blotch = paperNoise(u * 4.5, v * 6, seed), grain = paperNoise(u * 17, v * 23, seed + 1);
      this.patch[c] = 0.18 + 1.5 * smooth(0.35, 0.95, blotch * 0.75 + grain * 0.25) ;
      this.pace[c] = 0.75 + 0.6 * paperNoise(u * 9, v * 12, seed + 2);
      const rim = Math.min(u, 1 - u, v, 1 - v);
      const thin = paperNoise(u * 8, v * 11, seed + 3) * 0.72 + paperNoise(u * 25, v * 33, seed + 4) * 0.28 + 0.3 * (1 - smooth(0, 0.09, rim)) * paperNoise(u * 6 + 9, v * 8, seed + 6);
      this.hole[c] = smooth(0.7, 0.8, thin);
    }
    this.encode();
  }

  get landed(): boolean { return this.age >= FALL_SECONDS; }
  /** 0 whole … 1 gone, at the very end of the ash. */
  get crumble(): number { return this.ashAge < ASH_SECONDS ? 0 : clamp01((this.ashAge - ASH_SECONDS) / CRUMBLE_SECONDS); }
  get done(): boolean { return this.crumble >= 1; }

  /** Burnt share around (u, v), bilinear; drives the local crumpling. */
  private burntAt(u: number, v: number): number {
    const x = clamp01(u) * (PAPER_CELLS - 1), y = clamp01(v) * (PAPER_CELLS - 1);
    const i = Math.min(PAPER_CELLS - 2, Math.floor(x)), j = Math.min(PAPER_CELLS - 2, Math.floor(y)), c = i + PAPER_CELLS * j;
    return mix(mix(this.burn[c], this.burn[c + 1], x - i), mix(this.burn[c + PAPER_CELLS], this.burn[c + PAPER_CELLS + 1], x - i), y - j);
  }

  /** Curl of the burnt sheet along its normal: each corner rolls its own way, the top folds forward. */
  private curl(u: number, v: number): number {
    const corner = (x: number, y: number, k: number) => (0.075 * hash(k, 1, this.seed) - 0.015) * Math.max(0, 1 - Math.hypot(u - x, v - y) / 0.55) ** 1.6;
    return corner(0, 1, 1) + corner(1, 1, 2) + corner(0, 0, 3) + corner(1, 0, 4) + 0.085 * smooth(0.45, 1.05, v + 0.25 * (u - 0.5) * (hash(5, 1, this.seed) - 0.5)) ** 1.5;
  }

  /** World position of the sheet at (u, v): prepared fall, then the leaning rest pose, pushed out of the logs. */
  position(u: number, v: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
    const { right: r, toward: d, rest, seed } = this;
    const t = clamp01(this.age / FALL_SECONDS), left = 1 - t * t * (1.6 - 0.6 * t);
    const sag = this.ashAge < 0 ? 0 : smooth(0, ASH_SECONDS, this.ashAge);
    const local = this.burntAt(u, v);
    const tilt = 1.02 - 0.7 * sag - 0.2 * this.burnt + left * (0.9 * Math.sin(this.age * 7.5 + seed) - 1.1);
    const roll = left * 0.55 * Math.sin(this.age * 9 + seed * 1.7);
    const shrink = 1 - 0.14 * this.burnt - 0.06 * sag;
    const s = Math.sin(tilt), k = Math.cos(tilt), cr = Math.cos(roll), sr = Math.sin(roll);
    let a = (u - 0.5) * SHEET_WIDTH * shrink;
    const x2 = (2 * u - 1) ** 2;
    // The burnt top folds down on itself, unevenly; later the whole sheet settles.
    const fold = smooth(0.5, 1, v) * (0.045 + 0.05 * paperNoise(u * 3.2, 1, seed + 9)) * this.burnt + smooth(0.3, 1, v) * 0.05 * sag + 0.05 * this.burnt * x2 * smooth(0.55, 1, v);
    const b = (v - 0.5) * SHEET_HEIGHT * shrink - fold;
    // Along the normal: a soft bow, then the curl of the burnt parts and their wrinkles.
    let n = 0.018 * x2 + 0.03 * left * Math.sin(v * 5 + this.age * 11);
    const w1 = paperNoise(u * 5, v * 7, seed + 7) - 0.5, w2 = paperNoise(u * 13, v * 17, seed + 8) - 0.5;
    n += local * (0.075 * w1 + 0.03 * w2) + this.burnt * this.curl(u, v) * (1 - 1.7 * sag) + 0.006 * w1;
    a *= 1 - 0.1 * local * x2;
    // T: up the sheet, leaning back from the viewer; N: its face, toward the viewer and up.
    const tx = -d[0] * k, ty = s, tz = -d[2] * k, nx = d[0] * s, ny = k, nz = d[2] * s;
    const ar = a * cr, at = b + a * sr;
    const lift = left * 0.62 + 0.14 * Math.sin(Math.PI * t) * left;
    let x = rest[0] + d[0] * 0.75 * left + r[0] * (ar + 0.16 * left * Math.sin(this.age * 6 + seed)) + tx * at + nx * n;
    let y = rest[1] + lift - 0.07 * sag + ty * at + ny * n;
    let z = rest[2] + d[2] * 0.75 * left + r[2] * (ar + 0.16 * left * Math.sin(this.age * 6 + seed)) + tz * at + nz * n;
    for (const solid of this.solids) {
      if (solid.shape !== 'capsule') continue;
      const bx = solid.b[0] - solid.a[0], by = solid.b[1] - solid.a[1], bz = solid.b[2] - solid.a[2];
      const q = clamp01(((x - solid.a[0]) * bx + (y - solid.a[1]) * by + (z - solid.a[2]) * bz) / Math.max(1e-9, bx * bx + by * by + bz * bz));
      const px = x - solid.a[0] - bx * q, py = y - solid.a[1] - by * q, pz = z - solid.a[2] - bz * q;
      const distance = Math.hypot(px, py, pz), reach = solid.radius + 0.008;
      // Smooth maximum: the sheet drapes over the log instead of creasing along it.
      const soft = 0.024, h = clamp01(0.5 + 0.5 * (reach - distance) / soft);
      if (h > 0 && distance > 1e-6) { const g = (mix(distance, reach, h) + soft * h * (1 - h)) / distance - 1; x += px * g; y += py * g; z += pz * g; }
    }
    out[0] = x; out[1] = Math.max(0.004, y); out[2] = z;
    return out;
  }

  /** One simulated step; `heat` is the relative heat at a world point. */
  step(dt: number, heat: (p: Vec3) => number): void {
    if (!(dt > 0)) return;
    this.age += dt;
    if (this.ashAge >= 0) { this.ashAge += dt; }
    const n = PAPER_CELLS, { scorch, burn, ash, patch, pace } = this;
    if (this.landed) {
      // The received heat varies slowly: one cell in 16 every fourth step, spread over its block.
      if (this.ashAge < 0 && this.steps++ % 4 === 0) {
        for (let j = 0; j < n; j += 4) for (let i = 0; i < n; i += 4) {
          const q = heat(this.position((i + 2) / n, (j + 2) / n));
          const value = Number.isFinite(q) ? Math.max(0, q) : 0;
          for (let y = 0; y < 4; y += 1) for (let x = 0; x < 4; x += 1) this.heat[i + x + n * (j + y)] = value;
        }
      }
      let burning = 0, burnt = 0, flame = 0;
      for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
        const c = i + n * j;
        if (burn[c] > 0) {
          burn[c] = Math.min(1, burn[c] + dt / (1.5 * pace[c]));
          if (burn[c] >= 1) ash[c] = Math.min(1, ash[c] + dt / (2.6 * pace[c]));
        } else if (this.ashAge < 0) {
          let rate = 0.27 * this.heat[c] * patch[c];
          // Burning neighbours: the flame climbs faster than it goes down.
          const l = i > 0 ? flameOf(burn[c - 1]) : 0, m = i < n - 1 ? flameOf(burn[c + 1]) : 0;
          const below = j > 0 ? flameOf(burn[c - n]) : 0, above = j < n - 1 ? flameOf(burn[c + n]) : 0;
          rate += (4.5 * (l + m) + 8 * below + 2.5 * above) * (0.25 + 0.9 * patch[c]);
          // Cold paper away from any flame cools instead of browning for ever.
          if (rate > 0) scorch[c] = Math.min(1, scorch[c] + dt * rate);
          if (scorch[c] >= 1) burn[c] = 1e-3;
        }
        const f = flameOf(burn[c]);
        flame += f;
        if (burn[c] > 0 && burn[c] < 1) burning += 1;
        burnt += burn[c];
      }
      this.burning = burning; this.burnt = burnt / COUNT; this.flame = flame / COUNT;
      if (burning > 0) this.lit = true;
      // Nothing burns any more on a sheet that caught: what is left is ash.
      if (this.lit && burning === 0 && this.ashAge < 0) this.ashAge = 0;
      if (this.ashAge < 6) this.encode();
    }
  }

  private encode(): void {
    const { pixels, scorch, burn, ash, hole } = this;
    for (let c = 0, k = 0; c < COUNT; c += 1, k += 4) {
      pixels[k] = 255 * scorch[c]; pixels[k + 1] = 255 * burn[c]; pixels[k + 2] = 255 * ash[c];
      pixels[k + 3] = 255 * hole[c] * smooth(0.55, 1, burn[c]);
    }
    this.version += 1;
  }

  /** Fuel over the burning cells: at most `room` capsules, lower and upper halves of the flames. */
  brushes(id: number, room: number): FlameBrush[] {
    const count = Math.min(SHEET_BRUSHES, room);
    if (this.flame < 2e-3 || count < 1) return [];
    const n = PAPER_CELLS;
    let total = 0, meanV = 0;
    for (let c = 0; c < COUNT; c += 1) { const f = flameOf(this.burn[c]); total += f; meanV += f * Math.floor(c / n); }
    if (total <= 0) return [];
    meanV /= total;
    const out: FlameBrush[] = [];
    for (let half = 0; half < count; half += 1) {
      let w = 0, su = 0, sv = 0, uu = 0;
      for (let j = 0; j < n; j += 1) {
        if (count === 2 && (j < meanV) !== (half === 0)) continue;
        for (let i = 0; i < n; i += 1) { const f = flameOf(this.burn[i + n * j]); if (f > 0) { w += f; su += f * i; sv += f * j; uu += f * i * i; } }
      }
      if (w < 2) continue;
      const u = su / w / n, v = sv / w / n, spread = Math.sqrt(Math.max(0, uu / w - (su / w) ** 2)) / n;
      const a = this.position(clamp01(u - spread * 1.4), v), b = this.position(clamp01(u + spread * 1.4), v);
      // The lower flames lick the face the viewer sees; the upper ones wrap the sheet.
      const front = half === 0 ? 0.045 : 0.02;
      for (const p of [a, b]) { p[0] += this.toward[0] * front; p[1] += front * 0.4; p[2] += this.toward[2] * front; }
      out.push(createBrush(`papier-${id}-${half}`, {
        kind: 'fuel', shape: 'capsule', a, b, radius: 0.03 + 0.02 * smooth(0, 0.2, w / COUNT), softness: 0.04,
        fuelRate: 17 * Math.sqrt(Math.min(1, w / COUNT / 0.18)), heat: 1.1, flicker: 0.5,
      }));
    }
    return out;
  }
}

export class PaperFire {
  readonly sheets: PaperSheet[] = [];
  readonly flakes: PaperFlake[] = [];
  private thrown = 0;
  private flakeDebt = 0;
  private flakeCount = 0;

  /** Throw a sheet so that it leans on the logs, facing `yaw` (camera azimuth). False when three are alive. */
  throw(center: Vec3, yaw: number, solids: readonly SolidShape[]): boolean {
    if (this.sheets.length >= MAX_SHEETS || !center.every(Number.isFinite)) return false;
    const n = this.thrown++, side = [0, 0.17, -0.16][n % 3], angle = (Number.isFinite(yaw) ? yaw : 0) + [0.06, -0.22, 0.24][n % 3];
    const d = [Math.sin(angle), Math.cos(angle)], r = [d[1], -d[0]];
    this.sheets.push(new PaperSheet(11 + n * 17, [center[0] + d[0] * 0.1 + r[0] * side, center[1] + 0.28, center[2] + d[1] * 0.1 + r[1] * side], angle, solids));
    return true;
  }

  update(dt: number, sources: readonly FlameBrush[], fire: number, room: number): FlameBrush[] {
    const out: FlameBrush[] = [];
    if (!(dt > 0) || (this.sheets.length === 0 && this.flakes.length === 0)) return out;
    for (const sheet of this.sheets) sheet.step(dt, (p) => heatAt(p, sources, fire));
    for (let i = this.sheets.length - 1; i >= 0; i -= 1) if (this.sheets[i].done) this.sheets.splice(i, 1);
    const burning = this.sheets.filter((s) => s.flame > 2e-3);
    burning.forEach((sheet, k) => out.push(...sheet.brushes(sheet.seed, Math.floor((room - out.length) / (burning.length - k)))));
    this.updateFlakes(dt, burning);
    return out;
  }

  private updateFlakes(dt: number, burning: readonly PaperSheet[]): void {
    for (let i = this.flakes.length - 1; i >= 0; i -= 1) {
      const f = this.flakes[i];
      f.age += dt;
      if (f.age >= f.life) { this.flakes.splice(i, 1); continue; }
      // Prepared updraft: fast over the fire, dying with height, with a slow swirl.
      const rise = 1.15 * Math.exp(-Math.max(0, f.y - 0.5) / 0.9) - 0.12, k = 1 - Math.exp(-4 * dt);
      f.vx += (0.2 * Math.sin(f.age * 3.1 + f.phase) - f.vx) * k;
      f.vz += (0.2 * Math.cos(f.age * 2.7 + f.phase * 1.3) - f.vz) * k;
      f.vy += (rise - f.vy) * k;
      f.x += f.vx * dt; f.y = Math.max(0.004, f.y + f.vy * dt); f.z += f.vz * dt;
    }
    for (const sheet of burning) {
      this.flakeDebt += dt * 34 * Math.min(1, sheet.flame / 0.2);
      while (this.flakeDebt >= 1) {
        this.flakeDebt -= 1;
        if (this.flakes.length >= MAX_FLAKES) continue;
        const k = this.flakeCount++;
        // First burning cell from a hashed start: no search over the whole sheet in the usual case.
        const start = Math.floor(hash(k, 3, sheet.seed) * COUNT);
        let c = -1;
        for (let s = 0; s < COUNT; s += 37) { const at = (start + s) % COUNT; if (sheet.burn[at] > 0.3 && sheet.burn[at] < 1) { c = at; break; } }
        if (c < 0) continue;
        const [x, y, z] = sheet.position((c % PAPER_CELLS) / PAPER_CELLS, Math.floor(c / PAPER_CELLS) / PAPER_CELLS);
        this.flakes.push({ x, y, z, vx: 0, vy: 0.35, vz: 0, age: 0, life: 1.6 + 1.8 * hash(k, 5, 1), size: 0.003 + 0.009 * hash(k, 7, 2) ** 2, phase: 6.283 * hash(k, 9, 3) });
      }
    }
  }

  clear(): void { this.sheets.length = 0; this.flakes.length = 0; this.thrown = 0; this.flakeDebt = 0; this.flakeCount = 0; }
}
