import type { VolumeControls, VolumeDebugView } from '../types';
import { VOLUME_DOMAIN_PRESETS } from '../volume/domain';

export const VOLUME_DEBUG_VIEW_LABELS: Record<VolumeDebugView, string> = {
  beauty: 'Rendu final',
  density: 'Densité de fumée',
  temperature: 'Température',
  fuel: 'Carburant non brûlé',
  age: 'Âge du panache',
  velocity: 'Vitesse',
  pressure: 'Pression',
  divergence: 'Divergence',
  curl: 'Curl noise',
  solid: 'Occupation solide',
  'solid-surface': 'Surface voxelisée',
  'solid-interior': 'Intérieur rempli',
  'solid-distance': 'Distance signée solide',
  'solid-normal': 'Normale du solide',
  'solid-aperture': 'Ouverture des faces',
  'solid-volume': 'Fraction fluide de cellule',
};

export const DEFAULT_VOLUME_CONTROLS: VolumeControls = {
  flowForces: [],
  emissionEnabled: true,
  paused: false,
  qualityPolicy: 'auto',
  // Rendering may adapt by default; numerical simulation quality remains authored.
  adaptiveSimulationQuality: false,
  // 1 = full solve; lower intentionally approximates fluid to free GPU for look.
  simulationQuality: 1,
  cameraFollowEmitter: false,
  cameraFollowAnchor: 'base',
  volumeShadows: 'auto',
  // 1.0 keeps ~2 substeps at 60 Hz (SIMULATION_STEP=1/120); 1.2 was a common
  // source of extra Jacobi/advection dispatches under load.
  simulationSpeed: 1,
  smokeDensity: 11.02,
  temperature: 8,
  motionBoost: 0.2,
  windStrength: 6.5,
  buoyancy: 7.1,
  smokeWeight: 0.15,
  turbulence: 3.2,
  turbulenceDecay: 0.25,
  turbulenceFrequency: 7.4,
  // Fedkiw confinement stays off until the user opts in (rollback = 0).
  vorticityConfinement: 0,
  velocityDamping: 0.57,
  smokeLifespan: 3.5,
  fireLifespan: 1.3,
  // Aligned with Safe interactive: stable midpoint march at 40 steps.
  pressureIterations: 2,
  // Semi-lagrangian stays the default until the MacCormack path passes the
  // browser validation gates (experimental, +2 dispatches per substep).
  advectionScheme: 'semi-lagrangian',
  raySteps: 40,
  renderScale: 0.42,
  // Denoise off on Performance; quality profiles turn it on via controlsForQuality.
  denoise: false,
  // Lower than 0.36: Gaussian volume denoise softens fire silhouettes quickly.
  denoiseStrength: 0.28,
  denoiseMode: 'bilateral',
  emissionReconstruction: false,
  temporalDenoise: false,
  temporalDenoiseDamp: 0.84,
  // Stable midpoint sampling is clean enough without a full-screen RCAS pass.
  // Netteté/Cinéma remain explicit opt-in presets for extra micro-contrast.
  sharpen: false,
  sharpenAmount: 0.5,
  // C3 — ACES identity. 0 = soft, 1 = punch. Look-only, not Beer–Lambert.
  toneLut: 0.5,
  toneMapper: 'aces',
  bloom: false,
  bloomStrength: 0.045,
  bloomRadius: 0.65,
  bloomThreshold: 0.55,
  // Physically-based composite validated on macOS/Chrome (Playwright,
  // 2026-08-13: legacy↔transmittance switches, no device errors). 'legacy'
  // stays the integrated rollback.
  compositeMode: 'transmittance',
  fireIntensity: 40,
  volumeEmissionGain: 1,
  studioAmbient: 1,
  embers: 0,
  studioScale: 1,
  isolateVolumeBackground: false,
  flameDetail: 0,
  emissionGamma: 1,
  flameBlueStrength: 0,
  sootStrength: 0,
  glowSpread: 4.05,
  shadowAbsorption: 2.2,
  shadowAmbient: 0.18,
  asymmetry: 0.05,
  powderStrength: 0.35,
  multiScattering: 0.28,
  saturation: 1.05,
  fireHue: -6,
  // Artistic ramp stays the default (integrated rollback for the blackbody LUT).
  fireColorMode: 'ramp',
  blackbodyTemperatureK: 1900,
  fireStartColor: '#ffe9b8',
  fireMidColor: '#ff6a14',
  fireEndColor: '#8a1200',
  exposure: 1.25,
  // Warm mesh kiss so solids read under the volume composite (“objet en feu”).
  teapotEmissive: 0.55,
  pointLightIntensity: 3.2,
  flickerAmount: 0,
  keyLightIntensity: 160,
  debugView: 'beauty',
  sliceAxis: 'xz',
  slicePosition: 0.5,
  diagnosticGain: 1,
  diagnosticGrid: false,
  surfaceSampleCount: 2_048,
  surfaceEmissionRate: 0.62,
  surfaceJitter: 0.04,
  surfaceNormalOffset: 0.12,
  autoRotateEmitter: false,
  collisionsEnabled: false,
  collisionSourceMode: 'all',
  collisionFillMode: 'closed',
  collisionShellThickness: 1,
  collisionClosingIterations: 0,
  collisionMinimumComponentVoxels: 0,
  collisionDistanceBand: 12,
  collisionFaceApertureMode: 'sdf',
  collisionFaceApertureSupersample: 1,
  collisionSlip: 1,
  collisionPushOut: 1,
  collisionMinimumFluidFraction: 0.1,
  collisionSmallCellStabilization: 'clamp',
  collisionSmallCellRedistributionStrength: 1,
  collisionSmallCellMinimumOpenFace: 0.01,
  collisionMotionMode: 'static',
  collisionWallCoupling: 1,
  collisionMaximumLinearSpeed: 20,
  collisionMaximumAngularSpeed: 12,
  domainWidth: VOLUME_DOMAIN_PRESETS.standard.values.domainWidth,
  miniatureDomain: false,
  domainHeight: VOLUME_DOMAIN_PRESETS.standard.values.domainHeight,
  domainDepth: VOLUME_DOMAIN_PRESETS.standard.values.domainDepth,
  domainCenterX: VOLUME_DOMAIN_PRESETS.standard.values.domainCenterX,
  domainCenterZ: VOLUME_DOMAIN_PRESETS.standard.values.domainCenterZ,
  domainBottomOffset: VOLUME_DOMAIN_PRESETS.standard.values.domainBottomOffset,
  showDomainBounds: true,
  showFloorGrid: false,
  showWorldAxes: false,
  showEmitterMeshes: true,
  showEmitterWireframe: false,
  timelineEnabled: false,
  timelineClearEnabled: false,
  timelineClearAt: 10,
};

export const VOLUME_PRESETS: Record<string, VolumeControls> = {
  Théière: { ...DEFAULT_VOLUME_CONTROLS },
  Torche: {
    ...DEFAULT_VOLUME_CONTROLS,
    smokeDensity: 8.6,
    temperature: 10.8,
    buoyancy: 8.6,
    turbulence: 4.0,
    fireLifespan: 0.82,
    smokeLifespan: 2.5,
    fireIntensity: 36,
    glowSpread: 3.7,
    pointLightIntensity: 5,
    surfaceEmissionRate: 0.5,
    bloom: true,
    bloomStrength: 0.06,
    bloomThreshold: 0.48,
    exposure: 1.35,
  },
  Fumée: {
    ...DEFAULT_VOLUME_CONTROLS,
    temperature: 0.48,
    smokeDensity: 16.2,
    buoyancy: 2.6,
    turbulence: 2.0,
    smokeLifespan: 9,
    fireLifespan: 0.4,
    fireIntensity: 3,
    bloom: true,
    bloomStrength: 0.02,
    bloomThreshold: 0.6,
    saturation: 0.92,
    pointLightIntensity: 0.5,
    surfaceEmissionRate: 0.32,
    exposure: 1.15,
  },
};

/**
 * Look-only presets: never touch collision / domain / quality grid.
 * Applied on top of the current controls via partial merge.
 */
export type VolumeRenderScalePresetId = 'half' | 'standard' | 'full';

export interface VolumeRenderScalePreset {
  id: VolumeRenderScalePresetId;
  scale: number;
  label: string;
  hint: string;
}

/** Discrete internal resolution (renderScale), distinct from the grid profile. */
export const VOLUME_RENDER_SCALE_PRESETS: readonly VolumeRenderScalePreset[] = [
  { id: 'half', scale: 0.5, label: '½ · Léger', hint: 'Résolution interne 0,50 · moins de pixels raymarchés' },
  { id: 'standard', scale: 0.75, label: '¾ · Standard', hint: 'Résolution interne 0,75 · compromis netteté / coût' },
  { id: 'full', scale: 1, label: '1 · Plein', hint: 'Résolution interne 1,00 · un pixel volume par pixel vue' },
];

export type VolumeLookPresetId = 'soft' | 'nettete' | 'cinema';

export interface VolumeLookPreset {
  id: VolumeLookPresetId;
  label: string;
  hint: string;
  patch: Partial<VolumeControls>;
}

/**
 * Budget priority presets: simulation fidelity vs look cost.
 * Grid / collisions / domain are never touched.
 */
export type VolumeBudgetPresetId = 'look-first' | 'balanced' | 'physics-first';

export interface VolumeBudgetPreset {
  id: VolumeBudgetPresetId;
  label: string;
  hint: string;
  patch: Partial<VolumeControls>;
}

export const VOLUME_BUDGET_PRESETS: readonly VolumeBudgetPreset[] = [
  {
    id: 'look-first',
    label: 'Look d’abord',
    hint: 'Simu allégée · auto · ray/scale plus hauts pour le rendu',
    patch: {
      qualityPolicy: 'auto',
      adaptiveSimulationQuality: true,
      simulationQuality: 0.55,
      raySteps: 56,
      renderScale: 0.78,
      denoise: false,
      temporalDenoise: true,
      temporalDenoiseDamp: 0.82,
      sharpen: true,
      sharpenAmount: 0.5,
      toneLut: 0.5,
      bloom: true,
    },
  },
  {
    id: 'balanced',
    label: 'Équilibré',
    hint: 'Compromis simu / look (défaut recommandé)',
    patch: {
      qualityPolicy: 'auto',
      adaptiveSimulationQuality: false,
      simulationQuality: 0.8,
      raySteps: 48,
      renderScale: 0.65,
      denoise: false,
      temporalDenoise: false,
      sharpen: false,
      toneLut: 0.5,
      bloom: true,
    },
  },
  {
    id: 'physics-first',
    label: 'Physique d’abord',
    hint: 'Solveur plein · budgets fixes · moins de post look',
    patch: {
      qualityPolicy: 'fixed',
      adaptiveSimulationQuality: false,
      simulationQuality: 1,
      pressureIterations: 8,
      raySteps: 40,
      renderScale: 0.58,
      denoise: false,
      temporalDenoise: false,
      sharpen: false,
      toneLut: 0.5,
      bloom: true,
      bloomStrength: 0.03,
    },
  },
] as const;

export const VOLUME_LOOK_PRESETS: readonly VolumeLookPreset[] = [
  {
    id: 'soft',
    label: 'Doux',
    hint: 'Denoise spatial · bloom doux · moins de grain',
    patch: {
      denoise: true,
      denoiseMode: 'bilateral',
      denoiseStrength: 0.3,
      temporalDenoise: false,
      sharpen: false,
      toneLut: 0.28,
      raySteps: 40,
      renderScale: 0.62,
      bloom: true,
      bloomStrength: 0.055,
      bloomRadius: 0.72,
      bloomThreshold: 0.5,
    },
  },
  {
    id: 'nettete',
    label: 'Netteté',
    hint: 'Sans flou spatial · temporel léger · RCAS · plus de pas',
    patch: {
      denoise: false,
      denoiseMode: 'bilateral',
      denoiseStrength: 0.22,
      temporalDenoise: true,
      temporalDenoiseDamp: 0.82,
      sharpen: true,
      sharpenAmount: 0.55,
      toneLut: 0.58,
      raySteps: 56,
      renderScale: 0.72,
      bloom: true,
      bloomStrength: 0.032,
      bloomRadius: 0.48,
      bloomThreshold: 0.58,
      qualityPolicy: 'fixed',
    },
  },
  {
    id: 'cinema',
    label: 'Cinéma',
    hint: 'Plus de pas · scale élevé · bloom fin · couleur corps noir',
    patch: {
      denoise: false,
      denoiseMode: 'bilateral',
      temporalDenoise: true,
      temporalDenoiseDamp: 0.78,
      sharpen: true,
      sharpenAmount: 0.4,
      toneLut: 0.62,
      raySteps: 72,
      renderScale: 0.85,
      bloom: true,
      bloomStrength: 0.055,
      bloomRadius: 0.55,
      bloomThreshold: 0.52,
      qualityPolicy: 'fixed',
      fireColorMode: 'blackbody',
      blackbodyTemperatureK: 2600,
      fireIntensity: 48,
    },
  },
] as const;

/** Partial defaults for per-section reset chips (accordion headers). */
export const VOLUME_CONTROL_GROUPS = {
  quality: {
    qualityPolicy: DEFAULT_VOLUME_CONTROLS.qualityPolicy,
    adaptiveSimulationQuality: DEFAULT_VOLUME_CONTROLS.adaptiveSimulationQuality,
    simulationQuality: DEFAULT_VOLUME_CONTROLS.simulationQuality,
    pressureIterations: DEFAULT_VOLUME_CONTROLS.pressureIterations,
    advectionScheme: DEFAULT_VOLUME_CONTROLS.advectionScheme,
    raySteps: DEFAULT_VOLUME_CONTROLS.raySteps,
    renderScale: DEFAULT_VOLUME_CONTROLS.renderScale,
    denoise: DEFAULT_VOLUME_CONTROLS.denoise,
    denoiseStrength: DEFAULT_VOLUME_CONTROLS.denoiseStrength,
  } satisfies Partial<VolumeControls>,
  domain: {
    domainWidth: DEFAULT_VOLUME_CONTROLS.domainWidth,
    miniatureDomain: DEFAULT_VOLUME_CONTROLS.miniatureDomain,
    domainHeight: DEFAULT_VOLUME_CONTROLS.domainHeight,
    domainDepth: DEFAULT_VOLUME_CONTROLS.domainDepth,
    domainCenterX: DEFAULT_VOLUME_CONTROLS.domainCenterX,
    domainCenterZ: DEFAULT_VOLUME_CONTROLS.domainCenterZ,
    domainBottomOffset: DEFAULT_VOLUME_CONTROLS.domainBottomOffset,
  } satisfies Partial<VolumeControls>,
  view: {
    showDomainBounds: DEFAULT_VOLUME_CONTROLS.showDomainBounds,
    showFloorGrid: DEFAULT_VOLUME_CONTROLS.showFloorGrid,
    showWorldAxes: DEFAULT_VOLUME_CONTROLS.showWorldAxes,
    showEmitterMeshes: DEFAULT_VOLUME_CONTROLS.showEmitterMeshes,
    showEmitterWireframe: DEFAULT_VOLUME_CONTROLS.showEmitterWireframe,
    cameraFollowEmitter: DEFAULT_VOLUME_CONTROLS.cameraFollowEmitter,
    cameraFollowAnchor: DEFAULT_VOLUME_CONTROLS.cameraFollowAnchor,
  } satisfies Partial<VolumeControls>,
  fluidDynamics: {
    flowForces: [],
    simulationSpeed: DEFAULT_VOLUME_CONTROLS.simulationSpeed,
    buoyancy: DEFAULT_VOLUME_CONTROLS.buoyancy,
    smokeWeight: DEFAULT_VOLUME_CONTROLS.smokeWeight,
    turbulence: DEFAULT_VOLUME_CONTROLS.turbulence,
    turbulenceDecay: DEFAULT_VOLUME_CONTROLS.turbulenceDecay,
    turbulenceFrequency: DEFAULT_VOLUME_CONTROLS.turbulenceFrequency,
    vorticityConfinement: DEFAULT_VOLUME_CONTROLS.vorticityConfinement,
    velocityDamping: DEFAULT_VOLUME_CONTROLS.velocityDamping,
  } satisfies Partial<VolumeControls>,
  fluidLifespan: {
    smokeLifespan: DEFAULT_VOLUME_CONTROLS.smokeLifespan,
    fireLifespan: DEFAULT_VOLUME_CONTROLS.fireLifespan,
  } satisfies Partial<VolumeControls>,
  fluidEmission: {
    smokeDensity: DEFAULT_VOLUME_CONTROLS.smokeDensity,
    temperature: DEFAULT_VOLUME_CONTROLS.temperature,
    surfaceEmissionRate: DEFAULT_VOLUME_CONTROLS.surfaceEmissionRate,
    motionBoost: DEFAULT_VOLUME_CONTROLS.motionBoost,
    windStrength: DEFAULT_VOLUME_CONTROLS.windStrength,
    surfaceJitter: DEFAULT_VOLUME_CONTROLS.surfaceJitter,
    surfaceNormalOffset: DEFAULT_VOLUME_CONTROLS.surfaceNormalOffset,
  } satisfies Partial<VolumeControls>,
  lookFire: {
    toneMapper: DEFAULT_VOLUME_CONTROLS.toneMapper,
    embers: DEFAULT_VOLUME_CONTROLS.embers,
    flameDetail: DEFAULT_VOLUME_CONTROLS.flameDetail,
    emissionGamma: DEFAULT_VOLUME_CONTROLS.emissionGamma,
    flameBlueStrength: DEFAULT_VOLUME_CONTROLS.flameBlueStrength,
    sootStrength: DEFAULT_VOLUME_CONTROLS.sootStrength,
    fireIntensity: DEFAULT_VOLUME_CONTROLS.fireIntensity,
    volumeEmissionGain: DEFAULT_VOLUME_CONTROLS.volumeEmissionGain,
    studioAmbient: DEFAULT_VOLUME_CONTROLS.studioAmbient,
    glowSpread: DEFAULT_VOLUME_CONTROLS.glowSpread,
    exposure: DEFAULT_VOLUME_CONTROLS.exposure,
    toneLut: DEFAULT_VOLUME_CONTROLS.toneLut,
    saturation: DEFAULT_VOLUME_CONTROLS.saturation,
    fireHue: DEFAULT_VOLUME_CONTROLS.fireHue,
    fireColorMode: DEFAULT_VOLUME_CONTROLS.fireColorMode,
    blackbodyTemperatureK: DEFAULT_VOLUME_CONTROLS.blackbodyTemperatureK,
    fireStartColor: DEFAULT_VOLUME_CONTROLS.fireStartColor,
    fireMidColor: DEFAULT_VOLUME_CONTROLS.fireMidColor,
    fireEndColor: DEFAULT_VOLUME_CONTROLS.fireEndColor,
  } satisfies Partial<VolumeControls>,
  lookShadow: {
    volumeShadows: DEFAULT_VOLUME_CONTROLS.volumeShadows,
    shadowAbsorption: DEFAULT_VOLUME_CONTROLS.shadowAbsorption,
    shadowAmbient: DEFAULT_VOLUME_CONTROLS.shadowAmbient,
    multiScattering: DEFAULT_VOLUME_CONTROLS.multiScattering,
    powderStrength: DEFAULT_VOLUME_CONTROLS.powderStrength,
    asymmetry: DEFAULT_VOLUME_CONTROLS.asymmetry,
  } satisfies Partial<VolumeControls>,
  lookPost: {
    emissionReconstruction: DEFAULT_VOLUME_CONTROLS.emissionReconstruction,
    denoise: DEFAULT_VOLUME_CONTROLS.denoise,
    denoiseStrength: DEFAULT_VOLUME_CONTROLS.denoiseStrength,
    denoiseMode: DEFAULT_VOLUME_CONTROLS.denoiseMode,
    temporalDenoise: DEFAULT_VOLUME_CONTROLS.temporalDenoise,
    temporalDenoiseDamp: DEFAULT_VOLUME_CONTROLS.temporalDenoiseDamp,
    sharpen: DEFAULT_VOLUME_CONTROLS.sharpen,
    sharpenAmount: DEFAULT_VOLUME_CONTROLS.sharpenAmount,
    bloom: DEFAULT_VOLUME_CONTROLS.bloom,
    bloomStrength: DEFAULT_VOLUME_CONTROLS.bloomStrength,
    bloomRadius: DEFAULT_VOLUME_CONTROLS.bloomRadius,
    bloomThreshold: DEFAULT_VOLUME_CONTROLS.bloomThreshold,
    compositeMode: DEFAULT_VOLUME_CONTROLS.compositeMode,
  } satisfies Partial<VolumeControls>,
  lookLights: {
    flickerAmount: DEFAULT_VOLUME_CONTROLS.flickerAmount,
    pointLightIntensity: DEFAULT_VOLUME_CONTROLS.pointLightIntensity,
    keyLightIntensity: DEFAULT_VOLUME_CONTROLS.keyLightIntensity,
    teapotEmissive: DEFAULT_VOLUME_CONTROLS.teapotEmissive,
  } satisfies Partial<VolumeControls>,
  lookRay: {
    qualityPolicy: DEFAULT_VOLUME_CONTROLS.qualityPolicy,
    adaptiveSimulationQuality: DEFAULT_VOLUME_CONTROLS.adaptiveSimulationQuality,
    simulationQuality: DEFAULT_VOLUME_CONTROLS.simulationQuality,
    raySteps: DEFAULT_VOLUME_CONTROLS.raySteps,
    renderScale: DEFAULT_VOLUME_CONTROLS.renderScale,
  } satisfies Partial<VolumeControls>,
  surfaceSampling: {
    surfaceJitter: DEFAULT_VOLUME_CONTROLS.surfaceJitter,
    surfaceNormalOffset: DEFAULT_VOLUME_CONTROLS.surfaceNormalOffset,
  } satisfies Partial<VolumeControls>,
  timeline: {
    timelineEnabled: DEFAULT_VOLUME_CONTROLS.timelineEnabled,
    timelineClearEnabled: DEFAULT_VOLUME_CONTROLS.timelineClearEnabled,
    timelineClearAt: DEFAULT_VOLUME_CONTROLS.timelineClearAt,
  } satisfies Partial<VolumeControls>,
  collisionsCore: {
    collisionsEnabled: DEFAULT_VOLUME_CONTROLS.collisionsEnabled,
    collisionSourceMode: DEFAULT_VOLUME_CONTROLS.collisionSourceMode,
    collisionMotionMode: DEFAULT_VOLUME_CONTROLS.collisionMotionMode,
    collisionFillMode: DEFAULT_VOLUME_CONTROLS.collisionFillMode,
    collisionShellThickness: DEFAULT_VOLUME_CONTROLS.collisionShellThickness,
    collisionClosingIterations: DEFAULT_VOLUME_CONTROLS.collisionClosingIterations,
    collisionMinimumComponentVoxels: DEFAULT_VOLUME_CONTROLS.collisionMinimumComponentVoxels,
    collisionDistanceBand: DEFAULT_VOLUME_CONTROLS.collisionDistanceBand,
    collisionFaceApertureMode: DEFAULT_VOLUME_CONTROLS.collisionFaceApertureMode,
    collisionFaceApertureSupersample: DEFAULT_VOLUME_CONTROLS.collisionFaceApertureSupersample,
  } satisfies Partial<VolumeControls>,
  collisionsResponse: {
    collisionSlip: DEFAULT_VOLUME_CONTROLS.collisionSlip,
    collisionPushOut: DEFAULT_VOLUME_CONTROLS.collisionPushOut,
    collisionMinimumFluidFraction: DEFAULT_VOLUME_CONTROLS.collisionMinimumFluidFraction,
    collisionSmallCellStabilization: DEFAULT_VOLUME_CONTROLS.collisionSmallCellStabilization,
    collisionSmallCellRedistributionStrength: DEFAULT_VOLUME_CONTROLS.collisionSmallCellRedistributionStrength,
    collisionSmallCellMinimumOpenFace: DEFAULT_VOLUME_CONTROLS.collisionSmallCellMinimumOpenFace,
    collisionWallCoupling: DEFAULT_VOLUME_CONTROLS.collisionWallCoupling,
    collisionMaximumLinearSpeed: DEFAULT_VOLUME_CONTROLS.collisionMaximumLinearSpeed,
    collisionMaximumAngularSpeed: DEFAULT_VOLUME_CONTROLS.collisionMaximumAngularSpeed,
  } satisfies Partial<VolumeControls>,
} as const;
