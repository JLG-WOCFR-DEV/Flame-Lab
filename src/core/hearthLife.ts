/**
 * C177: a hearth one leaves alone. Three small things, CPU only, counted in simulated steps:
 *
 *   sap      now and then a pocket of sap bursts in hot wood: one event gives the place, and the crack, the
 *            short jet of flame and the sparks all start from it. Drawn from a fixed seed, never twice in
 *            `minGap` seconds, never on wet wood, and a hearth that is out stays silent;
 *   pace     how fast the wood burns against the gas. Only the wood changes (FlameSolver `woodRate`): the
 *            flames keep their size and their speed while a log burns down in twenty seconds, or lasts;
 *   hearthside  the fireplace to watch: slow wood, a fresh log before the fire weakens, a camera that hardly moves.
 *
 * Visual effects only: no real wood burns by these figures.
 */
import type { Vec3 } from './sim/emitters.ts';
import type { SolidShape } from './sim/solids.ts';
import { createEmberRandom, pcg } from './embers/emberModel.ts';
import { logFrame, type LogFrame } from './sim/woodWetness.ts';

export const SAP = {
  /** Seconds before the first one may burst, between two at least, and on average beyond that in a full fire. */
  first: 5, minGap: 3.6, meanGap: 7, maxGap: 18,
  /** Strength of the hearth under which nothing bursts any more. */
  quiet: 0.12,
  /** Water of the bark above which its sap stays quiet. */
  damp: 0.12,
  /** Jet of flame (s), and how long the light of the crack lasts (s). */
  jet: 0.15, glow: 0.09,
} as const;

export interface SapPop { readonly point: Vec3; readonly normal: Vec3; /** 0.4…1. */ readonly power: number }

export class SapPockets {
  private random = createEmberRandom(0);
  private wait: number = SAP.first;
  constructor() { this.reset(); }

  reset(): void { this.random = createEmberRandom(pcg(0x5a9)); this.wait = SAP.first; }

  /** One simulated step; `place` finds hot dry wood, or nothing this time. */
  step(dt: number, level: number, place: (random: () => number) => Omit<SapPop, 'power'> | null): SapPop | null {
    if (!(level > SAP.quiet)) return null;
    this.wait -= dt;
    if (this.wait > 0) return null;
    const lively = 0.35 + 0.65 * Math.min(1, level);
    this.wait = Math.min(SAP.maxGap, SAP.minGap - Math.log(Math.max(1e-6, 1 - this.random())) * SAP.meanGap / lively);
    const found = place(this.random), force = this.random();
    return found ? { ...found, power: 0.4 + 0.6 * force * force } : null;
  }
}

const inside = (p: Vec3, { mid, axis, half, radius }: LogFrame, margin: number) => {
  const d = [p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]], along = Math.max(-half, Math.min(half, d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]));
  return Math.hypot(d[0] - axis[0] * along, d[1] - axis[1] * along, d[2] - axis[2] * along) < radius + margin;
};

/**
 * A point of the bark that may burst: near the heart of the fire at first, anywhere on the logs once they
 * burn whole, on the open side of the wood and above the ground. `wetAt`: water of a log at a point (0…1).
 */
export function sapPlace(logs: readonly SolidShape[], random: () => number, fireTime: number, wetAt: (log: number, p: Vec3) => number = () => 0): Omit<SapPop, 'power'> | null {
  if (logs.length === 0) return null;
  const frames = logs.map((log) => logFrame(log)), spread = 0.35 + 0.45 * Math.min(1, Math.max(0, fireTime) / 90);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const index = Math.min(logs.length - 1, Math.floor(random() * logs.length)), { mid, axis, e1, e2, half, radius } = frames[index];
    const heart = -(mid[0] * axis[0] + (mid[1] - 0.15) * axis[1] + mid[2] * axis[2]);
    const along = Math.max(-0.85 * half, Math.min(0.85 * half, heart + (random() * 2 - 1) * spread * half)), turn = random() * 2 * Math.PI;
    const normal = [0, 1, 2].map((k) => e1[k] * Math.cos(turn) + e2[k] * Math.sin(turn)) as [number, number, number];
    const point = [0, 1, 2].map((k) => mid[k] + axis[k] * along + normal[k] * radius) as [number, number, number];
    if (normal[1] < -0.35 || point[1] < 0.03 || wetAt(index, point) > SAP.damp) continue;
    if (frames.some((other, k) => k !== index && inside(point, other, 0.02))) continue;
    return { point, normal };
  }
  return null;
}

/** Speed of the wood against the gas. `fast`: embers in some twenty seconds; it stops by itself once the hearth is down to `embers`. */
export const WOOD_PACE = { fast: 12, slow: 0.35, embers: 0.1 } as const;

export const HEARTHSIDE = {
  /** Strength of the hearth under which a log is added, well before it can no longer light one; seconds between two at least, of the clock of the wood. */
  feedBelow: 0.42, feedGap: 45,
  /** Sway of the camera: degrees around and up, share of the distance, their periods (s), and the time it takes to start. */
  turn: 5, rise: 1, dolly: 0.03, turnSeconds: 97, riseSeconds: 71, dollySeconds: 53, ease: 8,
} as const;

/** Angle around (rad), angle up (rad) and scale of the distance, `t` seconds after it started: from rest, back and forth, never far. */
export function hearthsideSway(t: number): { readonly turn: number; readonly rise: number; readonly dolly: number } {
  const h = HEARTHSIDE, on = Math.min(1, Math.max(0, t) / h.ease), start = on * on * (3 - 2 * on), wave = (seconds: number) => start * Math.sin(2 * Math.PI * t / seconds);
  return { turn: wave(h.turnSeconds) * h.turn * Math.PI / 180, rise: wave(h.riseSeconds) * h.rise * Math.PI / 180, dolly: 1 - wave(h.dollySeconds) * h.dolly };
}
