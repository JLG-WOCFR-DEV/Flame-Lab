/**
 * C202: a candle that can be blown out and lit again. Shape data and the state of the wick.
 *
 * The flame of the recipe is a source of gas that never runs out: a breath only bent it. The wick
 * decides whether that source is open. Everything here is counted in simulated steps on the CPU,
 * from the brushes already sent to the solver (no readback): a pause holds it, a replay repeats it.
 *
 *   lit        the recipe's own brushes, the very same array
 *   blown      a breath held on the wick starves the flame, then puts it out: ember and smoke
 *   smoking    for a few seconds a flame near the smoke, even above, lights the wick again
 *   starved    C207: the wax is all burnt (candleMelt.ts): the flame shrinks, then goes out in smoke
 *   drowned    water puts it out without smoke; any flame on the wick dries and lights it
 * Visual effects only.
 */
import { brushWeight, createBrush, type FlameBrush, type Vec3 } from './sim/emitters.ts';
import type { CombustionParams } from './sim/combustion.ts';

/** Drawing of the candle, in metres from the foot of its solid (render/candleLook.ts). */
export interface CandleSpec {
  readonly radius: number;
  /** Crest of the rim and surface of the melted wax when the candle appears; then candleMelt.ts moves them. */
  readonly rim: number;
  readonly pool: number;
}

export const CANDLE_WICK = {
  /** Seconds of full breath that put the flame out; a shorter one only bends it. */
  blowOut: 0.35,
  /** Share of a full breath on the wick under which nothing is starved. */
  breathMin: 0.15,
  /** The flame recovers this many times faster than a full breath starves it. */
  recover: 2.5,
  /** Growth of a flame that has just been lit (s), and the share it starts from. */
  growth: 0.7, spark: 0.3,
  /** Smoke of the blown wick (s); while it lasts a flame up to `reach` (share of the domain) above lights it. */
  smoke: 6, reach: 0.17,
  /** Decay of the ember at the tip (s). */
  ember: 1.8,
  /** A burning wick is dry this long after the last drop (s). */
  dry: 0.5,
  /** Breath given by the button (s). */
  puff: 0.6,
} as const;

/**
 * While the blown wick smokes, its gas turns to soot at once and gives no heat: smoke without a
 * flame. The gate opens low so that no gas gathers cold, then flares. Restored when the flame is back.
 */
export const SMOULDER: Readonly<Partial<CombustionParams>> = Object.freeze({
  ignitionHeat: 0.05, ignitionWidth: 0.05, heatRelease: 0, sootYield: 3, sootDissipation: 0.35, sootOxidation: 0, linearCooling: 1.6,
});

export class CandleWick {
  private readonly source: readonly FlameBrush[];
  private readonly rest: Vec3;
  /** C207: the recipe's brushes where the melting candle carries them; the very same array while it has not moved. */
  private carried: readonly FlameBrush[];
  private shift: Vec3 = [0, 0, 0];
  private vigor = 1;
  private tip: Vec3;
  private readonly height: number;
  private current: readonly FlameBrush[];
  private burning = true;
  private wet = false;
  /** Simulated second of the last change of state; the opening flame is already grown. */
  private since = Number.NEGATIVE_INFINITY;
  private breath = 0;
  private puffLeft = 0;

  constructor(source: readonly FlameBrush[], domainHeight: number) {
    this.source = source;
    this.carried = source;
    this.current = source;
    this.height = domainHeight;
    const body = source[source.length - 1];
    this.rest = [(body.a[0] + body.b[0]) / 2, (body.a[1] + body.b[1]) / 2, (body.a[2] + body.b[2]) / 2];
    this.tip = this.rest;
  }

  /** C207: the wick has moved by `shift` since the candle was new, and the wax left feeds this share of the flame. */
  carry(shift: Vec3, vigor: number): void {
    this.vigor = vigor;
    if (shift[0] === this.shift[0] && shift[1] === this.shift[1] && shift[2] === this.shift[2]) return;
    const move = (p: Vec3): Vec3 => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]];
    this.shift = [shift[0], shift[1], shift[2]];
    this.carried = shift[0] === 0 && shift[1] === 0 && shift[2] === 0 ? this.source : this.source.map((brush) => ({ ...brush, a: move(brush.a), b: move(brush.b) }));
    this.tip = move(this.rest);
  }

  get lit(): boolean { return this.burning; }
  get point(): Vec3 { return this.tip; }
  /** Brushes of the recipe for this step. */
  get brushes(): readonly FlameBrush[] { return this.current; }
  /** The button's breath is still blowing. */
  get puffing(): boolean { return this.puffLeft > 0; }
  smoking(time: number): boolean { return !this.burning && !this.wet && time - this.since < CANDLE_WICK.smoke; }
  /** Glow of the wick's tip, 0…1. */
  ember(time: number): number {
    if (this.burning) return 1;
    return this.wet ? 0 : Math.exp(-Math.max(0, time - this.since) / CANDLE_WICK.ember);
  }

  /** False when there is nothing to blow. */
  blow(): boolean {
    if (!this.burning) return false;
    this.puffLeft = CANDLE_WICK.puff;
    return true;
  }

  /** False when it already burns. */
  light(time: number): boolean {
    if (this.burning) return false;
    this.burning = true; this.wet = false; this.since = time; this.breath = 0; this.puffLeft = 0;
    return true;
  }

  /** Water has emptied the source (WetFuel). */
  drown(): void { if (this.burning) { this.burning = false; this.wet = true; this.puffLeft = 0; } }

  reset(): void {
    this.burning = true; this.wet = false; this.breath = 0; this.puffLeft = 0;
    this.since = Number.NEGATIVE_INFINITY;
    this.carry([0, 0, 0], 1);
    this.current = this.source;
  }

  /** One simulated step; true when the brushes of the recipe have changed. */
  step(dt: number, time: number, tools: readonly FlameBrush[]): boolean {
    const { blowOut, breathMin, recover } = CANDLE_WICK;
    this.puffLeft = Math.max(0, this.puffLeft - dt);
    if (this.burning) {
      let flow = 0;
      for (const tool of tools) {
        if (tool.kind === 'force' && tool.enabled) flow = Math.max(flow, brushWeight(tool, this.tip) * Math.min(1, tool.strength / (this.height * 25)));
      }
      this.breath = flow > breathMin ? this.breath + dt * flow : Math.max(0, this.breath - dt * recover);
      // C207: blown out, or no wax left to feed it.
      if (this.breath >= blowOut || this.vigor <= 0) { this.burning = false; this.since = time; this.breath = 0; this.puffLeft = 0; }
    } else if (tools.some((tool) => this.lights(tool, time))) this.light(time);
    const next = this.compose(time);
    const changed = next !== this.current;
    this.current = next;
    return changed;
  }

  /** A flame or a spark on the wick, or in the smoke that still rises from it. */
  private lights(tool: FlameBrush, time: number): boolean {
    if (!tool.enabled || (tool.kind !== 'heat' && tool.kind !== 'fuel') || tool.heat < 0.5) return false;
    const reach = this.height * (this.smoking(time) ? CANDLE_WICK.reach : 0.03), [x, y, z] = this.tip;
    const ends: readonly Vec3[] = tool.shape === 'capsule' ? [tool.a, tool.b] : [tool.a];
    return ends.some((end) => Math.hypot(end[0] - x, end[1] - Math.min(Math.max(end[1], y), y + reach), end[2] - z) <= tool.radius + tool.softness);
  }

  private compose(time: number): readonly FlameBrush[] {
    const { blowOut, growth, spark, smoke } = CANDLE_WICK;
    if (this.burning) {
      const level = Math.min(1, spark + (1 - spark) * Math.max(0, time - this.since) / growth) * (1 - 0.7 * Math.min(1, this.breath / blowOut)) * (0.25 + 0.75 * this.vigor);
      return level >= 1 ? this.carried : this.carried.map((brush) => ({ ...brush, fuelRate: brush.fuelRate * level }));
    }
    const left = this.smoking(time) ? 1 - (time - this.since) / smoke : 0;
    // The thread of smoke leans slowly from side to side: it leaves the wick straight, then curls.
    const lean: Vec3 = [Math.sin(time * 5.1) * 0.6 + Math.sin(time * 9.7 + 1) * 0.3, 1, Math.cos(time * 4.3) * 0.6];
    // The first slot carries the smoke: a blown candle asks the solver for no extra brush.
    return this.carried.map((brush, index) => (index > 0 || left <= 0 ? { ...brush, enabled: false } : createBrush(brush.id, {
      kind: 'fuel', shape: 'sphere', a: this.tip, radius: 0.0095 * this.height, softness: 0.006 * this.height,
      fuelRate: 55 * left, heat: 0.42, speed: this.height, velocityResponse: 12, direction: lean, flicker: 0,
    })));
  }
}
