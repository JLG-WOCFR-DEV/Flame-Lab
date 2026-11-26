import type { FlameControls } from '../types';

export const PLANAR_SMOKE_PROFILE_KEYS = [
  'sourceTemperature',
  'sootSource',
  'smokeTurbulence',
  'scalarDissipation',
  'flameBrightness',
  'smokeAbsorption',
  'smokeShadow',
  'exposure',
] as const satisfies readonly (keyof FlameControls)[];

export type PlanarSmokeProfileValues = Pick<
  FlameControls,
  (typeof PLANAR_SMOKE_PROFILE_KEYS)[number]
>;

export interface PlanarSmokeProfile {
  id: 'subtle' | 'dense' | 'rolling' | 'black-plume';
  label: string;
  description: string;
  values: PlanarSmokeProfileValues;
}

export const DEFAULT_PLANAR_CONTROLS: FlameControls = {
  fuelRate: 1.02,
  fuelWidth: 0.082,
  sourceVelocity: 46,
  sourceTemperature: 0.9,
  sootSource: 0,
  smokeTurbulence: 2.5,
  buoyancy: 26,
  // Lower vorticity = less “curly” / noisy filaments (pro look is smoother).
  vorticity: 7.5,
  wind: 0,
  burnRate: 19,
  heatRelease: 4.5,
  cooling: 0.52,
  velocityDissipation: 0.2,
  scalarDissipation: 0.11,
  flameBrightness: 1.28,
  smokeAbsorption: 0.95,
  smokeShadow: 0.65,
  exposure: 0.95,
  simulationSpeed: 1,
  cflNumber: 0.72,
  multigridCycles: 1,
  preSmooth: 2,
  postSmooth: 2,
  coarseSmooth: 12,
  obstacleMode: 'none',
  obstacleX: 0.5,
  obstacleY: 0.48,
  obstacleSize: 0.08,
  obstacleAspect: 0.4,
  obstacleAngle: 0,
  obstacleRoundness: 0.4,
  debugView: 'beauty',
  paused: false,
};

export const PLANAR_PERFORMANCE_KEYS = [
  'multigridCycles',
  'preSmooth',
  'postSmooth',
  'coarseSmooth',
  'smokeShadow',
] as const satisfies readonly (keyof FlameControls)[];

export const PLANAR_PERFORMANCE_VALUES = {
  multigridCycles: 1,
  preSmooth: 1,
  postSmooth: 1,
  coarseSmooth: 4,
  smokeShadow: 0,
} as const satisfies Pick<FlameControls, (typeof PLANAR_PERFORMANCE_KEYS)[number]>;

export const PLANAR_PRESETS: Record<string, FlameControls> = {
  Bougie: {
    ...DEFAULT_PLANAR_CONTROLS,
    fuelRate: 0.68,
    fuelWidth: 0.048,
    sourceVelocity: 27,
    sourceTemperature: 0.78,
    smokeTurbulence: 1.5,
    buoyancy: 18,
    vorticity: 7,
    burnRate: 14,
    cooling: 0.7,
    flameBrightness: 1.18,
    smokeAbsorption: 0.48,
    exposure: 1.12,
  },
  Torche: {
    ...DEFAULT_PLANAR_CONTROLS,
    fuelRate: 1.28,
    fuelWidth: 0.115,
    sourceVelocity: 80,
    sourceTemperature: 1.08,
    smokeTurbulence: 4.5,
    buoyancy: 36,
    vorticity: 12,
    burnRate: 28,
    heatRelease: 5.7,
    cooling: 0.4,
    flameBrightness: 1.48,
    exposure: 0.92,
    multigridCycles: 2,
  },
  Fumée: {
    ...DEFAULT_PLANAR_CONTROLS,
    fuelRate: 1.05,
    fuelWidth: 0.055,
    sourceVelocity: 52,
    sourceTemperature: 0.48,
    sootSource: 0.92,
    smokeTurbulence: 12,
    buoyancy: 28,
    vorticity: 7,
    wind: 1.5,
    burnRate: 8.5,
    heatRelease: 1.8,
    cooling: 0.9,
    velocityDissipation: 0.24,
    scalarDissipation: 0.055,
    flameBrightness: 0,
    smokeAbsorption: 2,
    smokeShadow: 1.45,
    exposure: 1.22,
  },
  Déflecteur: {
    ...DEFAULT_PLANAR_CONTROLS,
    fuelRate: 1.08,
    fuelWidth: 0.088,
    sourceVelocity: 50,
    smokeTurbulence: 5,
    buoyancy: 27,
    vorticity: 11,
    wind: 7.5,
    obstacleMode: 'baffle',
    obstacleX: 0.5,
    obstacleY: 0.5,
    obstacleSize: 0.1,
    obstacleAspect: 0.28,
    obstacleAngle: -13,
    obstacleRoundness: 0.55,
    flameBrightness: 1.48,
    multigridCycles: 2,
  },
};

/**
 * Focused smoke looks. Unlike the full presets above, these preserve the
 * source geometry, wind, obstacle and multigrid budget chosen by the user.
 */
export const PLANAR_SMOKE_PROFILES: readonly PlanarSmokeProfile[] = [
  {
    id: 'subtle',
    label: 'Légère',
    description: 'Voile clair, peu turbulent, flamme encore lisible.',
    values: {
      sourceTemperature: 0.78,
      sootSource: 0.2,
      smokeTurbulence: 2,
      scalarDissipation: 0.13,
      flameBrightness: 1.2,
      smokeAbsorption: 0.68,
      smokeShadow: 0.38,
      exposure: 1.05,
    },
  },
  {
    id: 'dense',
    label: 'Dense',
    description: 'Colonne opaque et stable avec un cœur bien modelé.',
    values: {
      sourceTemperature: 0.58,
      sootSource: 0.82,
      smokeTurbulence: 7,
      scalarDissipation: 0.065,
      flameBrightness: 0.68,
      smokeAbsorption: 1.65,
      smokeShadow: 1.2,
      exposure: 1,
    },
  },
  {
    id: 'rolling',
    label: 'Roulante',
    description: 'Volutes larges et persistantes, silhouette plus vivante.',
    values: {
      sourceTemperature: 0.5,
      sootSource: 0.72,
      smokeTurbulence: 15,
      scalarDissipation: 0.045,
      flameBrightness: 0.46,
      smokeAbsorption: 1.42,
      smokeShadow: 1.45,
      exposure: 1.05,
    },
  },
  {
    id: 'black-plume',
    label: 'Panache noir',
    description: 'Suie froide, longue rétention et auto-ombre marquée.',
    values: {
      sourceTemperature: 0.38,
      sootSource: 1.15,
      smokeTurbulence: 10,
      scalarDissipation: 0.035,
      flameBrightness: 0.15,
      smokeAbsorption: 2.35,
      smokeShadow: 2,
      exposure: 0.95,
    },
  },
] as const;

export function applyPlanarSmokeProfile(
  controls: FlameControls,
  profile: PlanarSmokeProfile,
): FlameControls {
  return { ...controls, ...profile.values };
}

export function matchesPlanarSmokeProfile(
  controls: FlameControls,
  profile: PlanarSmokeProfile,
  epsilon = 1e-4,
): boolean {
  return PLANAR_SMOKE_PROFILE_KEYS.every((key) => (
    Math.abs(controls[key] - profile.values[key]) <= epsilon
  ));
}

/** Reduce the real solver/render budget without altering the current source or obstacle. */
export function applyPlanarPerformanceMode(controls: FlameControls): FlameControls {
  return { ...controls, ...PLANAR_PERFORMANCE_VALUES };
}

export function matchesPlanarPerformanceMode(
  controls: FlameControls,
  epsilon = 1e-4,
): boolean {
  return PLANAR_PERFORMANCE_KEYS.every((key) => (
    Math.abs(controls[key] - PLANAR_PERFORMANCE_VALUES[key]) <= epsilon
  ));
}
