import type { VolumeControls } from '../types';

export type VolumeApertureStabilizationPreset = 'precise' | 'balanced' | 'robust';

export interface VolumeApertureStabilizationPresetDefinition {
  id: VolumeApertureStabilizationPreset;
  label: string;
  minimumFluidFraction: number;
  description: string;
}

/**
 * Provisional engineering presets. They deliberately change only the
 * small-cell volume clamp so the visual/physical trade-off remains explicit.
 * Browser baselines must calibrate these values before they become product
 * defaults for a specific GPU/profile/fixture combination.
 */
export const VOLUME_APERTURE_STABILIZATION_PRESETS: Record<
  VolumeApertureStabilizationPreset,
  VolumeApertureStabilizationPresetDefinition
> = {
  precise: {
    id: 'precise',
    label: 'Précis',
    minimumFluidFraction: 0.02,
    description: 'Clamp minimal : conserve davantage de petites cellules, avec un risque accru de gradients raides.',
  },
  balanced: {
    id: 'balanced',
    label: 'Équilibré',
    minimumFluidFraction: 0.10,
    description: 'Compromis par défaut entre fidélité sous-voxel et stabilité du solveur.',
  },
  robust: {
    id: 'robust',
    label: 'Robuste',
    minimumFluidFraction: 0.20,
    description: 'Clamp plus élevé : amortit les petites cellules au prix d’une géométrie locale plus lissée.',
  },
};

export const VOLUME_APERTURE_SWEEP_VALUES = [0.02, 0.05, 0.10, 0.20, 0.35] as const;

export function clampMinimumFluidFraction(value: number): number {
  if (!Number.isFinite(value)) return 0.10;
  return Math.max(0.02, Math.min(0.50, value));
}

export function identifyApertureStabilizationPreset(
  minimumFluidFraction: number,
  epsilon = 1e-6,
): VolumeApertureStabilizationPreset | 'custom' {
  const value = clampMinimumFluidFraction(minimumFluidFraction);
  for (const preset of Object.values(VOLUME_APERTURE_STABILIZATION_PRESETS)) {
    if (Math.abs(value - preset.minimumFluidFraction) <= epsilon) return preset.id;
  }
  return 'custom';
}

export function controlsWithApertureStabilizationPreset(
  controls: VolumeControls,
  preset: VolumeApertureStabilizationPreset,
): VolumeControls {
  return {
    ...controls,
    collisionMinimumFluidFraction:
      VOLUME_APERTURE_STABILIZATION_PRESETS[preset].minimumFluidFraction,
  };
}
