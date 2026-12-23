/**
 * C203: « Sauver la cabane ». The fire starts at the foot of the wall, then firebrands fall on the
 * house one after the other; the player has a watering can. Won when nothing burns any more after the
 * last firebrand, lost when a part of the house comes down or when too little of it is left.
 *
 * Counted in simulated steps on the CPU: the same rescue always sends the same firebrands. What the
 * house looks like is known from the GPU count (sim/woodTally.ts), asked for now and then by the page;
 * it ends the game and fills the gauge, and never changes the simulation. Visual effects only.
 */
import { brushWeight, createBrush, type FlameBrush, type Vec3 } from './sim/emitters.ts';
import type { WoodTally } from './sim/woodTally.ts';

export interface Firebrand {
  /** Simulated second at which it touches the house. */
  readonly at: number;
  readonly point: Vec3;
}

export interface RescueSpec {
  readonly brands: readonly Firebrand[];
  /** The recipe brush that starts the fire burns out by itself: full until `hold`, gone `fade` seconds later. */
  readonly pile: { readonly id: string; readonly hold: number; readonly fade: number };
  /** C209: a lost house comes down: collapse groups in their order, seconds after the end. */
  readonly ruin?: readonly { readonly group: string; readonly after: number }[];
}

export const RESCUE = {
  /** Flight of a firebrand (s) and where it comes from, relative to its landing point (m). */
  flight: 1.3, from: [-0.55, 1.15, 0.35] as Vec3,
  /** A firebrand on the house burns this long (s), dying over the last `embers` seconds. */
  burns: 9, embers: 2,
  /** Water needed to put it out, in seconds of a full jet. */
  drown: 0.5,
  /** Reach of the watering can on a house, as a share of its usual one. */
  water: 0.8,
  /** Under this share of sound wood the house is lost. */
  ruin: 0.35,
  /** Seconds without a flame before the house is safe: the wood may still flare up. */
  calm: 2,
  /** Simulated seconds between two counts. */
  every: 0.4,
  /** Burning cells at which the fire sounds at its loudest. */
  loud: 5000,
} as const;

export type RescuePhase = 'running' | 'won' | 'lost';

export interface RescueView {
  readonly phase: RescuePhase;
  /** Share of the house that stands and has not charred, 0…1. */
  readonly sound: number;
  readonly burning: number;
  readonly hottest: Vec3 | null;
  /** Firebrands still to come. */
  readonly brands: number;
  readonly seconds: number;
  /** The watering can is held but has nothing left: it fills again once released. */
  readonly empty: boolean;
}

export class CabinRescue {
  private readonly spec: RescueSpec;
  private phase: RescuePhase = 'running';
  private tally: WoodTally = { sound: 1, burning: 0, hottest: null, fallen: [], fellAt: [] };
  private time = 0;
  private calmSince: number | null = null;
  private lostAt: number | null = null;
  private dryCan = false;
  /** Water received by each firebrand (s of full jet). */
  private readonly wet: number[];

  constructor(spec: RescueSpec) { this.spec = spec; this.wet = spec.brands.map(() => 0); }

  get view(): RescueView {
    return { phase: this.phase, sound: this.tally.sound, burning: this.tally.burning, hottest: this.tally.hottest, seconds: this.time, empty: this.dryCan,
      brands: this.spec.brands.filter((brand) => brand.at > this.time).length };
  }

  /** Estimated strength of the fire for the sound, 0…1. */
  get fire(): number { return Math.min(1, Math.sqrt(this.tally.burning / RESCUE.loud)); }

  /** The recipe brushes: the pile burns out. */
  source(brushes: readonly FlameBrush[]): readonly FlameBrush[] {
    const { id, hold, fade } = this.spec.pile;
    if (this.time <= hold) return brushes;
    const level = Math.max(0, 1 - (this.time - hold) / fade);
    return brushes.map((brush) => (brush.id === id ? (level > 0 ? { ...brush, fuelRate: brush.fuelRate * level, heat: brush.heat * level } : { ...brush, enabled: false }) : brush));
  }

  /** Firebrands of this step, one brush each; water on one of them puts it out. */
  step(dt: number, time: number, tools: readonly FlameBrush[], holding = false): readonly FlameBrush[] {
    this.time = time;
    this.dryCan = holding && !tools.some((tool) => tool.kind === 'quench');
    if (this.phase !== 'running') return [];
    const out: FlameBrush[] = [];
    this.spec.brands.forEach((brand, i) => {
      const age = time - brand.at;
      if (age < -RESCUE.flight || age > RESCUE.burns || this.wet[i] >= RESCUE.drown) return;
      const left = Math.max(0, -age) / RESCUE.flight, [fx, fy, fz] = RESCUE.from;
      // Thrown by the draught: level at first, then it falls faster and faster.
      const p: Vec3 = [brand.point[0] + fx * left, brand.point[1] + fy * (1 - (1 - left) ** 2), brand.point[2] + fz * left];
      if (age >= 0) for (const tool of tools) if (tool.kind === 'quench' && tool.enabled) this.wet[i] += brushWeight(tool, p) * Math.min(1, tool.strength / 14) * dt;
      const level = age < 0 ? 0.75 : Math.min(1, (RESCUE.burns - age) / RESCUE.embers) * (1 - this.wet[i] / RESCUE.drown);
      if (level > 0) out.push(createBrush(`brandon-${i}`, { kind: 'fuel', shape: 'sphere', a: p, radius: age < 0 ? 0.035 : 0.09, softness: 0.04, fuelRate: 9 * level, heat: 1.1, flicker: 0.5 }));
    });
    return out;
  }

  /** C209: collapse groups that nothing holds any more at `time`. */
  ruined(time: number): readonly string[] {
    const lost = this.lostAt;
    return lost === null ? [] : (this.spec.ruin ?? []).filter(({ after }) => time - lost >= after).map(({ group }) => group);
  }

  /** A count of the house taken at `time`. */
  judge(tally: WoodTally, time: number): void {
    if (this.phase !== 'running') return;
    this.tally = tally;
    if (tally.fallen.some(Boolean) || tally.sound < RESCUE.ruin) { this.phase = 'lost'; this.lostAt = time; return; }
    const last = Math.max(0, ...this.spec.brands.map((brand, i) => (this.wet[i] >= RESCUE.drown ? brand.at : brand.at + RESCUE.burns)));
    if (tally.burning > 0 || time < last) { this.calmSince = null; return; }
    this.calmSince ??= time;
    if (time - this.calmSince >= RESCUE.calm) this.phase = 'won';
  }
}

/** Where the fire is, seen from the camera: a few words for a player who does not see it. */
export function whereIsFire(hottest: Vec3, camera: Vec3, roof: number): string {
  const length = Math.hypot(camera[0], camera[2]) || 1, fx = camera[0] / length, fz = camera[2] / length;
  const front = hottest[0] * fx + hottest[2] * fz, right = hottest[0] * fz - hottest[2] * fx;
  const side = front < -0.12 ? 'derrière' : right > 0.25 ? 'à droite' : right < -0.25 ? 'à gauche' : 'devant';
  return hottest[1] > roof ? `sur le toit, ${side}` : side;
}
