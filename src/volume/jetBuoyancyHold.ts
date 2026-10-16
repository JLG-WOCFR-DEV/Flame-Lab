/**
 * Momentum-dominated buoyancy hold.
 *
 * A fast directed jet should not loft like a campfire. Hold is 1 at rest
 * (full buoyancy) and 0 when horizontal speed is high, so the stream stays
 * collimated until it stalls and mushrooms. CPU mirror of the TSL gate in
 * `advectVelocityPass`. Visual VFX, not a combustion model.
 */

export const JET_BUOYANCY_HOLD_METHOD = 'horizontal-momentum-buoyancy-hold-v1' as const;
export const JET_BUOYANCY_HOLD_START = 2;
export const JET_BUOYANCY_HOLD_END = 10;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** 1 = full buoyancy, 0 = jet holds its axis. */
export function horizontalJetBuoyancyHold(horizontalSpeed: number): number {
  if (!Number.isFinite(horizontalSpeed) || horizontalSpeed <= 0) return 1;
  return 1 - smoothstep(JET_BUOYANCY_HOLD_START, JET_BUOYANCY_HOLD_END, horizontalSpeed);
}
