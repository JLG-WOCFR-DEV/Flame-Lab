/**
 * C222: lightweight deterministic CPU wood consumption for the approximate engine.
 * Tracks per-prop fuel reserve, bark charring, glowing ember intensity, heat, and wetness
 * with pre-allocated flat typed arrays (zero per-frame heap allocations, zero Canvas dependency).
 * All effects are visual only.
 */
import type { FlamePreset } from '../presets.ts';
import type { FlameBrush, WetFuel } from '../sim/emitters.ts';

export interface WoodBurnSummary {
  readonly count: number;
  readonly meanFuel: number;
  readonly meanChar: number;
  readonly meanEmber: number;
  readonly meanWet: number;
}

const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/** Shortest distance from point (px,py,pz) to segment [a,b]. */
function pointSegmentDist(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): number {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = 0;
  if (len2 > 1e-10) t = clamp01(((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len2);
  const qx = ax + dx * t - px, qy = ay + dy * t - py, qz = az + dz * t - pz;
  return Math.hypot(qx, qy, qz);
}

/** Approximate shortest distance between two capsule segments using 5 samples per segment (construction only). */
function segmentPairDist(
  a0: readonly number[], a1: readonly number[],
  b0: readonly number[], b1: readonly number[],
): number {
  let best = Infinity;
  for (let i = 0; i <= 4; i += 1) {
    const u = i * 0.25;
    const px = a0[0] + (a1[0] - a0[0]) * u;
    const py = a0[1] + (a1[1] - a0[1]) * u;
    const pz = a0[2] + (a1[2] - a0[2]) * u;
    const d = pointSegmentDist(px, py, pz, b0[0], b0[1], b0[2], b1[0], b1[1], b1[2]);
    if (d < best) best = d;
  }
  for (let i = 0; i <= 4; i += 1) {
    const u = i * 0.25;
    const px = b0[0] + (b1[0] - b0[0]) * u;
    const py = b0[1] + (b1[1] - b0[1]) * u;
    const pz = b0[2] + (b1[2] - b0[2]) * u;
    const d = pointSegmentDist(px, py, pz, a0[0], a0[1], a0[2], a1[0], a1[1], a1[2]);
    if (d < best) best = d;
  }
  return best;
}

export class WoodBurnState {
  readonly count: number;
  readonly woodCount: number;
  readonly fuel: Float32Array;
  readonly char: Float32Array;
  readonly ember: Float32Array;
  readonly wet: Float32Array;
  readonly heat: Float32Array;
  private readonly initFuel: Float32Array;
  private readonly initEmber: Float32Array;
  private readonly initHeat: Float32Array;
  private readonly ax: Float32Array;
  private readonly ay: Float32Array;
  private readonly az: Float32Array;
  private readonly bx: Float32Array;
  private readonly by: Float32Array;
  private readonly bz: Float32Array;
  private readonly cx: Float32Array;
  private readonly cy: Float32Array;
  private readonly cz: Float32Array;
  private readonly radius: Float32Array;
  private readonly brushMatch: Int32Array;
  private readonly adjA: Int32Array;
  private readonly adjB: Int32Array;
  private readonly propHeatIn: Float32Array;
  private readonly propBlowIn: Float32Array;
  private readonly propQuenchIn: Float32Array;
  private readonly heatSpread: Float32Array;

  constructor(preset: FlamePreset) {
    const props = preset.props;
    const n = props.length;
    this.count = n;
    this.fuel = new Float32Array(n);
    this.char = new Float32Array(n);
    this.ember = new Float32Array(n);
    this.wet = new Float32Array(n);
    this.heat = new Float32Array(n);
    this.initFuel = new Float32Array(n);
    this.initEmber = new Float32Array(n);
    this.initHeat = new Float32Array(n);
    this.ax = new Float32Array(n); this.ay = new Float32Array(n); this.az = new Float32Array(n);
    this.bx = new Float32Array(n); this.by = new Float32Array(n); this.bz = new Float32Array(n);
    this.cx = new Float32Array(n); this.cy = new Float32Array(n); this.cz = new Float32Array(n);
    this.radius = new Float32Array(n);
    this.propHeatIn = new Float32Array(n);
    this.propBlowIn = new Float32Array(n);
    this.propQuenchIn = new Float32Array(n);
    this.heatSpread = new Float32Array(n);

    const woodIndices: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const prop = props[i];
      const { solid } = prop;
      const isWood = solid.shape === 'capsule' && (solid.combustible === true || prop.model === 'buche' || (prop.emissiveHeat ?? 0) > 0);
      if (isWood) {
        woodIndices.push(i);
        const glowing = (prop.emissiveHeat ?? 0) > 0;
        this.initFuel[i] = 1;
        this.initEmber[i] = glowing ? 0.28 : 0;
        this.initHeat[i] = glowing ? 0.35 : 0;
        this.ax[i] = solid.a[0]; this.ay[i] = solid.a[1]; this.az[i] = solid.a[2];
        this.bx[i] = solid.b[0]; this.by[i] = solid.b[1]; this.bz[i] = solid.b[2];
        this.cx[i] = (solid.a[0] + solid.b[0]) * 0.5;
        this.cy[i] = (solid.a[1] + solid.b[1]) * 0.5;
        this.cz[i] = (solid.a[2] + solid.b[2]) * 0.5;
        this.radius[i] = solid.radius;
      } else {
        this.initFuel[i] = -1;
      }
    }
    this.woodCount = woodIndices.length;

    // Map each preset brush to its matching combustible prop (exact capsule match when present).
    this.brushMatch = new Int32Array(preset.brushes.length);
    this.brushMatch.fill(-1);
    for (let b = 0; b < preset.brushes.length; b += 1) {
      const brush = preset.brushes[b];
      if (brush.shape !== 'capsule') continue;
      for (const i of woodIndices) {
        const dA = Math.hypot(brush.a[0] - this.ax[i], brush.a[1] - this.ay[i], brush.a[2] - this.az[i]);
        const dB = Math.hypot(brush.b[0] - this.bx[i], brush.b[1] - this.by[i], brush.b[2] - this.bz[i]);
        if (dA < 1e-3 && dB < 1e-3) { this.brushMatch[b] = i; break; }
      }
    }

    // Flat adjacency list for nearby combustible capsules (propagation on multi-log structures like Cabane).
    const centerLimit = preset.worldHeight * 0.24;
    const gapLimit = preset.worldHeight * 0.065;
    const pairsA: number[] = [];
    const pairsB: number[] = [];
    for (let u = 0; u < woodIndices.length; u += 1) {
      const i = woodIndices[u];
      const pi = props[i].solid;
      for (let v = u + 1; v < woodIndices.length; v += 1) {
        const j = woodIndices[v];
        const pj = props[j].solid;
        const dc = Math.hypot(this.cx[i] - this.cx[j], this.cy[i] - this.cy[j], this.cz[i] - this.cz[j]);
        if (dc < centerLimit || segmentPairDist(pi.a, pi.b, pj.a, pj.b) < gapLimit + this.radius[i] + this.radius[j]) {
          pairsA.push(i); pairsB.push(j);
        }
      }
    }
    this.adjA = Int32Array.from(pairsA);
    this.adjB = Int32Array.from(pairsB);
    this.reset();
  }

  /** Restore exact initial burn state (deterministic reset). */
  reset(): void {
    this.fuel.set(this.initFuel);
    this.char.fill(0);
    this.ember.set(this.initEmber);
    this.wet.fill(0);
    this.heat.set(this.initHeat);
  }

  /** Prop index owning preset brush `brushIndex`, or -1. */
  propForBrush(brushIndex: number): number {
    return brushIndex >= 0 && brushIndex < this.brushMatch.length ? this.brushMatch[brushIndex] : -1;
  }

  /** Flame emission multiplier for a prop: full while fuel >= 0.45, gently easing to 0.5 as wood runs down. */
  fireScale(propIndex: number): number {
    if (propIndex < 0 || propIndex >= this.count) return 1;
    const f = this.fuel[propIndex];
    if (f < 0) return 1;
    const fuelFactor = f >= 0.45 ? 1 : 0.5 + 0.5 * clamp01((f - 0.08) / 0.37);
    const wetFactor = 1 - this.wet[propIndex] * 0.65;
    return fuelFactor * wetFactor;
  }

  /** Advance visual wood consumption by one fixed simulation step. Zero allocations. */
  step(
    dt: number,
    brushes: readonly FlameBrush[],
    worldHeight: number,
    wetFuel: WetFuel | undefined,
    _time: number,
  ): void {
    if (this.woodCount === 0 || dt <= 0) return;
    const n = this.count;
    this.propHeatIn.fill(0);
    this.propBlowIn.fill(0);
    this.propQuenchIn.fill(0);
    this.heatSpread.fill(0);

    // 1. Gather brush contributions (fire heat, breath stoking, water quenching).
    for (let b = 0; b < brushes.length; b += 1) {
      const brush = brushes[b];
      if (!brush.enabled) {
        const matched = this.propForBrush(b);
        if (matched >= 0 && wetFuel && !wetFuel.effective(brush).enabled) {
          this.propQuenchIn[matched] = Math.max(this.propQuenchIn[matched], 1);
        }
        continue;
      }
      if (brush.kind === 'fuel' || brush.kind === 'heat') {
        const matched = this.propForBrush(b);
        if (matched >= 0) {
          this.propHeatIn[matched] = Math.max(this.propHeatIn[matched], 0.95);
          continue;
        }
        const bx = brush.shape === 'capsule' ? (brush.a[0] + brush.b[0]) * 0.5 : brush.a[0];
        const by = brush.shape === 'capsule' ? (brush.a[1] + brush.b[1]) * 0.5 : brush.a[1];
        const bz = brush.shape === 'capsule' ? (brush.a[2] + brush.b[2]) * 0.5 : brush.a[2];
        const reach = Math.max(brush.radius + brush.softness + worldHeight * 0.08, worldHeight * 0.14);
        for (let i = 0; i < n; i += 1) {
          if (this.fuel[i] < 0) continue;
          const d = pointSegmentDist(bx, by, bz, this.ax[i], this.ay[i], this.az[i], this.bx[i], this.by[i], this.bz[i]) - this.radius[i];
          if (d < reach) {
            const w = clamp01(1 - Math.max(0, d) / reach);
            const h = w * 0.95;
            if (h > this.propHeatIn[i]) this.propHeatIn[i] = h;
          }
        }
      } else if (brush.kind === 'quench') {
        const reach = Math.max(brush.radius + brush.softness + worldHeight * 0.1, worldHeight * 0.24);
        for (let i = 0; i < n; i += 1) {
          if (this.fuel[i] < 0) continue;
          const d = pointSegmentDist(brush.a[0], brush.a[1], brush.a[2], this.ax[i], this.ay[i], this.az[i], this.bx[i], this.by[i], this.bz[i]) - this.radius[i];
          if (d < reach) {
            const w = clamp01(1 - Math.max(0, d) / reach);
            if (w > this.propQuenchIn[i]) this.propQuenchIn[i] = w;
          }
        }
      } else if (brush.kind === 'force' && brush.id === 'outil-souffle') {
        const reach = Math.max(brush.radius + brush.softness + worldHeight * 0.14, worldHeight * 0.3);
        for (let i = 0; i < n; i += 1) {
          if (this.fuel[i] < 0) continue;
          const d = pointSegmentDist(brush.a[0], brush.a[1], brush.a[2], this.ax[i], this.ay[i], this.az[i], this.bx[i], this.by[i], this.bz[i]) - this.radius[i];
          if (d < reach) {
            const w = clamp01(1 - Math.max(0, d) / reach);
            if (w > this.propBlowIn[i]) this.propBlowIn[i] = w;
          }
        }
      }
    }

    // 2. Local neighbour propagation (e.g. ignition pile -> front wall -> eaves on Cabane).
    const edges = this.adjA.length;
    for (let e = 0; e < edges; e += 1) {
      const i = this.adjA[e], j = this.adjB[e];
      const hi = this.heat[i], hj = this.heat[j];
      if (hi > 0.45 && this.wet[i] < 0.35 && hi > this.heatSpread[j]) this.heatSpread[j] = hi;
      if (hj > 0.45 && this.wet[j] < 0.35 && hj > this.heatSpread[i]) this.heatSpread[i] = hj;
    }

    // 3. Integrate per-log wetness, heat, charring, fuel reserve, and ember glow.
    for (let i = 0; i < n; i += 1) {
      let f = this.fuel[i];
      if (f < 0) continue;
      let c = this.char[i];
      let em = this.ember[i];
      let w = this.wet[i];
      let h = this.heat[i];

      const quench = this.propQuenchIn[i];
      const blow = this.propBlowIn[i];
      const heatSrc = this.propHeatIn[i];
      const spread = this.heatSpread[i];

      if (quench > 0) {
        w = clamp01(w + (0.65 + 0.9 * quench) * dt);
      } else {
        // Hot embers dry lightly damp wood very slowly; soaked wood stays damp.
        const dryRate = h > 0.3 ? 0.025 : 0.008;
        w = clamp01(w - dryRate * dt);
      }

      const spreadTarget = spread > 0.45 ? spread * 0.92 : 0;
      const rawTarget = Math.max(heatSrc, spreadTarget, em * 0.55);
      const targetHeat = clamp01(rawTarget + (h > 0.15 ? blow * 0.35 : 0)) * (1 - w * 0.92);
      const heatRate = quench > 0 ? 1.5 : targetHeat > h ? (heatSrc > 0 ? 0.55 : 0.14) : 0.18;
      h += (targetHeat - h) * Math.min(1, heatRate * dt);

      if (h > 0.32 && w < 0.38) {
        const dry = 1 - w;
        // Smooth asymptotic charring: gentle at t <= 2s (~0.06), strong by t = 30s (~0.68).
        const charRate = (1 - c) * 0.044 * h * dry * (1 + blow * 0.5);
        c = clamp01(c + charRate * dt);
        // Fuel reserve descends from 1.0 -> ~0.98 at 2s, ~0.60 at 30s, floor 0.08 around ~85s.
        const burnRate = (0.011 + 0.008 * c) * h * dry * (1 + blow * 0.45);
        f = Math.max(0.08, f - burnRate * dt);
      }

      const emberBase = h * (0.25 + 0.78 * Math.min(1, c * 1.45));
      const emberTarget = clamp01(emberBase + (c > 0.08 ? blow * 0.45 : 0)) * (1 - w * 0.95) * (f > 0.08 ? 1 : 0.5);
      const emberRate = quench > 0 ? 1.6 : blow > 0 ? 1.8 : emberTarget > em ? 0.42 : 0.25;
      em += (emberTarget - em) * Math.min(1, emberRate * dt);

      this.fuel[i] = f;
      this.char[i] = c;
      this.ember[i] = em;
      this.wet[i] = w;
      this.heat[i] = h;
    }
  }

  summary(): WoodBurnSummary {
    if (this.woodCount === 0) return { count: 0, meanFuel: 0, meanChar: 0, meanEmber: 0, meanWet: 0 };
    let sf = 0, sc = 0, se = 0, sw = 0;
    for (let i = 0; i < this.count; i += 1) {
      if (this.fuel[i] < 0) continue;
      sf += this.fuel[i]; sc += this.char[i]; se += this.ember[i]; sw += this.wet[i];
    }
    const inv = 1 / this.woodCount;
    return { count: this.woodCount, meanFuel: sf * inv, meanChar: sc * inv, meanEmber: se * inv, meanWet: sw * inv };
  }
}
