/**
 * C212: what a recipe plays by itself on the simulated clock, on the CPU: sources that circle the
 * axis (« Tornade »), a fireball of its own and the fire it leaves (« Explosion »). Visual only.
 * Everything depends on the simulated time and the count of blasts: a reset replays the same.
 */
import { createBrush, type FlameBrush, type Vec3 } from '../sim/emitters.ts';

export interface SpinSpec {
  /** Brushes that circle the vertical axis; their direction turns with them. */
  readonly ids: readonly string[];
  /** Turns per simulated second (positive: from x to z). */
  readonly turns: number;
}

/** A point or direction turned about the vertical axis. */
export function turned(p: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c];
}

export function spinBrushes(brushes: readonly FlameBrush[], spin: SpinSpec, time: number): readonly FlameBrush[] {
  const angle = (time * spin.turns % 1) * 2 * Math.PI;
  return brushes.map((b) => (spin.ids.includes(b.id) ? { ...b, a: turned(b.a, angle), b: b.shape === 'capsule' ? turned(b.b, angle) : b.b, direction: turned(b.direction, angle) } : b));
}

export interface BlastSpec {
  /** How long the gas is thrown (s). */
  readonly seconds: number;
  /** Radius of the ball at the blow (m). */
  readonly radius: number;
  /** Fuel thrown per second and per unit weight, and its heat. */
  readonly fuel: number;
  readonly heat: number;
  /** Push of the ball: upward, and sideways in each lobe (m/s²). */
  readonly lift: number;
  readonly push: number;
  /** The fire left on the ground: it takes the place of the recipe's brushes, over `grow` seconds. */
  readonly after: readonly FlameBrush[];
  readonly grow: number;
}

/** 0…1, the same for the same blast. */
export const chance = (seed: number, k: number): number => { const s = Math.sin(seed * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

/** Pockets of gas around the ball: they catch a moment later, each on its side. */
export const BLAST_POCKETS = 3;

/**
 * Brushes of one blast, `t` seconds after the blow; at most `room`, the ball first. No two sides are
 * alike: a ball pushed the same way on every axis gave a flat, symmetrical cushion.
 */
export function blastBrushes(spec: BlastSpec, point: Vec3, t: number, seed: number, room: number): FlameBrush[] {
  if (!(t >= 0) || t >= spec.seconds) return [];
  const r = spec.radius, u = t / spec.seconds, out: FlameBrush[] = [];
  const fade = Math.min(1, t * 30) * (1 - u) ** 1.5;
  const add = (id: string, patch: Partial<Omit<FlameBrush, 'id'>>) => { if (out.length < room) out.push(createBrush(id, patch)); };
  add('pyro-noyau', { kind: 'fuel', shape: 'sphere', a: [point[0], point[1] + r * 1.4 * u, point[2]], radius: r * (0.5 + 0.5 * Math.min(1, u * 3)), softness: r * 0.5, fuelRate: spec.fuel * fade, heat: spec.heat, flicker: 0.5 });
  add('pyro-souffle-haut', { kind: 'force', shape: 'sphere', a: [point[0], point[1] + r * (0.4 + 1.5 * u), point[2]], radius: r * 0.9, softness: r * 0.8, direction: [0, 1, 0], strength: spec.lift * fade });
  const start = chance(seed, 1) * 2 * Math.PI;
  for (let k = 0; k < BLAST_POCKETS; k += 1) {
    const angle = start + (k + 0.5 * chance(seed, k + 2)) * 2 * Math.PI / BLAST_POCKETS, up = 0.35 + 0.9 * chance(seed, k + 7), power = 0.6 + 0.7 * chance(seed, k + 12);
    const d: Vec3 = [Math.cos(angle), up, Math.sin(angle)], away = r * (0.35 + 1.2 * u);
    const at: Vec3 = [point[0] + d[0] * away, point[1] + d[1] * away * 0.8, point[2] + d[2] * away];
    add(`pyro-souffle-${k}`, { kind: 'force', shape: 'sphere', a: at, radius: r * 0.6, softness: r * 0.6, direction: d, strength: spec.push * power * fade });
    const late = t - 0.05 - 0.09 * k;
    if (late > 0) add(`pyro-poche-${k}`, { kind: 'fuel', shape: 'sphere', a: at, radius: r * (0.22 + 0.2 * chance(seed, k + 20)), softness: r * 0.3, fuelRate: spec.fuel * 0.8 * fade, heat: spec.heat * 0.9, flicker: 0.6 });
  }
  return out;
}

/** The fire left on the ground, `t` seconds after the blow. */
export const aftermath = (spec: BlastSpec, t: number): readonly FlameBrush[] => {
  const level = Math.min(1, Math.max(0, (t - spec.seconds * 0.4) / spec.grow));
  return spec.after.map((b) => (level > 0 ? { ...b, fuelRate: b.fuelRate * level } : { ...b, enabled: false }));
};
