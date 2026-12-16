/**
 * F01 trial (iteration 2): sheets of paper thrown in the fire (CPU only, no GPU state,
 * no readback). Each sheet carries a 64 × 64 surface grid independent of the 3D grid:
 * dry paper → patchy brown scorch → burning front with ember rim → matte grey crumpled
 * ash that keeps a broad, intact silhouette before gently settling and crumbling.
 * The same grid drives the sheet surface, the sharp foreground flame ribbons and the
 * volumetric solver fuel brushes. Motion is prepared, not simulated cloth. Visual only.
 */
import { createBrush, type FlameBrush, type Vec3 } from './emitters.ts';
import type { SolidShape } from './solids.ts';

export const PAPER_CELLS = 64;
export const MAX_SHEETS = 3;
/** Brushes one sheet may hold while it burns. */
export const SHEET_BRUSHES = 2;
export const SHEET_WIDTH = 0.29, SHEET_HEIGHT = 0.38;
export const FALL_SECONDS = 0.95;
/** Life of the ash after the last flame, then its crumbling (seconds). */
export const ASH_SECONDS = 12, CRUMBLE_SECONDS = 5;
export const MAX_FLAKES = 64;
/** Maximum fuel rate emitted by a single paper brush. */
export const MAX_PAPER_FUEL_RATE = 9.5;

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
    heat += Math.exp(-((side / 0.16) ** 2)) * (dy < 0 ? Math.exp(dy / 0.09) : Math.exp(-dy / 0.55));
  }
  return Math.min(1.5, heat) * Math.max(0, Math.min(1.5, fire));
}

export interface PaperFlake { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; phase: number }

/** Flame strength of a cell over its burning life (0…1): quick flare, sustained tongues, clean fade. */
export const flameOf = (b: number) => b <= 0 || b >= 1 ? 0 : smooth(0, 0.14, b) * (1 - smooth(0.5, 1, b));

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
  readonly right: Vec3;
  readonly toward: Vec3;
  private readonly solids: readonly SolidShape[];

  constructor(seed: number, rest: Vec3, yaw: number, solids: readonly SolidShape[]) {
    this.seed = seed; this.rest = rest; this.solids = solids;
    this.toward = [Math.sin(yaw), 0, Math.cos(yaw)];
    this.right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    for (let j = 0; j < PAPER_CELLS; j += 1) for (let i = 0; i < PAPER_CELLS; i += 1) {
      const c = i + PAPER_CELLS * j, u = i / PAPER_CELLS, v = j / PAPER_CELLS;
      // Broad scorch blotches, then finer grain: the sheet browns by patches, never evenly.
      const blotch = paperNoise(u * 4.2, v * 5.6, seed), grain = paperNoise(u * 16, v * 22, seed + 1);
      this.patch[c] = 0.22 + 1.45 * smooth(0.32, 0.92, blotch * 0.76 + grain * 0.24);
      this.pace[c] = 0.78 + 0.52 * paperNoise(u * 8, v * 11, seed + 2);
      // Keep the burnt ash sheet largely whole like the reference letter: only rare small pinholes, no shredded rim.
      const rim = Math.min(u, 1 - u, v, 1 - v);
      const interior = smooth(0.05, 0.14, rim);
      const thin = paperNoise(u * 9, v * 12, seed + 3) * 0.7 + paperNoise(u * 24, v * 31, seed + 4) * 0.3;
      this.hole[c] = interior * smooth(0.84, 0.92, thin);
    }
    this.encode();
  }

  get landed(): boolean { return this.age >= FALL_SECONDS; }
  /** 0 whole … 1 gone, at the very end of the ash. */
  get crumble(): number { return this.ashAge < ASH_SECONDS ? 0 : clamp01((this.ashAge - ASH_SECONDS) / CRUMBLE_SECONDS); }
  get done(): boolean { return this.crumble >= 1; }

  /** Burnt share around (u, v), bilinear; drives local crumpling. */
  private burntAt(u: number, v: number): number {
    const x = clamp01(u) * (PAPER_CELLS - 1), y = clamp01(v) * (PAPER_CELLS - 1);
    const i = Math.min(PAPER_CELLS - 2, Math.floor(x)), j = Math.min(PAPER_CELLS - 2, Math.floor(y)), c = i + PAPER_CELLS * j;
    return mix(mix(this.burn[c], this.burn[c + 1], x - i), mix(this.burn[c + PAPER_CELLS], this.burn[c + PAPER_CELLS + 1], x - i), y - j);
  }

  /** Soft curl along the normal: gentle organic lift of the edges without spiky corners. */
  private curl(u: number, v: number): number {
    const corner = (x: number, y: number, k: number) => (0.032 * hash(k, 1, this.seed) - 0.008) * Math.max(0, 1 - Math.hypot(u - x, v - y) / 0.52) ** 1.8;
    const edgeLift = 0.022 * smooth(0.62, 1, v) + 0.014 * ((2 * u - 1) ** 2);
    return corner(0, 1, 1) + corner(1, 1, 2) + corner(0, 0, 3) + corner(1, 0, 4) + edgeLift;
  }

  /** World position of the sheet at (u, v): prepared fall, then reclined drape across the logs. */
  position(u: number, v: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
    const { right: r, toward: d, rest, seed } = this;
    const t = clamp01(this.age / FALL_SECONDS), left = 1 - t * t * (1.6 - 0.6 * t);
    const sag = this.ashAge < 0 ? 0 : smooth(0, ASH_SECONDS, this.ashAge);
    const local = this.burntAt(u, v);
    // Recline ~44° on the logs so flames rising vertically travel naturally in front of the upper face.
    const tilt = 0.78 - 0.34 * sag - 0.1 * this.burnt + left * (0.85 * Math.sin(this.age * 7.2 + seed) - 0.95);
    const roll = 0.11 * (hash(2, 3, seed) - 0.5) + left * 0.5 * Math.sin(this.age * 8.5 + seed * 1.7);
    // Keep the ash sheet generous and readable (~92% of original size).
    const shrink = 1 - 0.065 * this.burnt - 0.035 * sag;
    const s = Math.sin(tilt), k = Math.cos(tilt), cr = Math.cos(roll), sr = Math.sin(roll);
    let a = (u - 0.5) * SHEET_WIDTH * shrink;
    const x2 = (2 * u - 1) ** 2;
    // Gentle forward slump of the upper lip rather than collapsing half the sheet.
    const slump = smooth(0.6, 1, v) * (0.018 + 0.018 * paperNoise(u * 3.1, 1, seed + 9)) * this.burnt + smooth(0.35, 1, v) * 0.024 * sag;
    const b = (v - 0.5) * SHEET_HEIGHT * shrink - slump;
    // Multi-scale crumple: pillowy ash billows + crisp paper creases + fine crinkles, plus organic edge waviness.
    const w0 = paperNoise(u * 2.8, v * 3.6, seed + 5) - 0.5;
    const w1 = paperNoise(u * 6.2, v * 8.0, seed + 7) - 0.5;
    const w2 = paperNoise(u * 14, v * 18, seed + 8) - 0.5;
    const rimU = 1 - smooth(0, 0.18, Math.min(u, 1 - u));
    const rimV = 1 - smooth(0, 0.18, Math.min(v, 1 - v));
    const edgePull = (paperNoise(u * 5.2, v * 6.1, seed + 13) - 0.35) * 0.022 * this.burnt;
    a *= 1 - 0.03 * local * x2 - Math.max(0, edgePull) * rimU * 2.4;
    const bBent = b - edgePull * rimV * 1.4;
    const flutter = this.ashAge >= 0 ? 0.004 * Math.sin(this.age * 3.2 + u * 5 + v * 3) * smooth(0.2, 1, v) : 0;
    let n = 0.014 * x2 + 0.028 * left * Math.sin(v * 5 + this.age * 11) + 0.008 * w0 + flutter;
    n += local * (0.058 * w0 + 0.046 * w1 + 0.020 * w2) + this.burnt * this.curl(u, v) * (1 - 0.55 * sag);
    // T: up the sheet, reclining back over the logs; N: its face, toward the viewer and up.
    const tx = -d[0] * k, ty = s, tz = -d[2] * k, nx = d[0] * s, ny = k, nz = d[2] * s;
    const ar = a * cr, at = bBent + a * sr;
    const lift = left * 0.58 + 0.14 * Math.sin(Math.PI * t) * left;
    let x = rest[0] + d[0] * 0.72 * left + r[0] * (ar + 0.15 * left * Math.sin(this.age * 6 + seed)) + tx * at + nx * n;
    let y = rest[1] + lift - 0.045 * sag + ty * at + ny * n;
    let z = rest[2] + d[2] * 0.72 * left + r[2] * (ar + 0.15 * left * Math.sin(this.age * 6 + seed)) + tz * at + nz * n;
    for (const solid of this.solids) {
      if (solid.shape !== 'capsule') continue;
      const bx = solid.b[0] - solid.a[0], by = solid.b[1] - solid.a[1], bz = solid.b[2] - solid.a[2];
      const q = clamp01(((x - solid.a[0]) * bx + (y - solid.a[1]) * by + (z - solid.a[2]) * bz) / Math.max(1e-9, bx * bx + by * by + bz * bz));
      const px = x - solid.a[0] - bx * q, py = y - solid.a[1] - by * q, pz = z - solid.a[2] - bz * q;
      const distance = Math.hypot(px, py, pz), reach = solid.radius * 1.18 + 0.018;
      // Smooth maximum: clear the sculpted bark ridges of BUCHE without clipping or creasing.
      const soft = 0.032, h = clamp01(0.5 + 0.5 * (reach - distance) / soft);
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
      let burning = 0, burnt = 0, flame = 0, ashSum = 0;
      for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) {
        const c = i + n * j;
        if (burn[c] > 0) {
          burn[c] = Math.min(1, burn[c] + dt / (1.85 * pace[c]));
          if (burn[c] >= 1) ash[c] = Math.min(1, ash[c] + dt / (1.35 * pace[c]));
        } else if (this.ashAge < 0) {
          let rate = 0.30 * this.heat[c] * patch[c];
          // Burning neighbours: the flame climbs quickly and wraps across the sheet.
          const l = i > 0 ? flameOf(burn[c - 1]) : 0, m = i < n - 1 ? flameOf(burn[c + 1]) : 0;
          const below = j > 0 ? flameOf(burn[c - n]) : 0, above = j < n - 1 ? flameOf(burn[c + n]) : 0;
          rate += (5.0 * (l + m) + 9.0 * below + 2.8 * above) * (0.28 + 0.9 * patch[c]);
          if (rate > 0) scorch[c] = Math.min(1, scorch[c] + dt * rate);
          if (scorch[c] >= 1) burn[c] = 1e-3;
        }
        const f = flameOf(burn[c]);
        flame += f;
        if (burn[c] > 0 && burn[c] < 1) burning += 1;
        burnt += burn[c];
        ashSum += ash[c];
      }
      this.burning = burning; this.burnt = burnt / COUNT; this.flame = flame / COUNT;
      if (burning > 0) this.lit = true;
      // Nothing burns any more on a sheet that caught: what is left is ash.
      if (this.lit && burning === 0 && this.ashAge < 0) this.ashAge = 0;
      if (this.ashAge < 0 || ashSum < COUNT * 0.999 || this.ashAge < 4) this.encode();
    }
  }

  private encode(): void {
    const { pixels, scorch, burn, ash, hole } = this;
    for (let c = 0, k = 0; c < COUNT; c += 1, k += 4) {
      pixels[k] = 255 * scorch[c]; pixels[k + 1] = 255 * burn[c]; pixels[k + 2] = 255 * ash[c];
      pixels[k + 3] = 255 * hole[c] * smooth(0.65, 1, burn[c]);
    }
    this.version += 1;
  }

  /** Fuel over the burning cells: at most `room` capsules placed forward so volumetric flames surge in front. */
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
      const a = this.position(clamp01(u - spread * 1.45), v), b = this.position(clamp01(u + spread * 1.45), v);
      // Offset forward of the reclined sheet so the solver adds a natural volumetric surge without overexposing the scene.
      const front = half === 0 ? 0.05 : 0.034;
      for (const p of [a, b]) { p[0] += this.toward[0] * front; p[1] += front * 0.45; p[2] += this.toward[2] * front; }
      out.push(createBrush(`papier-${id}-${half}`, {
        kind: 'fuel', shape: 'capsule', a, b, radius: 0.032 + 0.016 * smooth(0, 0.2, w / COUNT), softness: 0.04,
        fuelRate: MAX_PAPER_FUEL_RATE * Math.sqrt(Math.min(1, w / COUNT / 0.18)), heat: 0.98, flicker: 0.55,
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

  /** Throw a sheet so that it drapes across the logs, facing `yaw` (camera azimuth). False when three are alive. */
  throw(center: Vec3, yaw: number, solids: readonly SolidShape[]): boolean {
    if (this.sheets.length >= MAX_SHEETS || !center.every(Number.isFinite)) return false;
    const n = this.thrown++, side = [0, 0.17, -0.16][n % 3], angle = (Number.isFinite(yaw) ? yaw : 0) + [0.06, -0.22, 0.24][n % 3];
    const d = [Math.sin(angle), Math.cos(angle)], r = [d[1], -d[0]];
    this.sheets.push(new PaperSheet(11 + n * 17, [center[0] + d[0] * 0.13 + r[0] * side, center[1] + 0.24, center[2] + d[1] * 0.13 + r[1] * side], angle, solids));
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
      this.flakeDebt += dt * 24 * Math.min(1, sheet.flame / 0.22);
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
        this.flakes.push({ x, y, z, vx: 0, vy: 0.35, vz: 0, age: 0, life: 1.6 + 1.8 * hash(k, 5, 1), size: 0.003 + 0.008 * hash(k, 7, 2) ** 2, phase: 6.283 * hash(k, 9, 3) });
      }
    }
  }

  clear(): void { this.sheets.length = 0; this.flakes.length = 0; this.thrown = 0; this.flakeDebt = 0; this.flakeCount = 0; }
}
