/**
 * C213 (C176.1): lighting the hearth by hand. A cold hearth keeps its kindling until a match touches it;
 * the small wood catches from that point, spreads under the logs, then the priming of the recipe takes over
 * and the wood burns on its own, as after any start of « Bûches qui se consument ».
 *
 * CPU only and deterministic, counted in simulated steps: a pause holds the match in the air. The breath
 * helps the small flame, water puts it out and leaves the kindling damp for a while: a match on damp wood
 * goes out, and another one may be tried. Visual effects only.
 */
import type { FlameBrush, Vec3 } from './sim/emitters.ts';

export const LIGHTING = {
  /** Where the match touches the kindling (m), in the opening of the logs that faces the camera. */
  contact: [0.14, 0.05, 0.185] as Vec3,
  /** Seconds: the fresh wood is seen alone (relight), the match flares, it goes to the kindling, it dies on damp wood. */
  look: 0.7, flare: 0.6, carry: 1, fizzle: 0.9,
  /** Seconds for the kindling to catch entirely, and how much faster under a full breath. */
  takes: 6.5, breath: 1.4,
  /** Water: dampness gained and flame lost per second of a full jet, drying time (s), dampness a match cannot light. */
  soak: 1.6, douse: 1.1, dries: 25, refuses: 0.2,
  /** Tools count within this distance of the kindling (m). */
  reach: 0.42,
  /** Strength of the hearth when the kindling is ablaze: where its burn curve starts. */
  full: 0.9,
} as const;

/** `feu`: burning, or burnt out. `froid`: waiting for a match. `allumette`: the match is on its way. `prend`: the kindling catches. */
export type LightingPhase = 'feu' | 'froid' | 'allumette' | 'prend';

/** What the tools do near the kindling during one step, each 0…1. */
export interface KindlingTouch { readonly breath: number; readonly water: number; readonly flame: number }
export const NO_TOUCH: KindlingTouch = { breath: 0, water: 0, flame: 0 };

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
export const ease = (from: number, to: number, x: number) => { const t = clamp01((x - from) / (to - from)); return t * t * (3 - 2 * t); };

/** What the brushes of the tools do near the kindling. */
export function kindlingTouch(brushes: readonly FlameBrush[]): KindlingTouch {
  let breath = 0, water = 0, flame = 0;
  for (const b of brushes) {
    if (!b.enabled) continue;
    const [x, y, z] = b.a, [cx, cy, cz] = LIGHTING.contact;
    const near = clamp01(1 - (Math.hypot(x - cx * 0.5, y - cy, z - cz * 0.5) - b.radius) / LIGHTING.reach);
    if (near <= 0) continue;
    if (b.id === 'outil-souffle') breath = Math.max(breath, near * clamp01(b.strength / 45));
    else if (b.kind === 'quench') water = Math.max(water, near * clamp01(b.strength / 7));
    else if (b.kind !== 'force' && b.heat > 0.2) flame = Math.max(flame, near);
  }
  return breath || water || flame ? { breath, water, flame } : NO_TOUCH;
}

export class HearthLighting {
  private state: LightingPhase = 'feu';
  /** Seconds since the match was struck (negative: not yet). */
  private age = 0;
  private grown = 1;
  private wet = 0;
  /** Simulated time at which the burn curve of the fire starts. */
  private from = 0;
  private struck = 0;
  private cold = false;

  /** This fire started from a cold hearth: its kindling is drawn. */
  get laid(): boolean { return this.cold; }
  get phase(): LightingPhase { return this.state; }
  /** Share of the kindling on fire, 0…1. */
  get growth(): number { return this.grown; }
  get damp(): number { return this.wet; }
  /** Age of the match (s), or null without one. It stays a moment in the kindling it lit. */
  get match(): number | null { return this.state === 'allumette' || (this.state === 'prend' && this.age < 60) ? this.age : null; }
  /** Matches struck so far: only grows (sound). */
  get strikes(): number { return this.struck; }
  /** The match meets wood too damp to catch. */
  get refused(): boolean { return this.state === 'allumette' && this.age >= LIGHTING.flare + LIGHTING.carry; }

  /** Start of a scene: burning at once, or cold. */
  reset(cold: boolean): void {
    this.cold = cold; this.state = cold ? 'froid' : 'feu'; this.age = 0; this.grown = cold ? 0 : 1; this.wet = 0; this.from = 0;
  }

  /** A match, after `wait` seconds; false unless the hearth is cold. */
  strike(wait = 0): boolean {
    if (this.state !== 'froid') return false;
    this.state = 'allumette'; this.age = -Math.max(0, wait);
    return true;
  }

  /** Age of the fire on its burn curve (s). */
  fireTime(time: number): number { return Math.max(0, time - this.from); }

  /** Strength of the hearth while it is not on its burn curve yet; null once it is. */
  get early(): number | null { return this.state === 'feu' ? null : this.state === 'prend' ? LIGHTING.full * this.grown ** 1.5 : 0; }

  /** One simulated step ending at `time`. */
  step(dt: number, time: number, touch: KindlingTouch = NO_TOUCH): void {
    if (this.state === 'feu') return;
    const { flare, carry, fizzle, takes, breath, soak, douse, dries, refuses } = LIGHTING;
    this.wet = clamp01(touch.water > 0 ? this.wet + touch.water * soak * dt : this.wet - (dt / dries) * (1 + 6 * touch.flame));
    if (this.state !== 'prend' && touch.flame > 0.3 && this.wet < refuses) { this.catch(60); return; }
    if (this.state === 'allumette') {
      const before = this.age;
      this.age += dt;
      if (before <= 0 && this.age > 0) this.struck += 1;
      if (this.age < flare + carry) return;
      if (this.wet < refuses) this.catch(this.age);
      else if (this.age >= flare + carry + fizzle) { this.state = 'froid'; this.age = 0; }
      return;
    }
    if (this.state !== 'prend') return;
    this.age += dt;
    this.grown = clamp01(this.grown + dt * ((1 + breath * touch.breath) * (touch.water > 0 ? 0 : 1) / takes - touch.water * douse));
    if (this.grown <= 0) { this.state = 'froid'; this.age = 0; }
    else if (this.grown >= 1) { this.state = 'feu'; this.from = time; }
  }

  private catch(age: number): void { this.state = 'prend'; this.age = age; this.grown = 0.02; }
}

/** The kindling on fire: a small flame at the contact that becomes the priming `source` of the recipe. C215: it starts gently, a full jet at once blew a round bubble. */
export function kindlingBrush(source: FlameBrush, growth: number): FlameBrush {
  if (growth >= 1) return source;
  const g = clamp01(growth), e = ease(0.2, 1, g), mix = (p: number, q: number, t: number) => p + (q - p) * t, c = LIGHTING.contact;
  const at = (end: Vec3): Vec3 => [mix(c[0], end[0], e), mix(c[1], end[1], e), mix(c[2], end[2], e)];
  return { ...source, a: at(source.a), b: at(source.b), radius: mix(0.032, source.radius, g ** 0.8), softness: mix(0.025, source.softness, g), fuelRate: source.fuelRate * mix(1.5, 1.7, g) * mix(0.12, 1, ease(0.02, 0.16, g)), heat: source.heat };
}

export interface MatchPose { /** Head of the match (m). */ readonly at: Vec3; /** Size of its flame, 0…1 (a little more when it flares). */ readonly flame: number; readonly visible: boolean }

/** Where the match starts: right of the camera's view, above the stones. */
const HAND: Vec3 = [0.44, 0.33, 0.42];

/** The match `age` seconds after it was struck: it flares in the air, goes down to the kindling, stays there and burns out. */
export function matchPose(age: number, refused = false): MatchPose {
  const { flare, carry, fizzle, contact } = LIGHTING, gone = flare + carry;
  const t = ease(flare * 0.8, gone, age), lift = 0.05 * Math.sin(Math.PI * t);
  const at: Vec3 = [HAND[0] + (contact[0] - HAND[0]) * t, HAND[1] + (contact[1] - HAND[1]) * t + lift, HAND[2] + (contact[2] - HAND[2]) * t];
  const lit = ease(0, 0.12, age) * (1 + 0.8 * Math.exp(-(((age - 0.16) / 0.12) ** 2)));
  const out = refused ? 1 - ease(gone, gone + fizzle * 0.5, age) : 1 - ease(gone + 1, gone + 3, age);
  return { at, flame: age < 0 ? 0 : lit * out, visible: age >= -0.25 && age < gone + (refused ? fizzle : 4.5) };
}
