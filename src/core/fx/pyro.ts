/**
 * Pyrotechnic bursts as transient brushes (CPU only, no GPU state):
 * a detonation (hot core + radial blast lobes) and chemical powders (a
 * coloured flare: short fuel burst, the tint is applied by the renderer).
 * All effects are visual; nothing here models a real explosive or salt.
 */
import { blastBrushes, type BlastSpec } from './stage.ts';
import { blackbodyChromaticityRec709 } from '../../shared/blackbody.ts';
import { createBrush, type FlameBrush, type Vec3 } from '../sim/emitters.ts';

export type PowderId = 'cuivre' | 'strontium' | 'potassium' | 'magnesium' | 'lycopode';

export const POWDERS: readonly { id: PowderId; label: string; hint: string; color: readonly [number, number, number]; flash: number }[] = [
  { id: 'cuivre', label: 'Cuivre', hint: 'Flamme vert émeraude.', color: [0, 1, 0.24], flash: 0.2 },
  { id: 'strontium', label: 'Strontium', hint: 'Rouge carmin profond.', color: [1, 0.015, 0.05], flash: 0.2 },
  { id: 'potassium', label: 'Potassium', hint: 'Violet lilas.', color: [0.5, 0.06, 1], flash: 0.15 },
  { id: 'magnesium', label: 'Magnésium', hint: 'Blanc aveuglant.', color: [1, 1, 1], flash: 1.4 },
  { id: 'lycopode', label: 'Lycopode', hint: 'Flash doré, poudre qui s’embrase d’un coup.', color: [1, 0.55, 0.05], flash: 0.9 },
];

/**
 * C211: `color` is a hue with (almost) no share of its weakest channel: the film (filmFire, C210) keeps the grey
 * of a pixel as it is and only gives contrast to the rest, so a pale tint came out as grey smoke. In the flame
 * the hue peaks as high as the orange of the wood (2.4 for a chroma of unit luminance).
 */
export const POWDER_PEAK = 2.4;
export const powderFlame = (color: readonly [number, number, number]): [number, number, number] => [color[0] * POWDER_PEAK, color[1] * POWDER_PEAK, color[2] * POWDER_PEAK];

/** C211: filter that turns the light of a wood fire (1900 K) into the light of the powder, at the same luminance. */
export function powderLight(color: readonly [number, number, number]): [number, number, number] {
  const wood = blackbodyChromaticityRec709(1900), luma = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const gain = Math.min(1.5, luma(wood) / Math.max(1e-3, luma(color)));
  return [0, 1, 2].map((k) => Math.min(8, color[k] * gain / Math.max(0.05, wood[k]))) as [number, number, number];
}

/**
 * C211: what the camera makes of a detonation, from its envelope (1 at the blow, then 0). The ball burns
 * through (its unburnt gas does not stay dark, part of the volume shines under the skins), the ground does
 * not burn white (`light`), the ball fits in the box (`fit`, share of its narrow side), and the smoke thrown at the sides fades before the faces of the simulated box.
 */
export const BLAST_LOOK = { seconds: 0.45, body: 0.5, light: 6, edge: 1.6, fit: 1.5 } as const;
/** `shock` (0…1 in 0.4 s): the ball takes a moment to grow, the ground must not darken before it shines. */
export const blastLight = (blast: number, shock = 1): number => {
  const grown = Math.min(1, Math.max(0, (shock - 0.35) / 0.45));
  return 1 / (1 + BLAST_LOOK.light * Math.max(0, blast) * grown * grown * (3 - 2 * grown));
};

/** Weight of the powder in the flame, from its envelope: the hue holds, then leaves (half mixed with orange it is pale). */
export const powderHold = (envelope: number): number => Math.min(0.92, 1 - (1 - Math.min(1, Math.max(0, envelope))) ** 3);

const DIRECTIONS: readonly Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -0.4, 0], [0, 0, 1], [0, 0, -1]];

interface Burst { readonly kind: 'detonate' | 'powder'; readonly point: Vec3; readonly h: number; time: number; readonly duration: number; /** C212: the recipe's own ball, and which one it is. */ readonly spec?: BlastSpec; readonly seed?: number }

export const DETONATION_SECONDS = 0.5;
export const POWDER_SECONDS = 0.7;

export class PyroSession {
  private bursts: Burst[] = [];

  detonate(point: Vec3, h: number, spec?: BlastSpec, seed = 0): void {
    this.bursts = this.bursts.filter(b => b.kind !== 'detonate');
    this.bursts.push({ kind: 'detonate', point: [...point], h, time: 0, duration: spec?.seconds ?? DETONATION_SECONDS, spec, seed });
  }

  powder(point: Vec3, h: number): void {
    this.bursts = this.bursts.filter(b => b.kind !== 'powder');
    this.bursts.push({ kind: 'powder', point: [...point], h, time: 0, duration: POWDER_SECONDS });
  }

  get active(): boolean { return this.bursts.length > 0; }

  reset(): void { this.bursts = []; }

  /** One simulated step; at most `room` brushes, the detonation first. */
  update(dt: number, room: number): FlameBrush[] {
    if (!(dt > 0) || this.bursts.length === 0) return [];
    const out: FlameBrush[] = [];
    for (const burst of this.bursts) {
      const t = burst.time / burst.duration;
      const envelope = Math.max(0, Math.min(1, t * 8)) * (1 - t);
      const h = burst.h, p = burst.point;
      if (burst.spec) out.push(...blastBrushes(burst.spec, p, burst.time, burst.seed ?? 0, room - out.length));
      else if (burst.kind === 'detonate') {
        if (out.length < room) out.push(createBrush('pyro-noyau', { kind: 'fuel', shape: 'sphere', a: p, radius: h * (0.06 + 0.1 * t), softness: h * 0.05, fuelRate: 90 * envelope, heat: 1.5 * envelope, flicker: 0.1 }));
        const lobes = Math.min(DIRECTIONS.length, room - out.length);
        for (let i = 0; i < lobes; i += 1) {
          const d = DIRECTIONS[i];
          out.push(createBrush(`pyro-souffle-${i}`, {
            kind: 'force', shape: 'sphere', a: [p[0] + d[0] * h * 0.08, p[1] + d[1] * h * 0.08, p[2] + d[2] * h * 0.08],
            radius: h * 0.14, softness: h * 0.08, direction: d, strength: h * 45 * envelope,
          }));
        }
      } else if (out.length < room) {
        out.push(createBrush('pyro-poudre', { kind: 'fuel', shape: 'sphere', a: p, radius: h * 0.07, softness: h * 0.04, fuelRate: 40 * envelope, heat: 1.2 * envelope, speed: h * 0.6, velocityResponse: 6, flicker: 0.3 }));
      }
      burst.time += dt;
    }
    this.bursts = this.bursts.filter(b => b.time < b.duration);
    return out;
  }
}
