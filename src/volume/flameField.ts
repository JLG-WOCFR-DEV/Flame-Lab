/**
 * Local CPU oracle for remaining flame lifetime and visual outputs.
 * Source refreshes lifetime by maximum; lifetime depletes linearly.
 * Spatial transport is separate. This is visual accounting, not combustion.
 */
export const FLAME_FIELD_METHOD = 'advected-flame-lifetime-outputs-v1' as const;
export const FLAME_MAX = 1;
export const FLAME_REFERENCE_LIFESPAN_SECONDS = 1;
export const FLAME_TEMPERATURE_MAX = 12;
export const FLAME_MAX_DELTA_SECONDS = 1 / 30;

export interface FlameCellState {
  flame: number;
  density: number;
  temperature: number;
}

export interface FlameOutputGains {
  /** Density added per second at the parabola peak, flame = 0.5. */
  smokePerSecond: number;
  /** Target temperature in model units when flame = 1. */
  heatTarget: number;
  /** Upward temperature pull rate, in 1/s. Zero disables the pull. */
  heatStrengthPerSecond: number;
  /** Target divergence at flame = 1, in 1/s; not a velocity. */
  expansionPerSecond: number;
}

export interface FlameStepResult extends FlameCellState {
  divergence: number;
}

export const FLAME_OUTPUTS_OFF: Readonly<FlameOutputGains> = Object.freeze({
  smokePerSecond: 0,
  heatTarget: 0,
  heatStrengthPerSecond: 0,
  expansionPerSecond: 0,
});

function finiteNonnegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

/** Outputs read the sourced lifetime before depletion; inputs are never mutated. */
export function stepAdvectedFlame(input: {
  state?: Partial<FlameCellState> | null;
  source?: number;
  deltaSeconds?: number;
  lifespanSeconds?: number;
  gains?: Partial<FlameOutputGains> | null;
}): FlameStepResult {
  const flame = Math.min(FLAME_MAX, finiteNonnegative(input.state?.flame));
  const source = Math.min(FLAME_MAX, finiteNonnegative(input.source));
  const present = Math.max(flame, source);
  const dt = Math.min(FLAME_MAX_DELTA_SECONDS, finiteNonnegative(input.deltaSeconds));
  const lifespan = finiteNonnegative(input.lifespanSeconds);
  const smokePerSecond = finiteNonnegative(input.gains?.smokePerSecond);
  const heatTarget = finiteNonnegative(input.gains?.heatTarget);
  const heatStrengthPerSecond = finiteNonnegative(input.gains?.heatStrengthPerSecond);
  const expansionPerSecond = finiteNonnegative(input.gains?.expansionPerSecond);

  let density = finiteNonnegative(input.state?.density);
  let temperature = Math.min(FLAME_TEMPERATURE_MAX, finiteNonnegative(input.state?.temperature));

  if (smokePerSecond > 0 && dt > 0) {
    const sootShape = present * (1 - present) * 4;
    // Saturate numeric overflow without imposing an artistic density ceiling.
    density = Math.min(Number.MAX_VALUE, density + smokePerSecond * sootShape * dt);
  }

  const target = Math.min(FLAME_TEMPERATURE_MAX, heatTarget * present);
  if (target > temperature && heatStrengthPerSecond > 0 && dt > 0) {
    const alpha = 1 - Math.exp(-heatStrengthPerSecond * dt);
    temperature += (target - temperature) * alpha;
  }

  return {
    flame: lifespan > 0 && dt > 0 ? Math.max(0, present - dt / lifespan) : present,
    density,
    temperature: Math.min(FLAME_TEMPERATURE_MAX, Math.max(0, temperature)),
    divergence: expansionPerSecond * present,
  };
}
