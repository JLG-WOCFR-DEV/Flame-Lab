/**
 * C187: heat of the coal bed under the logs, a small grid on the ground, CPU
 * only and deterministic (simulated steps, no GPU read-back). The CPU does not
 * know where the wood burns: the bed follows the estimated strength of the
 * hearth, gathers under the crossing, takes heat slowly and keeps it well after
 * the flames. Water puts out the coals it falls on, the bellows wake those that
 * are still red. It only feeds the drawing: no fuel, no force, no flame.
 */
import type { FlameBrush } from './emitters.ts';

export const EMBER_BED = Object.freeze({
  size: 32,
  /** Half-side of the grid and radius of the coals (m). */
  half: 0.4, radius: 0.36,
  /** Seconds to take the heat of the hearth, and to lose it without flames. */
  rise: 30, fall: 210,
  /** Simulated steps between two updates of the grid. */
  every: 6,
  /** Water: heat lost per second at the centre of the jet, wetness gained, and drying time (s). */
  quench: 2.6, soak: 0.9, dry: 70,
  /** Bellows: extra glow at full strength, only above this heat. */
  boost: 0.45, wakes: 0.12,
});

const hash = (n: number) => { const s = Math.sin(n * 91.17 + 47.3) * 43758.5453; return s - Math.floor(s); };

export class EmberBedHeat {
  /** Glow 0…1 of each cell, x fastest, as bytes for the texture. */
  readonly bytes = new Uint8Array(EMBER_BED.size ** 2);
  readonly heat = new Float32Array(EMBER_BED.size ** 2);
  private readonly wet = new Float32Array(EMBER_BED.size ** 2);
  private readonly blown = new Float32Array(EMBER_BED.size ** 2);
  /** Share of the hearth's heat each cell can take: the crossing first, unevenly. */
  private readonly share: Float32Array;
  private pending = 0;

  constructor(center: readonly [number, number]) {
    const { size, radius } = EMBER_BED;
    this.share = Float32Array.from({ length: size ** 2 }, (_, i) => {
      const [x, z] = this.position(i);
      const r = Math.hypot(x - center[0], z - center[1]) / radius;
      return Math.max(0, 1 - r * r) ** 0.8 * (0.55 + 0.6 * hash(i));
    });
  }

  /** Ground position (x, z) of the centre of cell `i`. */
  position(i: number): [number, number] {
    const { size, half } = EMBER_BED;
    return [((i % size + 0.5) / size * 2 - 1) * half, ((Math.floor(i / size) + 0.5) / size * 2 - 1) * half];
  }

  /** One simulated step; true when the bytes changed. `level`: estimated strength of the hearth, 0…1. */
  step(dt: number, level: number, tools: readonly FlameBrush[]): boolean {
    this.pending += 1;
    if (this.pending < EMBER_BED.every) return false;
    const t = dt * this.pending;
    this.pending = 0;
    const { rise, fall, quench, soak, dry, boost, wakes } = EMBER_BED;
    const strength = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
    // A weak hearth still feeds its coals: they outlive the flames.
    const feed = Math.sqrt(strength);
    const water = tools.filter((b) => b.kind === 'quench' && b.enabled && b.strength > 0);
    const air = tools.filter((b) => b.id === 'outil-souffle' && b.enabled && b.strength > 0);
    let changed = false;
    for (let i = 0; i < this.heat.length; i += 1) {
      const target = this.share[i] * feed * (1 - this.wet[i]);
      const h = this.heat[i];
      let next = h + (target - h) * (1 - Math.exp(-t / (target > h ? rise : fall)));
      if (this.wet[i] > 0) this.wet[i] = Math.max(0, this.wet[i] - t / dry);
      this.blown[i] *= Math.exp(-t / 0.9);
      if (water.length > 0 || air.length > 0) {
        const [x, z] = this.position(i);
        for (const jet of water) {
          const w = footprint(jet, x, z);
          if (w > 0) { next *= Math.exp(-w * quench * t); this.wet[i] = Math.min(1, this.wet[i] + w * soak * t); }
        }
        if (next > wakes) for (const jet of air) this.blown[i] = Math.max(this.blown[i], footprint(jet, x, z) * Math.min(1, next * 2));
      }
      this.heat[i] = next;
      const byte = Math.round(255 * Math.min(1, next + this.blown[i] * boost));
      if (byte !== this.bytes[i]) { this.bytes[i] = byte; changed = true; }
    }
    return changed;
  }

  reset(): void {
    this.heat.fill(0); this.wet.fill(0); this.blown.fill(0); this.bytes.fill(0);
    this.pending = 0;
  }
}

/** Weight 0…1 of a tool on the ground at (x, z): where its axis comes within its radius of the coals. */
function footprint(tool: FlameBrush, x: number, z: number): number {
  const [ax, ay, az] = tool.a, dx = tool.b[0] - ax, dy = tool.b[1] - ay, dz = tool.b[2] - az;
  const length2 = Math.max(1e-9, dx * dx + dy * dy + dz * dz);
  const t = Math.min(1, Math.max(0, ((x - ax) * dx - ay * dy + (z - az) * dz) / length2));
  const reach = tool.radius + tool.softness;
  const d = Math.hypot(ax + t * dx - x, ay + t * dy, az + t * dz - z);
  return Math.max(0, 1 - (d / Math.max(1e-5, reach)) ** 2);
}
