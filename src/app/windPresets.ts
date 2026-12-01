import type { SceneDocument, WindOrientation } from '../core/persistence/index.ts';
import type { FlamePreset } from '../core/presets.ts';
import { DEFAULT_FLOW } from '../core/sim/FlameSolver.ts';
import type { WindGust } from '../core/sim/windGust.ts';
import { sceneWithSimplePatch } from './simpleControls.ts';

export type WindPresetValues = Required<Omit<WindGust, 'peak'>> & { strength: number; intensity: number };
type WindVector = WindGust['peak'];
export type WindPresetState = WindPresetValues & { wind: WindVector; peak?: WindVector };

export const WIND_IDLE_FREQUENCY = 12;
const steady = { frequency: WIND_IDLE_FREQUENCY, intensity: 0, spread: 0, variation: 0, durationVariation: 0, gapVariation: 0 };
const profiles = [
  { label: 'Calme', strength: 0, ...steady },
  { label: 'Brise', strength: 0.15, ...steady },
  { label: 'Rafales', strength: 0.25, intensity: 0.75, frequency: 18, spread: 20, variation: 35, durationVariation: 25, gapVariation: 35 },
  { label: 'Tempête', strength: 1, intensity: 1.5, frequency: 38, spread: 40, variation: 45, durationVariation: 55, gapVariation: 60 },
] as const satisfies readonly (WindPresetValues & { label: string })[];

export function windPresetsFor(recipe: FlamePreset) {
  // Use the recipe's initial updraft, independent of user overrides and quality.
  const scale = Math.min(4, (recipe.flow.buoyancy ?? DEFAULT_FLOW.buoyancy) / 2);
  return profiles.map(({ strength, intensity, ...profile }) => ({
    ...profile,
    strength: Math.round(strength * scale * 20) / 20,
    intensity: Math.round(intensity * scale * 10) / 10,
  }));
}

export function windPresetPatch(values: WindPresetValues, direction: WindVector, supportsGust: boolean) {
  const { strength, intensity, frequency, spread, variation, durationVariation, gapVariation } = values;
  const magnitude = Math.hypot(...direction);
  const scaled = (force: number): WindVector => magnitude && force
    ? [direction[0] / magnitude * force, direction[1] / magnitude * force, direction[2] / magnitude * force]
    : [force, 0, 0];
  const gust = supportsGust && intensity > 0
    ? { frequency, peak: scaled(intensity), spread, variation, durationVariation, gapVariation }
    : undefined;
  return { wind: scaled(strength), gust };
}

export function matchesWindPreset(preset: WindPresetValues, current: WindPresetState, supportsGust: boolean): boolean {
  // The stored vectors may add a floating-point rounding error to the magnitude.
  const tolerance = 1e-8;
  const { wind, peak, strength, intensity } = current;
  return Math.abs(preset.strength - strength) < tolerance && (!supportsGust || (
    Math.abs(preset.intensity - intensity) < tolerance && preset.frequency === current.frequency
    && preset.spread === current.spread && preset.variation === current.variation
    && preset.durationVariation === current.durationVariation && preset.gapVariation === current.gapVariation
    && (preset.intensity === 0 || peak !== undefined &&
      Math.hypot(...wind.map((component, axis) => component / strength - peak[axis] / intensity)) < tolerance)
  ));
}

export function sceneWithWind(document: SceneDocument, wind: WindVector, gust?: WindGust, windOrientation?: WindOrientation): SceneDocument {
  const next = sceneWithSimplePatch(document, { flow: { wind } });
  if (gust) next.gust = gust;
  else delete next.gust;
  if (windOrientation) next.windOrientation = windOrientation;
  else delete next.windOrientation;
  return next;
}
