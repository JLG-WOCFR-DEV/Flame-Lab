import type {
  VolumeApertureCalibrationContext,
  VolumeApertureCalibrationOptions,
  VolumeApertureCalibrationReport,
  VolumeApertureCalibrationSample,
  VolumeBrowserBaselineFixture,
  VolumeBrowserBaselineRuntimeSample,
  VolumeCollisionBoundaryDiagnostics,
  VolumeControls,
  VolumeMetrics,
  VolumeQuality,
} from '../types';
import { FLAME_LAB_VERSION } from '../version.ts';
import {
  captureVolumeBrowserEnvironment,
  summarizeVolumeBrowserBaselineRuntime,
} from './browserBaseline.ts';
import {
  clampMinimumFluidFraction,
  identifyApertureStabilizationPreset,
  VOLUME_APERTURE_SWEEP_VALUES,
} from '../volume/apertureStabilization.ts';

export const VOLUME_APERTURE_CALIBRATION_SCHEMA_VERSION = 1 as const;

export function createVolumeApertureCalibrationControls(
  base: VolumeControls,
): VolumeControls {
  return {
    ...base,
    paused: false,
    emissionEnabled: true,
    simulationSpeed: 1,
    debugView: 'beauty',
    autoRotateEmitter: false,
    timelineEnabled: false,
    timelineClearEnabled: false,
    collisionsEnabled: true,
    collisionMotionMode: 'static',
    collisionSourceMode: 'all',
    collisionFillMode: 'closed',
    collisionClosingIterations: 0,
    collisionMinimumComponentVoxels: 0,
    collisionSmallCellStabilization: 'clamp',
    collisionSmallCellRedistributionStrength: 1,
    collisionSmallCellMinimumOpenFace: 0.01,
  };
}

export function createVolumeApertureCalibrationContext(
  baseControls: VolumeControls,
  metrics: Pick<
    VolumeMetrics,
    'grid' | 'collisionGrid' | 'domainWorldSize' | 'domainCenter' | 'pressureIterations'
  >,
): VolumeApertureCalibrationContext {
  const controls = createVolumeApertureCalibrationControls(baseControls);
  return {
    controlProfile: 'closed-all-static-clamp-v3',
    grid: [...metrics.grid] as [number, number, number],
    collisionGrid: [...metrics.collisionGrid] as [number, number, number],
    domainWorldSize: [...metrics.domainWorldSize] as [number, number, number],
    domainCenter: [...metrics.domainCenter] as [number, number, number],
    pressureIterations: Math.max(1, Math.round(finite(metrics.pressureIterations, 1))),
    emission: {
      smokeDensity: finite(controls.smokeDensity),
      temperature: finite(controls.temperature),
      surfaceEmissionRate: finite(controls.surfaceEmissionRate),
      surfaceSampleCount: Math.max(1, Math.round(finite(controls.surfaceSampleCount, 1))),
      surfaceJitter: finite(controls.surfaceJitter),
      surfaceNormalOffset: finite(controls.surfaceNormalOffset),
      motionBoost: finite(controls.motionBoost),
      windStrength: finite(controls.windStrength),
    },
    flow: {
      buoyancy: finite(controls.buoyancy),
      smokeWeight: finite(controls.smokeWeight),
      turbulence: finite(controls.turbulence),
      turbulenceDecay: finite(controls.turbulenceDecay),
      turbulenceFrequency: finite(controls.turbulenceFrequency),
      velocityDamping: finite(controls.velocityDamping),
      smokeLifespan: finite(controls.smokeLifespan),
      fireLifespan: finite(controls.fireLifespan),
    },
    collision: {
      sourceMode: 'all',
      fillMode: 'closed',
      shellThickness: finite(controls.collisionShellThickness),
      closingIterations: 0,
      minimumComponentVoxels: 0,
      distanceBand: finite(controls.collisionDistanceBand),
      faceApertureMode: controls.collisionFaceApertureMode,
      faceApertureSupersample: controls.collisionFaceApertureMode === 'geometric-supersampled'
        ? Math.max(2, Math.round(finite(controls.collisionFaceApertureSupersample, 2)))
        : controls.collisionFaceApertureMode === 'geometric-contour'
          ? 8
          : 1,
      slip: finite(controls.collisionSlip),
      pushOut: finite(controls.collisionPushOut),
      smallCellStabilization: 'clamp',
      smallCellRedistributionStrength: finite(controls.collisionSmallCellRedistributionStrength),
      smallCellMinimumOpenFace: finite(controls.collisionSmallCellMinimumOpenFace),
    },
  };
}

function equalNumber(left: number, right: number, epsilon = 1e-6): boolean {
  return Number.isFinite(left)
    && Number.isFinite(right)
    && Math.abs(left - right) <= epsilon * Math.max(1, Math.abs(left), Math.abs(right));
}

function equalTuple(
  left: readonly number[],
  right: readonly number[],
  epsilon = 1e-6,
): boolean {
  return left.length === right.length
    && left.every((value, index) => equalNumber(value, right[index], epsilon));
}

export function volumeApertureCalibrationMatchesCurrentRuntime(
  report: VolumeApertureCalibrationReport,
  baseControls: VolumeControls,
  metrics: Pick<
    VolumeMetrics,
    'grid' | 'collisionGrid' | 'domainWorldSize' | 'domainCenter' | 'pressureIterations'
  >,
  quality: VolumeQuality,
  fixture: VolumeBrowserBaselineFixture,
): boolean {
  if (report.quality !== quality || report.fixture !== fixture) return false;
  if (baseControls.collisionSmallCellStabilization !== 'clamp') return false;
  const current = createVolumeApertureCalibrationContext(baseControls, metrics);
  const saved = report.context;
  return saved.controlProfile === current.controlProfile
    && equalTuple(saved.grid, current.grid, 0)
    && equalTuple(saved.collisionGrid, current.collisionGrid, 0)
    && equalTuple(saved.domainWorldSize, current.domainWorldSize)
    && equalTuple(saved.domainCenter, current.domainCenter)
    && saved.pressureIterations === current.pressureIterations
    && Object.keys(saved.emission).every((key) => equalNumber(
      saved.emission[key as keyof typeof saved.emission],
      current.emission[key as keyof typeof current.emission],
    ))
    && Object.keys(saved.flow).every((key) => equalNumber(
      saved.flow[key as keyof typeof saved.flow],
      current.flow[key as keyof typeof current.flow],
    ))
    && saved.collision.sourceMode === current.collision.sourceMode
    && saved.collision.fillMode === current.collision.fillMode
    && saved.collision.closingIterations === current.collision.closingIterations
    && saved.collision.minimumComponentVoxels === current.collision.minimumComponentVoxels
    && equalNumber(saved.collision.shellThickness, current.collision.shellThickness)
    && equalNumber(saved.collision.distanceBand, current.collision.distanceBand)
    && saved.collision.faceApertureMode === current.collision.faceApertureMode
    && saved.collision.faceApertureSupersample === current.collision.faceApertureSupersample
    && equalNumber(saved.collision.slip, current.collision.slip)
    && equalNumber(saved.collision.pushOut, current.collision.pushOut)
    && saved.collision.smallCellStabilization === current.collision.smallCellStabilization
    && equalNumber(
      saved.collision.smallCellRedistributionStrength,
      current.collision.smallCellRedistributionStrength,
    )
    && equalNumber(
      saved.collision.smallCellMinimumOpenFace,
      current.collision.smallCellMinimumOpenFace,
    );
}

const FIXTURES = new Set<VolumeBrowserBaselineFixture>([
  'teapot',
  'closed-cube',
  'open-plane',
  'cracked-box',
  'fragmented-solids',
]);

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, finite(value, minimum)));
}

function uniqueSortedThresholds(values: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const value of values) {
    unique.add(Number(clampMinimumFluidFraction(value).toFixed(4)));
  }
  return [...unique].sort((left, right) => left - right).slice(0, 12);
}

export function sanitizeVolumeApertureCalibrationOptions(
  input: Partial<VolumeApertureCalibrationOptions> = {},
): VolumeApertureCalibrationOptions {
  const fixture = FIXTURES.has(input.fixture as VolumeBrowserBaselineFixture)
    ? input.fixture as VolumeBrowserBaselineFixture
    : 'closed-cube';
  const requested = input.minimumFluidFractions?.length
    ? input.minimumFluidFractions
    : VOLUME_APERTURE_SWEEP_VALUES;
  const minimumFluidFractions = uniqueSortedThresholds(requested);
  return {
    fixture,
    minimumFluidFractions: minimumFluidFractions.length > 0
      ? minimumFluidFractions
      : [...VOLUME_APERTURE_SWEEP_VALUES],
    warmupSeconds: clamp(input.warmupSeconds ?? 1.5, 0.5, 20),
    soakSeconds: clamp(input.soakSeconds ?? 3, 1, 30),
    preserveSceneFields: input.preserveSceneFields !== false,
  };
}

export function createVolumeApertureCalibrationSample({
  minimumFluidFraction,
  boundary,
  runtimeSamples,
  runtimeStart,
  runtimeEnd,
  metrics,
  smallFluidCellCount,
  partialFluidCellCount,
}: {
  minimumFluidFraction: number;
  boundary: VolumeCollisionBoundaryDiagnostics;
  runtimeSamples: VolumeBrowserBaselineRuntimeSample[];
  runtimeStart: Pick<VolumeMetrics, 'simulatedSeconds' | 'droppedSimulationSeconds' | 'overloadFrames'>;
  runtimeEnd: VolumeMetrics;
  metrics: VolumeMetrics;
  smallFluidCellCount: number;
  partialFluidCellCount: number;
}): VolumeApertureCalibrationSample {
  const threshold = clampMinimumFluidFraction(minimumFluidFraction);
  const runtime = summarizeVolumeBrowserBaselineRuntime(
    runtimeSamples,
    runtimeSamples.length > 0
      ? Math.max(...runtimeSamples.map((sample) => sample.wallSeconds))
      : 0,
    runtimeStart,
    runtimeEnd,
  );
  const warnings: string[] = [];
  const nonFinite = boundary.nonFiniteVelocityComponentCount
    + boundary.nonFiniteDyeComponentCount
    + boundary.nonFiniteDivergenceSampleCount;
  if (nonFinite > 0) warnings.push(`${nonFinite} valeur(s) non finie(s) détectée(s).`);
  if (!runtime.gpuTimingAvailable) warnings.push('Timestamps GPU indisponibles : coût fondé sur le CPU simulation p95.');
  if (runtime.completedSoakSeconds < 0.9) warnings.push('Fenêtre runtime trop courte pour une comparaison robuste.');
  return {
    minimumFluidFraction: threshold,
    preset: identifyApertureStabilizationPreset(threshold),
    collisionRevision: metrics.collisionRevision,
    pressureIterations: metrics.pressureIterations,
    smallFluidCellCount: Math.max(0, Math.round(smallFluidCellCount)),
    partialFluidCellCount: Math.max(0, Math.round(partialFluidCellCount)),
    penetrationSampleRatio: finite(boundary.penetrationSampleRatio),
    meanInwardNormalVelocity: finite(boundary.meanInwardNormalVelocity),
    maximumInwardNormalVelocity: finite(boundary.maximumInwardNormalVelocity),
    inwardNormalFluxEstimate: finite(boundary.inwardNormalFluxEstimate),
    smokeInsideSolidRatio: finite(boundary.smokeInsideSolidRatio),
    divergenceInterfaceL1: finite(boundary.divergenceInterfaceL1),
    divergenceInterfaceL2: finite(boundary.divergenceInterfaceL2),
    divergenceInterfaceLInf: finite(boundary.divergenceInterfaceLInf),
    fpsP50: finite(runtime.fpsP50),
    simulationCpuP95Maximum: finite(runtime.simulationCpuP95Maximum),
    gpuTimingAvailable: runtime.gpuTimingAvailable,
    gpuComputeP95Maximum: finite(runtime.gpuComputeP95Maximum),
    droppedSimulationSecondsDelta: finite(runtime.droppedSimulationSecondsDelta),
    overloadFramesDelta: Math.max(0, Math.round(runtime.overloadFramesDelta)),
    runtimeSampleCount: runtime.sampleCount,
    warnings,
  };
}

function finiteSamples(samples: VolumeApertureCalibrationSample[]): VolumeApertureCalibrationSample[] {
  return samples.filter((sample) => [
    sample.minimumFluidFraction,
    sample.penetrationSampleRatio,
    sample.smokeInsideSolidRatio,
    sample.divergenceInterfaceLInf,
  ].every(Number.isFinite));
}

function best(values: number[]): number {
  const finiteValues = values.filter(Number.isFinite);
  return finiteValues.length > 0 ? Math.min(...finiteValues) : 0;
}

function normalizedRatio(value: number, reference: number, absoluteFloor: number): number {
  const denominator = Math.max(Math.abs(reference), absoluteFloor);
  return Math.max(0, finite(value) / denominator);
}

export function recommendMinimumFluidFraction(
  inputSamples: VolumeApertureCalibrationSample[],
): { value: number | null; reason: string; strategy: string } {
  const samples = finiteSamples(inputSamples);
  if (samples.length === 0) {
    return {
      value: null,
      reason: 'Aucun échantillon fini ne permet une recommandation.',
      strategy: 'none',
    };
  }
  const bestPenetration = best(samples.map((sample) => sample.penetrationSampleRatio));
  const bestSmoke = best(samples.map((sample) => sample.smokeInsideSolidRatio));
  const bestDivergence = best(samples.map((sample) => sample.divergenceInterfaceLInf));
  const admissible = samples.filter((sample) => (
    sample.penetrationSampleRatio <= bestPenetration + Math.max(0.0025, bestPenetration * 0.25)
    && sample.smokeInsideSolidRatio <= bestSmoke + Math.max(0.001, bestSmoke * 0.25)
    && sample.divergenceInterfaceLInf <= bestDivergence + Math.max(1e-4, bestDivergence * 0.25)
  ));
  if (admissible.length > 0) {
    const selected = admissible.toSorted(
      (left, right) => left.minimumFluidFraction - right.minimumFluidFraction,
    )[0];
    return {
      value: selected.minimumFluidFraction,
      reason: 'Plus petit clamp restant dans une tolérance de 25 % des meilleurs résultats de pénétration, fumée interne et divergence.',
      strategy: 'lowest-admissible-within-25-percent-v1',
    };
  }

  const ranked = samples.map((sample) => {
    const score = Math.max(
      normalizedRatio(sample.penetrationSampleRatio, bestPenetration, 0.0025),
      normalizedRatio(sample.smokeInsideSolidRatio, bestSmoke, 0.001),
      normalizedRatio(sample.divergenceInterfaceLInf, bestDivergence, 1e-4),
    ) + sample.minimumFluidFraction * 0.05;
    return { sample, score };
  }).sort((left, right) => left.score - right.score
    || left.sample.minimumFluidFraction - right.sample.minimumFluidFraction);
  return {
    value: ranked[0].sample.minimumFluidFraction,
    reason: 'Aucun clamp n’était simultanément proche des trois meilleurs indicateurs ; sélection minimax avec une faible pénalité de sur-stabilisation.',
    strategy: 'minimax-normalized-v1',
  };
}

export function createVolumeApertureCalibrationReport({
  quality,
  fixture,
  options,
  startedAt,
  finishedAt,
  samples,
  finalMetrics,
  controls,
  restoration,
  errors = [],
}: {
  quality: VolumeQuality;
  fixture: VolumeBrowserBaselineFixture;
  options: VolumeApertureCalibrationOptions;
  startedAt: string;
  finishedAt: string;
  samples: VolumeApertureCalibrationSample[];
  finalMetrics: VolumeMetrics;
  controls: VolumeControls;
  restoration: VolumeApertureCalibrationReport['restoration'];
  errors?: string[];
}): VolumeApertureCalibrationReport {
  const recommendation = recommendMinimumFluidFraction(samples);
  const warnings = samples.flatMap((sample) => sample.warnings.map(
    (warning) => `${(sample.minimumFluidFraction * 100).toFixed(0)} % : ${warning}`,
  ));
  if (samples.length !== options.minimumFluidFractions.length) {
    warnings.push(`${samples.length}/${options.minimumFluidFractions.length} seuil(s) ont produit un échantillon.`);
  }
  return {
    schemaVersion: VOLUME_APERTURE_CALIBRATION_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    startedAt,
    finishedAt,
    applicationVersion: FLAME_LAB_VERSION,
    quality,
    fixture,
    options,
    environment: captureVolumeBrowserEnvironment(finalMetrics),
    context: createVolumeApertureCalibrationContext(controls, finalMetrics),
    samples,
    recommendedMinimumFluidFraction: recommendation.value,
    recommendationStrategy: recommendation.strategy,
    recommendationReason: recommendation.reason,
    restoration,
    warnings,
    errors: [...errors],
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      thresholdsAreProvisional: true,
      recommendationIsHeuristic: true,
      collisionFluxIsSampledEstimate: true,
      exactGeometricCutCells: false,
      physicalCombustion: false,
    },
  };
}
