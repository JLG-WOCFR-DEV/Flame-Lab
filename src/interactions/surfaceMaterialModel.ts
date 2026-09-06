import {
  sanitizeSurfaceMaterialCoefficients,
  type SurfaceMaterialCoefficients,
} from './materialPresets.ts';

export const SURFACE_MATERIAL_MODEL_VERSION = 'reduced-surface-material-oracle-v1' as const;
export const MAX_SURFACE_MATERIAL_TIME_STEP = 1 / 15;

export interface SurfaceMaterialState {
  solidTemperature: number;
  moisture: number;
  solidFuel: number;
  liquidFuel: number;
  pyrolysisRate: number;
  heatRelease: number;
  char: number;
}

export interface SurfaceMaterialForcing {
  ambientTemperature: number;
  appliedHeatPerSecond: number;
  waterDepositPerSecond: number;
  liquidFuelDepositPerSecond: number;
}

export interface SurfaceMaterialStepReport {
  state: SurfaceMaterialState;
  consumedSolidFuel: number;
  consumedLiquidFuel: number;
  evaporatedWater: number;
  depositedWater: number;
  depositedLiquidFuel: number;
}

const ZERO_FORCING: SurfaceMaterialForcing = {
  ambientTemperature: 0,
  appliedHeatPerSecond: 0,
  waterDepositPerSecond: 0,
  liquidFuelDepositPerSecond: 0,
};

function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function sanitizeSurfaceMaterialState(
  value: Partial<SurfaceMaterialState> | null | undefined,
): SurfaceMaterialState {
  return {
    solidTemperature: clamp(finiteOr(value?.solidTemperature, 0)),
    moisture: clamp(finiteOr(value?.moisture, 0)),
    solidFuel: clamp(finiteOr(value?.solidFuel, 0)),
    liquidFuel: clamp(finiteOr(value?.liquidFuel, 0)),
    pyrolysisRate: clamp(finiteOr(value?.pyrolysisRate, 0), 0, 4),
    heatRelease: clamp(finiteOr(value?.heatRelease, 0), 0, 4),
    char: clamp(finiteOr(value?.char, 0)),
  };
}

export function sanitizeSurfaceMaterialForcing(
  value: Partial<SurfaceMaterialForcing> | null | undefined,
): SurfaceMaterialForcing {
  return {
    ambientTemperature: clamp(finiteOr(value?.ambientTemperature, ZERO_FORCING.ambientTemperature)),
    appliedHeatPerSecond: clamp(finiteOr(value?.appliedHeatPerSecond, 0), 0, 8),
    waterDepositPerSecond: clamp(finiteOr(value?.waterDepositPerSecond, 0), 0, 8),
    liquidFuelDepositPerSecond: clamp(finiteOr(value?.liquidFuelDepositPerSecond, 0), 0, 8),
  };
}

export function createSurfaceMaterialState(
  coefficientsInput: SurfaceMaterialCoefficients,
): SurfaceMaterialState {
  const coefficients = sanitizeSurfaceMaterialCoefficients(coefficientsInput);
  return {
    solidTemperature: 0,
    moisture: coefficients.initialMoisture,
    solidFuel: coefficients.initialSolidFuel,
    liquidFuel: 0,
    pyrolysisRate: 0,
    heatRelease: 0,
    char: 0,
  };
}

function activationAbove(value: number, threshold: number): number {
  if (value <= threshold || threshold >= 1) return 0;
  const normalized = clamp((value - threshold) / Math.max(1e-6, 1 - threshold));
  return normalized * normalized * (3 - 2 * normalized);
}

/**
 * Bounded CPU reference for the future surface GPU update. Quantities are
 * reduced, not calibrated physical units. The step is deterministic and uses
 * only local state; propagation is intentionally outside this oracle.
 */
export function stepSurfaceMaterial(
  stateInput: SurfaceMaterialState,
  coefficientsInput: SurfaceMaterialCoefficients,
  forcingInput: Partial<SurfaceMaterialForcing> | null | undefined,
  deltaSecondsInput: number,
): SurfaceMaterialStepReport {
  const previous = sanitizeSurfaceMaterialState(stateInput);
  const coefficients = sanitizeSurfaceMaterialCoefficients(coefficientsInput);
  const forcing = sanitizeSurfaceMaterialForcing(forcingInput);
  const deltaSeconds = clamp(finiteOr(deltaSecondsInput, 0), 0, MAX_SURFACE_MATERIAL_TIME_STEP);
  if (deltaSeconds === 0) {
    return {
      state: previous,
      consumedSolidFuel: 0,
      consumedLiquidFuel: 0,
      evaporatedWater: 0,
      depositedWater: 0,
      depositedLiquidFuel: 0,
    };
  }

  const depositedWater = Math.min(1 - previous.moisture, forcing.waterDepositPerSecond * deltaSeconds);
  const depositedLiquidFuel = Math.min(1 - previous.liquidFuel, forcing.liquidFuelDepositPerSecond * deltaSeconds);
  let moisture = previous.moisture + depositedWater;
  let liquidFuel = previous.liquidFuel + depositedLiquidFuel;

  const ambient = forcing.ambientTemperature;
  const heated = previous.solidTemperature
    + forcing.appliedHeatPerSecond * deltaSeconds / coefficients.heatCapacity;
  let solidTemperature = clamp(heated - depositedWater * coefficients.waterCooling);

  const evaporationActivation = activationAbove(solidTemperature, coefficients.evaporationThreshold);
  const evaporatedWater = Math.min(
    moisture,
    coefficients.evaporationRatePerSecond * evaporationActivation * deltaSeconds,
  );
  moisture -= evaporatedWater;
  solidTemperature = clamp(solidTemperature - evaporatedWater * coefficients.waterCooling);

  const wetBarrier = clamp(1 - moisture * coefficients.moistureBarrier);
  const solidActivation = activationAbove(solidTemperature, coefficients.ignitionThreshold);
  const requestedPyrolysisRate = coefficients.pyrolysisRatePerSecond
    * solidActivation
    * wetBarrier
    * previous.solidFuel;
  const consumedSolidFuel = Math.min(previous.solidFuel, requestedPyrolysisRate * deltaSeconds);
  const solidFuel = clamp(previous.solidFuel - consumedSolidFuel);
  const pyrolysisRate = consumedSolidFuel / deltaSeconds;

  const liquidActivation = activationAbove(solidTemperature, coefficients.liquidFuelIgnitionThreshold);
  const requestedLiquidRate = coefficients.liquidFuelBurnRatePerSecond * liquidActivation * liquidFuel;
  const consumedLiquidFuel = Math.min(liquidFuel, requestedLiquidRate * deltaSeconds);
  liquidFuel = clamp(liquidFuel - consumedLiquidFuel);

  const heatRelease = clamp(
    pyrolysisRate * coefficients.solidHeatRelease
      + (consumedLiquidFuel / deltaSeconds) * coefficients.liquidHeatRelease,
    0,
    4,
  );
  solidTemperature = clamp(
    solidTemperature + heatRelease * deltaSeconds / coefficients.heatCapacity,
  );

  const relaxation = 1 - Math.exp(-coefficients.thermalLossPerSecond * deltaSeconds);
  solidTemperature = clamp(solidTemperature + (ambient - solidTemperature) * relaxation);
  const char = clamp(previous.char + consumedSolidFuel * coefficients.charYield);

  return {
    state: sanitizeSurfaceMaterialState({
      solidTemperature,
      moisture,
      solidFuel,
      liquidFuel,
      pyrolysisRate,
      heatRelease,
      char,
    }),
    consumedSolidFuel,
    consumedLiquidFuel,
    evaporatedWater,
    depositedWater,
    depositedLiquidFuel,
  };
}
