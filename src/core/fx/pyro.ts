/**
 * Pyrotechnic bursts as transient brushes (CPU only, no GPU state):
 * a detonation (hot core + radial blast lobes) and chemical powders (a
 * coloured flare: short fuel burst, the tint is applied by the renderer).
 * All effects are visual; nothing here models a real explosive or salt.
 */
import { createBrush, type FlameBrush, type Vec3 } from '../sim/emitters.ts';

export type PowderId = 'cuivre' | 'strontium' | 'potassium' | 'magnesium' | 'lycopode';

export const POWDERS: readonly { id: PowderId; label: string; hint: string; color: readonly [number, number, number]; flash: number }[] = [
  { id: 'cuivre', label: 'Cuivre', hint: 'Flamme vert émeraude.', color: [0.15, 1, 0.45], flash: 0.2 },
  { id: 'strontium', label: 'Strontium', hint: 'Rouge carmin profond.', color: [1, 0.08, 0.12], flash: 0.2 },
  { id: 'potassium', label: 'Potassium', hint: 'Violet lilas.', color: [0.7, 0.3, 1], flash: 0.15 },
  { id: 'magnesium', label: 'Magnésium', hint: 'Blanc aveuglant.', color: [1, 1, 1], flash: 1.4 },
  { id: 'lycopode', label: 'Lycopode', hint: 'Flash doré, poudre qui s’embrase d’un coup.', color: [1, 0.72, 0.2], flash: 0.9 },
];

const DIRECTIONS: readonly Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -0.4, 0], [0, 0, 1], [0, 0, -1]];

interface Burst { readonly kind: 'detonate' | 'powder'; readonly point: Vec3; readonly h: number; time: number; readonly duration: number }

export const DETONATION_SECONDS = 0.5;
export const POWDER_SECONDS = 0.7;

export class PyroSession {
  private bursts: Burst[] = [];

  detonate(point: Vec3, h: number): void {
    this.bursts = this.bursts.filter(b => b.kind !== 'detonate');
    this.bursts.push({ kind: 'detonate', point: [...point], h, time: 0, duration: DETONATION_SECONDS });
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
      if (burst.kind === 'detonate') {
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
