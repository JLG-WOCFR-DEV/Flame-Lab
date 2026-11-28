import { PADDLE_MAX_SPEED, PADDLE_MAX_SPIN, type MovingObstacle } from './sim/movingObstacle.ts';

export type MutableVec3 = [number, number, number];
export const PADDLE_HALF_SIZE: MutableVec3 = [0.32, 0.045, 0.22];
export const PADDLE_ANGLE_LIMIT = Math.PI / 3;
const PROTOTYPE_LIMITS = { min: [-0.57, 0.7, -0.55], max: [0.57, 1.7, 0.55] };
export interface PaddleMotion {
  center: MutableVec3;
  target: MutableVec3;
  velocity: MutableVec3;
  angle: number;
  targetAngle: number;
  angularVelocity: number;
  halfSize: MutableVec3;
  limits?: { min: MutableVec3; max: MutableVec3 };
}
export function createPaddleMotion(): PaddleMotion {
  return { center: [0.45, 0.9, 0], target: [0.45, 0.9, 0], velocity: [0, 0, 0],
    angle: 0, targetAngle: 0, angularVelocity: 0, halfSize: [...PADDLE_HALF_SIZE] };
}
export function clampPaddleTarget(state: PaddleMotion): void {
  const { min, max } = state.limits ?? PROTOTYPE_LIMITS;
  for (let axis = 0; axis < 3; axis++) state.target[axis] = Math.max(min[axis], Math.min(max[axis], state.target[axis]));
  state.targetAngle = Math.max(-PADDLE_ANGLE_LIMIT, Math.min(PADDLE_ANGLE_LIMIT, state.targetAngle));
}
/** Limit surface travel to < 0.8 cell/step (translation + rotation), even on coarse grids.
 * Pointer events set targets only; actual mesh and obstacle share this fixed-step pose. */
export function stepPaddle(state: PaddleMotion, dt: number, h: number): MovingObstacle {
  if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(h) || h <= 0
    || !state.target.every(Number.isFinite) || !Number.isFinite(state.targetAngle)) throw new RangeError('Mouvement de palette non fini ou pas invalide.');
  clampPaddleTarget(state);
  const radius = Math.hypot(...state.halfSize);
  const maxSpeed = Math.min(PADDLE_MAX_SPEED, 0.4 * h / dt);
  const maxSpin = Math.min(PADDLE_MAX_SPIN, 0.4 * h / (dt * radius));
  const distance = Math.hypot(...state.center.map((v, i) => state.target[i] - v));
  const scale = distance > 0 ? Math.min(1, maxSpeed * dt / distance) : 0;
  for (let axis = 0; axis < 3; axis++) {
    const delta = (state.target[axis] - state.center[axis]) * scale;
    state.velocity[axis] = delta / dt;
    state.center[axis] += delta;
  }
  const angleDelta = Math.max(-maxSpin * dt, Math.min(maxSpin * dt, state.targetAngle - state.angle));
  state.angle += angleDelta;
  state.angularVelocity = angleDelta / dt;
  return state;
}
