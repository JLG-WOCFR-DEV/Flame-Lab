import type { VolumeInteractionKind } from './interactionStroke.ts';
import { FUEL_MAX } from './fuelReactionModel.ts';

export const VISUAL_INTERACTION_RESOLVE_METHOD = 'local-visual-interaction-resolve-v2' as const;

export interface VisualInteractionSample {
  density: number;
  temperature: number;
  age: number;
  fuel: number;
}

export interface VisualInteractionCapsuleSample {
  kind: VolumeInteractionKind;
  distance: number;
  radius: number;
  amountPerSecond: number;
}

export interface VisualInteractionContribution {
  densityAdded: number;
  densityRemoved: number;
  temperatureAdded: number;
  temperatureRemoved: number;
  fuelAdded: number;
  fuelRemoved: number;
  influence: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge1 <= edge0) return value < edge0 ? 0 : 1;
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function visualInteractionContribution(
  capsule: VisualInteractionCapsuleSample,
  deltaSeconds: number,
): VisualInteractionContribution {
  const radius = clamp(finiteOr(capsule.radius, 0), 0.001, 3);
  const distance = Math.max(0, finiteOr(capsule.distance, radius));
  const amountPerSecond = clamp(finiteOr(capsule.amountPerSecond, 0), 0, 4);
  const dt = clamp(finiteOr(deltaSeconds, 0), 0, 1 / 30);
  const influence = 1 - smoothstep(radius * 0.15, radius, distance);
  const dose = amountPerSecond * dt * influence;
  if (capsule.kind === 'ignition') {
    return {
      densityAdded: dose * 0.45,
      densityRemoved: 0,
      temperatureAdded: dose * 16,
      temperatureRemoved: 0,
      fuelAdded: 0,
      fuelRemoved: 0,
      influence,
    };
  }
  if (capsule.kind === 'water') {
    return {
      densityAdded: 0,
      densityRemoved: dose * 4,
      temperatureAdded: 0,
      temperatureRemoved: dose * 18,
      fuelAdded: 0,
      fuelRemoved: dose * 2.8,
      influence,
    };
  }
  if (capsule.kind === 'flamethrower') {
    return {
      densityAdded: dose * 0.55,
      densityRemoved: 0,
      temperatureAdded: dose * 7.5,
      temperatureRemoved: 0,
      fuelAdded: dose * 2.2,
      fuelRemoved: 0,
      influence,
    };
  }
  return {
    densityAdded: dose * 0.12,
    densityRemoved: 0,
    temperatureAdded: 0,
    temperatureRemoved: 0,
    fuelAdded: dose * 3.2,
    fuelRemoved: 0,
    influence,
  };
}

/** CPU oracle for the reduced VFX-only resolve. It is not a combustion model. */
export function applyVisualInteractionContributions(
  sample: VisualInteractionSample,
  contributions: readonly VisualInteractionContribution[],
): VisualInteractionSample {
  const sourceDensity = Math.max(0, finiteOr(sample.density, 0));
  const sourceTemperature = clamp(finiteOr(sample.temperature, 0), 0, 12);
  const sourceAge = Math.max(0, finiteOr(sample.age, 0));
  const sourceFuel = clamp(finiteOr(sample.fuel, 0), 0, FUEL_MAX);
  let densityAdded = 0;
  let densityRemoved = 0;
  let temperatureAdded = 0;
  let temperatureRemoved = 0;
  let fuelAdded = 0;
  let fuelRemoved = 0;
  for (const contribution of contributions) {
    densityAdded += Math.max(0, finiteOr(contribution.densityAdded, 0));
    densityRemoved += Math.max(0, finiteOr(contribution.densityRemoved, 0));
    temperatureAdded += Math.max(0, finiteOr(contribution.temperatureAdded, 0));
    temperatureRemoved += Math.max(0, finiteOr(contribution.temperatureRemoved, 0));
    fuelAdded += Math.max(0, finiteOr(contribution.fuelAdded, 0));
    fuelRemoved += Math.max(0, finiteOr(contribution.fuelRemoved, 0));
  }
  const density = Math.max(0, sourceDensity + densityAdded - densityRemoved);
  const temperature = clamp(
    sourceTemperature + temperatureAdded - temperatureRemoved,
    0,
    12,
  );
  const fuel = clamp(sourceFuel + fuelAdded - fuelRemoved, 0, FUEL_MAX);
  const age = density <= 0.01
    ? 0
    : densityAdded > 0
      ? sourceAge * (1 - Math.min(1, densityAdded / Math.max(density, 0.001)))
      : sourceAge;
  return { density, temperature, age, fuel };
}
