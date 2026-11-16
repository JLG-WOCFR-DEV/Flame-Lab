/** C74: one analytic moving paddle, opt-in TSL experiment. Visual effects only.
 * Rotation is around world Z. No mesh voxelisation, mask upload or readback.
 * CPU mirrors of movingObstacleNodes.ts and the moving-wall projection.
 */
import type { Vec3 } from './emitters.ts';

export const PADDLE_MAX_SPEED = 0.9;
export const PADDLE_MAX_SPIN = 1.2;
export const PADDLE_RESPONSE = 35;
export interface MovingObstacle {
  readonly center: Vec3;
  readonly halfSize: Vec3;
  readonly angle: number;
  readonly velocity: Vec3;
  readonly angularVelocity: number;
}

export function validateMovingObstacle(body: MovingObstacle, h: number): void {
  for (const v of [body.center, body.halfSize, body.velocity]) {
    if (v.length !== 3 || !v.every(Number.isFinite)) throw new RangeError('Palette : vecteurs finis requis.');
  }
  if (!Number.isFinite(body.angle) || !Number.isFinite(body.angularVelocity)
    || body.center.some(v => Math.abs(v) > 100)
    || body.halfSize.some(v => v < h || v > 2)
    || Math.hypot(...body.velocity) > PADDLE_MAX_SPEED + 1e-6
    || Math.abs(body.angularVelocity) > PADDLE_MAX_SPIN + 1e-6) {
    throw new RangeError('Palette : dimensions ou mouvement hors bornes.');
  }
}

export function movingDistance(body: MovingObstacle, point: Vec3): number {
  const c = Math.cos(body.angle), s = Math.sin(body.angle);
  const x = point[0] - body.center[0], y = point[1] - body.center[1];
  const q = [Math.abs(c * x + s * y) - body.halfSize[0],
    Math.abs(-s * x + c * y) - body.halfSize[1], Math.abs(point[2] - body.center[2]) - body.halfSize[2]];
  return Math.hypot(...q.map(v => Math.max(0, v))) + Math.min(Math.max(...q), 0);
}

/** Fine cells use centre occupancy, coarse levels a linear coverage approximation.
 * Coarse coverage is a preconditioner, not a volume-conservation claim. */
export function movingCoverage(body: MovingObstacle | null, point: Vec3, spacing: number, fine: boolean): number {
  if (!body) return 0;
  const d = movingDistance(body, point);
  return fine ? Number(d < 0) : Math.max(0, Math.min(1, 0.5 - d / spacing));
}

export function movingVelocity(body: MovingObstacle | null, point: Vec3): [number, number, number] {
  if (!body) return [0, 0, 0];
  return [body.velocity[0] - body.angularVelocity * (point[1] - body.center[1]),
    body.velocity[1] + body.angularVelocity * (point[0] - body.center[0]), body.velocity[2]];
}

export function movingDragWeight(body: MovingObstacle | null, point: Vec3, h: number, dt: number): number {
  if (!body) return 0;
  const t = Math.max(0, Math.min(1, movingDistance(body, point) / (2 * h)));
  return (1 - t * t * (3 - 2 * t)) * (1 - Math.exp(-PADDLE_RESPONSE * dt));
}

/** Clamp only the component entering the adjacent wall; tangential flow survives. */
export function movingWallComponent(fluid: number, wall: number, direction: -1 | 1): number {
  return direction === 1 ? Math.min(fluid, wall) : Math.max(fluid, wall);
}
