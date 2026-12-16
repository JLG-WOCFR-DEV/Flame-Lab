import type { Vec3 } from '../sim/emitters.ts';
import type { SurfacePick } from './surfacePick.ts';

/**
 * C170.3: the path of the water, CPU only. A spout placed beside and above the
 * aimed point throws a short ballistic arc onto it; the arc is sampled and cut
 * at its first contact, so the preview, the dose and the drawn drops all end
 * where the water really lands. Sizes are in metres, independent of the
 * height of the simulation domain. No GPU access, no readback.
 */
export const POUR = {
  /** Spout above the aimed point (m). */
  rise: 0.3,
  /** Spout beside it, along the horizontal right of the camera (m). */
  lateral: 0.26,
  /** The water leaves the spout this much below the horizontal (tan of 20°). */
  slope: 0.364,
  gravity: 9.81,
  /** Segments of the main arc. */
  samples: 16,
  /** The spout must project inside this NDC square, and this far from the aim. */
  margin: 0.88,
  minScreenGap: 0.08,
  /** Same surface within this distance of the aim: the arc lands on it (m). */
  tolerance: 0.01,
  /** Drop lanes of the drawn spray, their segments, and how far past the aim they may fall. */
  lanes: 40,
  laneSamples: 8,
  overshoot: 1.8,
} as const;

/** Only the ray query of SurfacePicker is needed (tests may pass a stub). */
export interface PourSurfaces {
  pick(origin: Vec3, direction: Vec3, far?: number): SurfacePick | null;
}

export interface PourView {
  /** Camera right, any length; its horizontal part orients the spout. */
  readonly right: Vec3;
  /** World point → NDC (z in [-1, 1] when in front of the camera). */
  project(point: Vec3): Vec3;
}

export interface PourPlan {
  readonly spout: Vec3;
  /** Initial velocity of the arc (m/s); position(t) = spout + velocity t + ½ g t². */
  readonly velocity: Vec3;
  /** Flight time to the aimed point, and to the first contact. */
  readonly flight: number;
  readonly flightToImpact: number;
  /** Samples from the spout to the impact, both included. */
  readonly path: readonly Vec3[];
  readonly aim: SurfacePick;
  readonly impact: SurfacePick;
  readonly blocked: boolean;
  /** Where the spout stands from the aim, seen from the camera. */
  readonly side: PourSide;
  /** Unit direction from the spout towards the nearer side edge of the frame, rising (the drawn spout runs along it). */
  readonly edge: Vec3;
  readonly visible: boolean;
}

export type PourSide = 'droite' | 'gauche' | 'avant' | 'dessus';

/** Drop lanes of the drawn spray: per lane, its initial velocity and the time it lands. */
export interface PourLanes {
  readonly velocities: Float32Array;
  readonly ends: Float32Array;
}

const G: Vec3 = [0, -POUR.gravity, 0];
const at = (spout: Vec3, v: Vec3, t: number): Vec3 =>
  [spout[0] + v[0] * t, spout[1] + v[1] * t - 0.5 * POUR.gravity * t * t, spout[2] + v[2] * t];
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Velocity and flight time of an arc from `spout` that leaves `slope` below horizontal and reaches `target`. */
export function arcTo(spout: Vec3, target: Vec3): { velocity: Vec3; flight: number } {
  const dx = target[0] - spout[0], dz = target[2] - spout[2], drop = spout[1] - target[1];
  const horizontal = Math.hypot(dx, dz);
  // ½ g τ² = drop − slope · horizontal, kept positive so a low spout still throws downwards.
  const fall = Math.max(drop - POUR.slope * horizontal, 0.25 * Math.max(drop, 0.05));
  const flight = Math.sqrt(2 * fall / POUR.gravity);
  const velocity: Vec3 = [dx / flight, (target[1] - spout[1]) / flight - 0.5 * G[1] * flight, dz / flight];
  return { velocity, flight };
}

/** First contact of an arc between two times, by segments. */
function follow(surfaces: PourSurfaces, spout: Vec3, velocity: Vec3, end: number, segments: number) {
  const points: Vec3[] = [spout];
  let previous = spout;
  for (let i = 1; i <= segments; i += 1) {
    const t = end * i / segments, next = at(spout, velocity, t);
    const step: Vec3 = [next[0] - previous[0], next[1] - previous[1], next[2] - previous[2]];
    const length = Math.hypot(...step);
    const hit = length > 1e-9 ? surfaces.pick(previous, step, length) : null;
    if (hit) {
      points.push(hit.point);
      return { points, hit, time: end * (i - 1 + hit.distance / length) / segments };
    }
    points.push(next);
    previous = next;
  }
  return { points, hit: null, time: end };
}

function horizontalRight(view: PourView | null): Vec3 {
  const r = view?.right ?? [1, 0, 0];
  const n = Math.hypot(r[0], r[2]);
  return n > 1e-6 ? [r[0] / n, 0, r[2] / n] : [1, 0, 0];
}

/** Horizontal offset of each side: camera right, its opposite, towards the camera (right × up), none. */
function offset(side: PourSide, right: Vec3): Vec3 {
  switch (side) {
    case 'droite': return right;
    case 'gauche': return [-right[0], 0, -right[2]];
    case 'avant': return [-right[2], 0, right[0]];
    default: return [0, 0, 0];
  }
}

/**
 * Choose the spout and the arc for an aimed surface point. Candidates: right,
 * left, towards the camera, straight above, then the same higher up. The first arc that lands
 * on the aim with a visible spout wins; then any arc that lands on the aim;
 * otherwise the water stops on what blocks it (`blocked`), and that contact is
 * the impact.
 */
export function planPour(surfaces: PourSurfaces, aim: SurfacePick, view: PourView | null): PourPlan {
  const right = horizontalRight(view);
  const target = aim.point;
  const ndcTarget = view?.project(target);
  const candidates: PourPlan[] = [];
  for (const rise of [POUR.rise, POUR.rise * 1.6]) {
    for (const side of ['droite', 'gauche', 'avant', 'dessus'] as const) {
      const away = offset(side, right);
      const spout: Vec3 = [target[0] + away[0] * POUR.lateral, target[1] + rise, target[2] + away[2] * POUR.lateral];
      const { velocity, flight } = arcTo(spout, target);
      const run = follow(surfaces, spout, velocity, flight, POUR.samples);
      const lands = !run.hit || (run.hit.id === aim.id && distance(run.hit.point, target) <= POUR.tolerance);
      const path = lands ? [...run.points.slice(0, -1), target] : run.points;
      let visible = true;
      if (view && ndcTarget) {
        const ndc = view.project(spout);
        visible = Math.abs(ndc[0]) <= POUR.margin && Math.abs(ndc[1]) <= POUR.margin && ndc[2] > -1 && ndc[2] < 1
          && Math.hypot(ndc[0] - ndcTarget[0], ndc[1] - ndcTarget[1]) >= POUR.minScreenGap;
      }
      // The spout leaves the frame sideways, never towards the camera.
      const sign = side === 'gauche' ? -1 : 1, up = POUR.slope, norm = Math.hypot(1, up);
      const edge: Vec3 = [right[0] * sign / norm, up / norm, right[2] * sign / norm];
      const plan: PourPlan = { spout, velocity, flight, flightToImpact: lands ? flight : run.time, path, aim,
        impact: lands ? aim : run.hit!, blocked: !lands, side, edge, visible };
      if (lands && visible) return plan;
      candidates.push(plan);
    }
  }
  return candidates.find((p) => !p.blocked) ?? candidates.find((p) => p.visible) ?? candidates[0];
}

/**
 * Lanes of the drawn spray, a cone from the spout that opens to the dose radius
 * at the aimed point. Each lane falls until its own first contact; drops are
 * drawn only before it (none after a collision). Computed once per plan.
 */
export function pourLanes(surfaces: PourSurfaces, plan: PourPlan, radius: number, count: number = POUR.lanes): PourLanes {
  const velocities = new Float32Array(count * 3), ends = new Float32Array(count);
  for (let j = 0; j < count; j += 1) {
    const r = radius * Math.sqrt((j + 0.5) / count), angle = j * 2.39996;
    const velocity: Vec3 = [plan.velocity[0] + r * Math.cos(angle) / plan.flight, plan.velocity[1], plan.velocity[2] + r * Math.sin(angle) / plan.flight];
    const run = follow(surfaces, plan.spout, velocity, plan.flight * POUR.overshoot, POUR.laneSamples);
    velocities.set(velocity, j * 3);
    ends[j] = run.time;
  }
  return { velocities, ends };
}

/** Position of a lane's drop at time t (shared by the renderer and the tests). */
export function laneAt(plan: PourPlan, lanes: PourLanes, lane: number, t: number): Vec3 {
  const v = lanes.velocities;
  return at(plan.spout, [v[lane * 3], v[lane * 3 + 1], v[lane * 3 + 2]], t);
}
