/**
 * Reduced visual fuel reaction for Volume3D.
 *
 * This is not C1 chemistry: there is no oxygen, stoichiometry or pyrolysis.
 * Unburnt fuel is a persistent scalar. Heat from the flame field ignites it
 * locally and through first-ring neighbours, so a trail can carry a fire
 * front. The GPU pass in VolumeFireEngine must stay numerically aligned with
 * this oracle.
 */
export const FUEL_REACTION_METHOD = 'visual-fuel-reaction-v1' as const;

export const FUEL_IGNITION_TEMPERATURE = 0.85;
export const FUEL_SPREAD_TEMPERATURE = 0.48;
export const FUEL_REACTION_MINIMUM = 0.001;
export const FUEL_SPREAD_MINIMUM = 0.02;
export const FUEL_BURN_RATE = 2.6;
export const FUEL_HEAT_RELEASE = 7.2;
export const FUEL_SOOT_YIELD = 1.35;
export const FUEL_MAX = 8;
export const FUEL_DISSIPATION_PER_SECOND = 0.035;

export interface FuelReactionSample {
  density: number;
  temperature: number;
  age: number;
  fuel: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function sanitizeFuelReactionSample(
  sample: Partial<FuelReactionSample> | null | undefined,
): FuelReactionSample {
  return {
    density: Math.max(0, finiteOr(sample?.density, 0)),
    temperature: clamp(finiteOr(sample?.temperature, 0), 0, 12),
    age: Math.max(0, finiteOr(sample?.age, 0)),
    fuel: clamp(finiteOr(sample?.fuel, 0), 0, FUEL_MAX),
  };
}

export function fuelReactionExtent(
  sample: FuelReactionSample,
  neighborTemperature: number,
  deltaSeconds: number,
): number {
  const dt = clamp(finiteOr(deltaSeconds, 0), 0, 1 / 30);
  const { fuel, temperature } = sanitizeFuelReactionSample(sample);
  if (fuel < FUEL_REACTION_MINIMUM || dt <= 0) return 0;
  const localHot = temperature > FUEL_IGNITION_TEMPERATURE;
  const neighborHot = finiteOr(neighborTemperature, 0) > FUEL_SPREAD_TEMPERATURE
    && fuel > FUEL_SPREAD_MINIMUM;
  if (!localHot && !neighborHot) return 0;
  const heatScale = 0.28 + 0.72 * clamp(temperature / 6, 0, 1);
  return Math.min(fuel, FUEL_BURN_RATE * dt * heatScale);
}

/**
 * Consume unburnt fuel where the flame field is already hot, or where a
 * neighbour is hot enough to light the trail. Fuel is never created here.
 */
export function applyFuelReaction(
  sample: Partial<FuelReactionSample>,
  neighborTemperature: number,
  deltaSeconds: number,
): FuelReactionSample {
  const current = sanitizeFuelReactionSample(sample);
  const reacted = fuelReactionExtent(current, neighborTemperature, deltaSeconds);
  if (reacted <= 0) {
    return current;
  }
  const density = current.density + reacted * FUEL_SOOT_YIELD;
  const temperature = clamp(current.temperature + reacted * FUEL_HEAT_RELEASE, 0, 12);
  const fuel = Math.max(0, current.fuel - reacted);
  const age = density <= 0.01
    ? 0
    : current.age * (1 - Math.min(1, reacted / Math.max(density, 0.001)));
  return { density, temperature, age, fuel };
}
