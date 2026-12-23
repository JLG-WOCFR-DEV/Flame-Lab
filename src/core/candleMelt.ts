/**
 * C207: the candle that melts. State of the wax, counted in simulated steps on the CPU: a pause
 * holds it, a replay repeats it, nothing is read back from the GPU. Drawn by render/candleLook.ts.
 *
 *   rim    one height per sector: it sinks faster where it stands high above the pool, where the wax
 *          is weak and on the side the flame leans to
 *   pool   fed by the rim, drunk by the wick; it spills over the lowest sector, held a moment by its
 *          surface tension, and the hot wax digs the notch it goes through
 *   runs   the spilt wax goes down the side, leaves a film, cools and freezes in a bead, or reaches
 *          the dish and spreads there
 *   wick   sinks with the pool, grows out of it, curls, and burns back at the tip
 *
 * A real pillar loses two centimetres an hour; this one lasts `life` seconds. Visual effects only.
 */
import type { CandleSpec } from './candle.ts';
import type { Vec3 } from './sim/emitters.ts';

export const CANDLE_MELT = {
  /** Sectors around the candle and rows of the coat of frozen runs, from the dish to the crest. */
  sectors: 192, rows: 76,
  /** Seconds from a new candle to its end, and height of the pool (m) where the flame starves. */
  life: 270, end: 0.0085, fade: 0.0022,
  /** The rim sinks at `slow` + (height over the pool) / `stand` times the mean speed. */
  slow: 0.87, stand: 0.0034,
  /** Pool area over rim area: how much a melting rim lifts the pool. */
  feed: 0.22,
  /** Surface tension: overflow at which a spill starts (m). It ends after `quota` (m³, ± half): the last wax freezes in the notch and plugs it (m above the pool). */
  tension: 0.00035, quota: 3.6e-7, plug: 0.0011,
  /** Flow of a spill (m³/s), depth of notch it digs per m³, and volume of one run (m³). */
  spill: 4.2e-8, dig: 2.4e3, run: 1.2e-7,
  /** Run: speed (m/s) of a full hot one, seconds it takes to cool, section of its film (m²). */
  speed: 0.017, cool: 2.6, film: 2.9e-6,
  /** Half width (m) of a run, greatest thickness of the coat (m), seconds the wax takes to freeze. */
  width: 0.00115, thick: 0.0032, freeze: 7,
  /** A run keeps its heat this many times longer over wax still warm; the soft wax smooths itself at this rate (1/s). */
  warm: 2.6, smooth: 0.8,
  /** The pool skins over this long after the flame is gone, and melts again faster (s). */
  skin: 14, thaw: 2.5,
  /** Exposed wick (m) and its curl at the tip (rad): mean and slow swing. */
  wickLength: 0.0112, wickSwing: 0.0009, curl: 0.98, curlSwing: 0.2,
  /** Simulated seconds already burnt when the candle appears: a rim, a pool and a few runs. */
  aged: 45,
} as const;

export interface CandleRun { angle: number; y: number; volume: number; heat: number; readonly seed: number }
/** A flame near the rim melts it: place, reach (m). */
export interface CandleHeat { readonly at: Vec3; readonly reach: number }
export interface CandleAir { readonly burning: boolean; /** Lean of the flame, 0…1 on x and z. */ readonly lean: readonly [number, number]; readonly heats: readonly CandleHeat[] }

const TAU = Math.PI * 2;
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
/** Slow relief around the candle; `t` makes it drift. */
const relief = (angle: number, t: number) => 0.42 * Math.sin(angle * 2 + 0.7 + t * 0.023) + 0.33 * Math.sin(angle * 3 + 2.1 - t * 0.031) + 0.25 * Math.sin(angle * 7 + 4 + t * 0.047);

/** Exposed wick from the surface of the pool, base at the origin; `share` 0 (wax) … 1 (tip). */
export function wickPoint(length: number, curl: number, share: number): Vec3 {
  let up = 0, out = 0;
  const steps = 24, end = Math.max(0, Math.min(1, share)), ds = length * end / steps;
  for (let i = 0; i < steps; i += 1) {
    const s = (i + 0.5) / steps * end, lean = 0.06 + curl * s ** 2.2;
    up += Math.cos(lean) * ds; out += Math.sin(lean) * ds;
  }
  return [out * 0.95, up, out * 0.31];
}

export class CandleMelt {
  readonly spec: CandleSpec;
  /** Height of the crest per sector (m from the foot). */
  readonly rim = new Float32Array(CANDLE_MELT.sectors);
  /** Thickness of the frozen or running wax on the side, sector fastest, and how liquid it still is. */
  readonly coat = new Float32Array(CANDLE_MELT.sectors * CANDLE_MELT.rows);
  readonly fresh = new Float32Array(CANDLE_MELT.sectors * CANDLE_MELT.rows);
  /** Wax spread on the dish, volume per sector (m³). */
  readonly foot = new Float32Array(CANDLE_MELT.sectors);
  readonly runs: CandleRun[] = [];
  /** Surface of the pool (m), share of it that is liquid, sector it spills over (−1: none). */
  level = 0; liquid = 1; spilling = -1;
  /** Seconds burnt, volume spilt (m³) and runs born since the candle was new. */
  burnt = 0; spilt = 0; born = 0;
  /** Counts the visible changes. */
  revision = 0;
  private readonly fall: number;
  private readonly rowHeight: number;
  private readonly aged: { readonly rim: Float32Array; readonly coat: Float32Array; readonly fresh: Float32Array; readonly foot: Float32Array; readonly runs: readonly CandleRun[]; readonly level: number; readonly burnt: number; readonly spilt: number; readonly born: number; readonly pending: number; readonly quota: number; readonly spilling: number };
  private pending = 0;
  private quota = 0;
  private tick = 0;

  constructor(spec: CandleSpec) {
    this.spec = spec;
    this.fall = (spec.pool - CANDLE_MELT.end) / CANDLE_MELT.life;
    this.rowHeight = (spec.rim + CANDLE_MELT.aged * this.fall + 0.003) / CANDLE_MELT.rows;
    // The candle has already burnt a little, by the same law, so that it opens at the heights of the recipe.
    const lift = CANDLE_MELT.aged * this.fall;
    this.level = spec.pool + lift;
    for (let i = 0; i < this.rim.length; i += 1) this.rim[i] = spec.rim + lift - 0.0004 + 0.0007 * relief(i / this.rim.length * TAU, 0);
    const air: CandleAir = { burning: true, lean: [0.25, 0.45], heats: [] };
    for (let i = 0; i < CANDLE_MELT.aged * 60; i += 1) this.step(1 / 60, air);
    // The pool starts exactly where the recipe says; the rest follows it.
    const shift = spec.pool - this.level;
    this.level += shift;
    for (let i = 0; i < this.rim.length; i += 1) this.rim[i] += shift;
    this.aged = { rim: this.rim.slice(), coat: this.coat.slice(), fresh: this.fresh.slice(), foot: this.foot.slice(), runs: this.runs.map((run) => ({ ...run })), level: this.level, burnt: this.burnt, spilt: this.spilt, born: this.born, pending: this.pending, quota: this.quota, spilling: this.spilling };
    this.reset();
  }

  /** A new candle, always the same. */
  reset(): void {
    const from = this.aged;
    this.rim.set(from.rim); this.coat.set(from.coat); this.fresh.set(from.fresh); this.foot.set(from.foot);
    this.runs.splice(0, this.runs.length, ...from.runs.map((run) => ({ ...run })));
    this.level = from.level; this.burnt = from.burnt; this.spilt = from.spilt; this.born = from.born; this.pending = from.pending; this.quota = from.quota;
    this.liquid = 1; this.spilling = from.spilling; this.tick = 0;
    this.revision += 1;
  }

  get height(): number { return this.rowHeight * CANDLE_MELT.rows; }
  /** How far the pool has sunk since the candle appeared (m). */
  get sunk(): number { return this.spec.pool - this.level; }
  /** What is left to burn, 1 … 0. */
  get left(): number { return Math.max(0, Math.min(1, (this.level - CANDLE_MELT.end) / (this.spec.pool - CANDLE_MELT.end))); }
  /** The flame starves in the last millimetres, 1 … 0. */
  get vigor(): number { return Math.max(0, Math.min(1, (this.level - CANDLE_MELT.end) / CANDLE_MELT.fade)); }
  get spent(): boolean { return this.level <= CANDLE_MELT.end; }
  /** Exposed wick now: it grows out of the wax, curls out of the flame and burns back. */
  get wick(): { readonly length: number; readonly curl: number } { return this.wickAfter(this.burnt - this.aged.burnt); }
  private wickAfter(t: number): { readonly length: number; readonly curl: number } {
    const swing = Math.sin(t * 0.21) * 0.7 + Math.sin(t * 0.083) * 0.3;
    return { length: CANDLE_MELT.wickLength + CANDLE_MELT.wickSwing * swing, curl: CANDLE_MELT.curl + CANDLE_MELT.curlSwing * swing };
  }
  /** Point of the wick, from the foot of the candle. */
  wickAt(share: number): Vec3 { const { length, curl } = this.wick, [x, y, z] = wickPoint(length, curl, share); return [x, this.level + y, z]; }

  /** The same on a new candle. */
  firstWickAt(share: number): Vec3 { const { length, curl } = this.wickAfter(0), [x, y, z] = wickPoint(length, curl, share); return [x, this.spec.pool + y, z]; }

  /** Thickness of the wax spread on the dish around a sector (m). */
  spread(sector: number): number { return Math.min(0.013, 0.95 * Math.sqrt(this.foot[sector] / 0.0016)); }

  step(dt: number, air: CandleAir): void {
    const { sectors, slow, stand, feed, tension, quota, plug, spill, dig, run: runVolume, skin, thaw } = CANDLE_MELT, { rim } = this;
    let changed = false;
    const liquid = air.burning ? Math.min(1, this.liquid + dt / thaw) : Math.max(0, this.liquid - dt / skin);
    if (liquid !== this.liquid) { this.liquid = liquid; changed = true; }
    if (air.burning && !this.spent) {
      this.burnt += dt;
      const t = this.burnt, [lx, lz] = air.lean, area = Math.PI * (this.spec.radius * 0.88) ** 2;
      let melted = 0, low = 0;
      for (let i = 0; i < sectors; i += 1) {
        const angle = i / sectors * TAU, cx = Math.cos(angle), cz = Math.sin(angle);
        let rate = Math.max(0, slow + (rim[i] - this.level) / stand) * (1 + 0.42 * relief(angle, t) + 0.05 * Math.sin(angle * 11 + 3 + 1.7 * Math.sin(angle * 2)));
        rate *= 1 + 0.8 * Math.max(0, cx * lx + cz * lz);
        for (const heat of air.heats) {
          const away = Math.hypot(cx * this.spec.radius - heat.at[0], rim[i] - heat.at[1], cz * this.spec.radius - heat.at[2]);
          rate += 14 * Math.exp(-((away / heat.reach) ** 2));
        }
        const sink = Math.min(rate * this.fall * dt, Math.max(0, rim[i] - CANDLE_MELT.end * 0.7));
        rim[i] -= sink; melted += sink / sectors;
        if (rim[i] < rim[low]) low = i;
      }
      // The wick drinks a little less than what melts: the rest will spill.
      this.level += melted * feed - this.fall * (1 + feed) * 0.94 * dt;
      const over = this.level - rim[low];
      if (this.spilling < 0 && over > tension) { this.spilling = low; this.pending = 0; this.quota = quota * (0.5 + hash(this.born + 0.3)); }
      if (this.spilling >= 0) {
        const at = this.spilling, flow = spill * Math.max(0.35, Math.min(2.2, 0.5 + over / tension * 0.5)) * dt;
        this.level -= flow / area; this.pending += flow; this.spilt += flow;
        for (let k = -5; k <= 5; k += 1) { const i = (at + k + sectors) % sectors; rim[i] = Math.max(rim[i] - flow * dig * Math.exp(-((k / 2.4) ** 2)), this.level - 0.0009); }
        if (this.pending >= runVolume) { this.pending -= runVolume; this.drop(at, runVolume * (0.7 + 0.6 * hash(this.born))); }
        this.quota -= flow;
        if (this.quota <= 0) {
          if (this.pending > runVolume * 0.4) this.drop(at, this.pending);
          for (let k = -7; k <= 7; k += 1) { const i = (at + k + sectors) % sectors; rim[i] = Math.max(rim[i], this.level + plug * Math.exp(-((k / 3.6) ** 2)) - 0.0001); }
          this.pending = 0; this.spilling = -1;
        }
      }
      changed = true;
    } else if (this.spilling >= 0) { this.spilling = -1; this.pending = 0; }
    if (this.flow(dt)) changed = true;
    if (changed) this.revision += 1;
  }

  private drop(sector: number, volume: number): void {
    this.born += 1;
    this.runs.push({ angle: sector / CANDLE_MELT.sectors * TAU + (hash(this.born + 0.5) - 0.5) * 0.05, y: this.rim[sector] - 0.0004, volume, heat: 1, seed: this.born });
  }

  /** The runs go down, leave their film and freeze; the older ones lose their shine. */
  private flow(dt: number): boolean {
    const { cool, speed, film, run: whole, freeze, thick } = CANDLE_MELT;
    for (let k = this.runs.length - 1; k >= 0; k -= 1) {
      const run = this.runs[k], here = this.thickness(run.angle, run.y);
      const soft = Math.min(1, this.thickness(run.angle, run.y - 0.002, this.fresh) * 1.5);
      run.heat *= Math.exp(-dt / (cool * (0.6 + 0.9 * hash(run.seed + 0.7)) * (1 + (CANDLE_MELT.warm - 1) * soft)));
      const dy = speed * run.heat * Math.min(1.5, Math.sqrt(run.volume / whole)) * (0.8 + 0.4 * hash(run.seed + Math.floor(run.y * 700))) * dt;
      // It slides off the ridges of the older runs and wanders a little.
      const slope = (this.thickness(run.angle + 0.05, run.y - 0.0008) - this.thickness(run.angle - 0.05, run.y - 0.0008)) / (0.1 * this.spec.radius);
      run.angle += (-0.55 * Math.max(-1, Math.min(1, slope)) + 0.16 * Math.sin(run.y * 420 + run.seed * 2.4)) * dy / this.spec.radius;
      run.y -= dy;
      const left = Math.min(run.volume, film * dy / (1 + (here / (thick * 0.6)) ** 2));
      this.lay(run.angle, run.y, left, 1); run.volume -= left;
      if (run.y < 0.0016) {
        const { sectors } = CANDLE_MELT, centre = run.angle / TAU * sectors;
        let sum = 0; for (let i = -14; i <= 14; i += 1) sum += Math.exp(-((i / 6) ** 2));
        for (let i = -14; i <= 14; i += 1) this.foot[((Math.round(centre) + i) % sectors + sectors) % sectors] += run.volume * Math.exp(-((i / 6) ** 2)) / sum;
        this.runs.splice(k, 1);
      } else if (run.volume < whole * 0.05 || run.heat < 0.1) { this.lay(run.angle, run.y, run.volume, 1.25); this.runs.splice(k, 1); }
    }
    let wet = false;
    const fade = Math.exp(-dt / freeze), { fresh } = this;
    for (let i = 0; i < fresh.length; i += 1) if (fresh[i] > 0) { fresh[i] = fresh[i] < 0.01 ? 0 : fresh[i] * fade; wet = true; }
    this.tick += dt;
    if (wet && this.tick >= 0.1) { this.settle(this.tick); this.tick = 0; }
    return wet || this.runs.length > 0;
  }

  /** Surface tension of the wax still soft: each cell leans to the mean of its neighbours, more along the fall. */
  private settle(dt: number): void {
    const { sectors, rows, smooth } = CANDLE_MELT, { coat, fresh } = this;
    for (let j = 1; j < rows - 1; j += 1) for (let i = 0; i < sectors; i += 1) {
      const cell = j * sectors + i;
      if (fresh[cell] < 0.05) continue;
      const mean = (coat[cell - sectors] + coat[cell + sectors]) * 0.36 + (coat[j * sectors + (i + 1) % sectors] + coat[j * sectors + (i + sectors - 1) % sectors]) * 0.14;
      coat[cell] += (mean - coat[cell]) * Math.min(0.6, smooth * fresh[cell] * dt);
    }
  }

  /** Spread a volume on the side as a small mound. */
  private lay(angle: number, y: number, volume: number, size: number): void {
    const { sectors, rows, width, thick } = CANDLE_MELT, across = width * size, arc = TAU / sectors * this.spec.radius;
    const centre = angle / TAU * sectors, row = y / this.rowHeight - 0.5, reachI = Math.ceil(across * 2.2 / arc), reachJ = Math.ceil(across * 2.2 / this.rowHeight);
    const peak = volume / (Math.PI * across * across);
    for (let j = Math.max(0, Math.floor(row) - reachJ); j <= Math.min(rows - 1, Math.ceil(row) + reachJ); j += 1) for (let i = Math.floor(centre) - reachI; i <= Math.ceil(centre) + reachI; i += 1) {
      const d = ((i - centre) * arc / across) ** 2 + ((j - row) * this.rowHeight / across) ** 2;
      if (d > 4.8) continue;
      const cell = j * sectors + (i % sectors + sectors) % sectors, share = Math.exp(-d);
      this.coat[cell] = Math.min(thick, this.coat[cell] + peak * share);
      this.fresh[cell] = Math.max(this.fresh[cell], Math.min(1, share * 1.6));
    }
  }

  /** Coat at a place of the side, interpolated. */
  thickness(angle: number, y: number, field: Float32Array = this.coat): number {
    const { sectors, rows } = CANDLE_MELT, a = ((angle / TAU) % 1 + 1) % 1 * sectors, r = Math.max(0, Math.min(rows - 1.001, y / this.rowHeight - 0.5));
    const i = Math.floor(a) % sectors, j = Math.floor(r), u = a - Math.floor(a), v = r - j, n = (i + 1) % sectors;
    return (field[j * sectors + i] * (1 - u) + field[j * sectors + n] * u) * (1 - v) + (field[(j + 1) * sectors + i] * (1 - u) + field[(j + 1) * sectors + n] * u) * v;
  }
}
