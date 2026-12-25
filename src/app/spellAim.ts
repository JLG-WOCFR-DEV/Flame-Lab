/**
 * C73 aim of the grimoire's buttons: pure functions, no DOM, no GPU.
 * (C68 recognised drawn gestures here; the user asked for plain buttons.)
 */
import type { SpellId } from '../core/spells/grimoire.ts';

/** Keys 1 to 6 in the grimoire's order, while the spells are the current tool. */
export const SPELL_KEYS: Readonly<Record<string, SpellId>> = {
  1: 'boule', 2: 'mur', 3: 'cercle', 4: 'tourbillon', 5: 'souffle', 6: 'etouffement',
};

/** Normalised device coordinates of a CSS-pixel point in a viewport rectangle. */
export function toNdc(point: { x: number; y: number }, rect: { left: number; top: number; width: number; height: number }) {
  return { x: Math.max(-1, Math.min(1, (point.x - rect.left) / rect.width * 2 - 1)), y: Math.max(-1, Math.min(1, 1 - (point.y - rect.top) / rect.height * 2)) };
}

type Vec3 = readonly [number, number, number];

/** What the aim needs from the view: the caster, a point in the air, a point on the floor. */
export interface AimView {
  readonly origin: Vec3;
  /** Point under the target on the tools' vertical plane (core.pickWorld). */
  air(ndc: { x: number; y: number }): Vec3 | null;
  /** Point under the target on the floor of the domain, null when the ray misses it. */
  ground(ndc: { x: number; y: number }): Vec3 | null;
}

/** Spells placed on the floor; the others are aimed in the air like the tools. */
export const GROUND_SPELLS: ReadonlySet<SpellId> = new Set(['mur', 'cercle', 'tourbillon']);

/**
 * Aim of a spell at a viewport position: the caster is the camera; ground
 * spells aim at the floor under the target (else the air point), the others
 * at the air point. Null when nothing can be aimed.
 */
export function spellAim(id: SpellId, ndc: { x: number; y: number }, view: AimView): { origin: Vec3; point: Vec3 } | null {
  const point = (GROUND_SPELLS.has(id) ? view.ground(ndc) : null) ?? view.air(ndc);
  if (!point) return null;
  return { origin: [view.origin[0], view.origin[1], view.origin[2]], point };
}

/** C214: `cast` at the aimed point; a spell without room there slides towards `middle` until it fits, by tenths. */
export function castWhereItFits<R extends { readonly ok: boolean; readonly reason?: string }>(
  id: SpellId, aim: { origin: Vec3; point: Vec3 }, middle: Vec3, cast: (aim: { origin: Vec3; point: Vec3 }) => R,
): R {
  const first = cast(aim);
  let result = first;
  for (let tenth = 1; tenth <= 10 && GROUND_SPELLS.has(id) && !result.ok && result.reason === 'visee'; tenth += 1) {
    const [x, y, z] = aim.point, share = tenth / 10;
    result = cast({ origin: aim.origin, point: [x + (middle[0] - x) * share, y, z + (middle[2] - z) * share] });
  }
  return result.ok ? result : first;
}

/** Floor point of a ray (camera position, direction) at height `floor`, inside the box; null when it misses. */
export function floorHit(from: Vec3, direction: Vec3, floor: number, min: Vec3, max: Vec3): Vec3 | null {
  if (!(direction[1] < -1e-6)) return null;
  const s = (floor - from[1]) / direction[1];
  if (!(s > 0) || !Number.isFinite(s)) return null;
  const x = from[0] + direction[0] * s, z = from[2] + direction[2] * s;
  if (x < min[0] || x > max[0] || z < min[2] || z > max[2]) return null;
  return [x, floor, z];
}
