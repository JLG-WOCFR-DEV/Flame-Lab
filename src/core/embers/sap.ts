/**
 * C177: the sparks of a pocket of sap. Pure CPU formulas, mirrored by FlameEmbers.ts; keep both in lockstep.
 *
 * One row of slots after the ring of the ordinary embers. All of them leave on the step of the crack, in a
 * cone around the bark, then fly, fall and bounce like the embers of a fall (burst.ts `stepThrown`). They
 * live less than the shortest time between two cracks: a new one never cuts the sparks of the last short.
 */
import type { Vec3 } from '../sim/emitters.ts';
import { EMBER_ROW, createEmberRandom, deadEmber, emberDirection, emberSeed, pcg, type Ember, type EmberTraits } from './emberModel.ts';

export const SAP_SPARKS = {
  count: EMBER_ROW,
  /** Slowest and fastest launch (m/s), width of the cone (0: straight out), how much they go up. */
  slow: 0.5, fast: 3.2, cone: 0.75, lift: 0.35,
  lifeMin: 0.35, lifeMax: 2.4, heatMin: 1500, heatMax: 1900,
  /** Clear of the bark (m), and size against the ordinary embers. */
  clear: 0.012, size: 1,
} as const;

/** Constant per slot, counted from the first of the row; `light`: carried by the gas rather than thrown. */
export function sapTraits(slot: number, radius: number): EmberTraits & { readonly light: number } {
  const random = createEmberRandom(pcg((slot + 0x3c6ef3) >>> 0)), a = random(), c = random(), d = random(), e = random();
  return { life: SAP_SPARKS.lifeMin + (SAP_SPARKS.lifeMax - SAP_SPARKS.lifeMin) * a * a, fall: 0, size: radius * SAP_SPARKS.size * (0.5 + 1.1 * c * c), phase: d, light: e * 0.8 };
}

/** The spark of `slot` as the pocket at `point` bursts on `step`; a weak crack throws fewer of them, less far. */
export function birthSap(slot: number, step: number, point: Vec3, normal: Vec3, power: number): Ember {
  const random = createEmberRandom(emberSeed(slot, step)), chance = random(), r0 = random(), r1 = random(), force = random(), warm = random();
  if (chance >= power) return deadEmber();
  const wide = emberDirection(r0, r1, 0), s = SAP_SPARKS, speed = (s.slow + (s.fast - s.slow) * force * force) * (0.5 + 0.5 * power);
  return {
    position: [0, 1, 2].map((k) => point[k] + normal[k] * s.clear) as [number, number, number], age: 0,
    velocity: [0, 1, 2].map((k) => (normal[k] + wide[k] * s.cone + (k === 1 ? s.lift : 0)) * speed) as [number, number, number],
    temperature: s.heatMin + (s.heatMax - s.heatMin) * warm,
  };
}
