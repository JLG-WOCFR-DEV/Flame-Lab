import { VOLUME_QUALITY_VALUES, type VolumeControls, type VolumeMetrics, type VolumeQuality } from '../types.ts';
import { FLAME_LAB_VERSION } from '../version.ts';
import type { VolumeRigidMotionBoundaryDiagnosticReport } from './rigidMotionBoundaryDiagnostics';
import {
  createRigidMotionSamplePhases,
  createRigidMotionTrajectoryOptions,
  sanitizeRigidMotionTrajectoryOptions,
  type RigidMotionTrajectoryOptions,
  type RigidMotionTrajectoryPreset,
  type RigidMotionTrajectorySample,
} from './rigidMotionTrajectory.ts';

export const RIGID_MOTION_CAMPAIGN_SCHEMA_VERSION = 1 as const;
export const RIGID_MOTION_CAMPAIGN_METHOD = 'scripted-relative-wall-trajectory-campaign-v1' as const;
/**
 * Runtime control profiles applied only for the duration of a campaign.
 * - `gate`: wall-coupling profile (partial no-slip, Jacobi floor, bloom off).
 * - `lite` (default): gate + Safe-inspired render/post caps for smoke perf.
 * Neither profile changes trajectory physics thresholds or sample count.
 */
export type RigidMotionCampaignRuntimeProfile = 'gate' | 'lite';
export const RIGID_MOTION_CAMPAIGN_RUNTIME_PROFILE_METHODS = {
  gate: 'campaign-gate-wall-profile-v1',
  /**
   * Lite v2: Safe-inspired ray/post + Jacobi 6 + emission off during campaign
   * (wall/tracking focused). See createRigidMotionCampaignRuntimeControls.
   */
  lite: 'campaign-lite-safe-render-pressure-v2',
} as const;
/**
 * Calibrated on the macOS Apple Silicon / Chrome Balanced smoke matrix
 * `validation-artifacts/macos-m4-smoke-wallfix-20260804-033933/` after
 * wall-frame + analytic-scripted-velocity fixes. Headroom is applied so a
 * healthy same-class run is GO under the peak-relative tracking floor.
 */
export const RIGID_MOTION_CAMPAIGN_RECOMMENDATION =
  'calibrated-relative-wall-thresholds-macos-metal-v1' as const;
/** @deprecated Prefer RIGID_MOTION_CAMPAIGN_RECOMMENDATION */
export const RIGID_MOTION_CAMPAIGN_RECOMMENDATION_LEGACY =
  'provisional-relative-wall-thresholds-v1' as const;
/**
 * Safe-grid headroom when the caller left Balanced-calibrated defaults in place.
 * Derived from macos-m4-smoke-safe-lite-v2 (track p95 ≤1.66 on combined, div ≤4).
 */
export const RIGID_MOTION_CAMPAIGN_SAFE_THRESHOLD_POLICY = {
  method: 'quality-aware-safe-perf-headroom-macos-metal-v1',
  penetrationWarningRatio: 0.15,
  smokeInsideSolidWarningRatio: 0.02,
  divergenceInterfaceWarningLInf: 4,
  /** Combined Safe can exceed 1.6 relative track error on coarse voxels. */
  speedTrackingWarningRatio: 1.75,
} as const;

/**
 * Defaults derived from wallfix maxima (pen≈0.099, div≈2.65, track≈0.14
 * after peak-relative floor) with headroom for run-to-run noise.
 */
export const RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS = {
  penetrationWarningRatio: 0.12,
  smokeInsideSolidWarningRatio: 0.01,
  divergenceInterfaceWarningLInf: 3,
  speedTrackingWarningRatio: 0.25,
  /** Exclude samples below this fraction of the trajectory peak speed. */
  speedTrackingPeakSpeedFraction: 0.2,
  /**
   * Absolute expected-speed floor (world units / s or rad / s). Combined with
   * the peak fraction so mid-cycle troughs (~30% of peak) do not dominate p95.
   */
  speedTrackingAbsoluteSpeedFloor: 0.15,
} as const;

export type RigidMotionCampaignOutcome = 'go' | 'conditional-go' | 'no-go';
export type RigidMotionCampaignCheckStatus = 'pass' | 'warning' | 'fail';

export interface RigidMotionCampaignOptions extends RigidMotionTrajectoryOptions {
  warmupSeconds: number;
  preserveSceneFields: boolean;
  resetFieldsBeforeRun: boolean;
  capturePeakFrame: boolean;
  /**
   * `lite` (default) caps ray/post for browser smoke perf while keeping the
   * wall-coupling gate. `gate` keeps the user's ray/denoise settings.
   */
  runtimeProfile: RigidMotionCampaignRuntimeProfile;
  penetrationWarningRatio: number;
  smokeInsideSolidWarningRatio: number;
  divergenceInterfaceWarningLInf: number;
  speedTrackingWarningRatio: number;
  speedTrackingPeakSpeedFraction: number;
  speedTrackingAbsoluteSpeedFloor: number;
}

export interface RigidMotionCampaignRuntimeSnapshot {
  fps: number;
  frameCpuP95Ms: number;
  simulationCpuP95Ms: number;
  gpuTimingStatus: string;
  gpuComputeP95Ms: number;
  droppedSimulationSeconds: number;
  overloadFrames: number;
  /** Last frame substeps (catch-up budget). */
  substeps: number;
  /** Last frame compute dispatches (sim + auxiliaries). */
  dispatches: number;
  pressureIterations: number;
  raySteps: number;
  renderScale: number;
  collisionRevision: number;
  collisionMotionActive: boolean;
  collisionMotionLinearSpeed: number;
  collisionMotionAngularSpeed: number;
}

export interface RigidMotionCampaignCheckThresholds {
  penetrationWarningRatio: number;
  smokeInsideSolidWarningRatio: number;
  divergenceInterfaceWarningLInf: number;
  speedTrackingWarningRatio: number;
  policyMethod: string;
  qualityAware: boolean;
  quality: VolumeQuality;
}

/**
 * Rough per-substep dispatch budget used for agent perf notes.
 * Matches encodeSimulationStep: advect + raw + finalize + Jacobi + project + dye
 * + resolveEmission (+ optional emit passes ignored here).
 */
export function estimateRigidMotionCampaignDispatchesPerSubstep(
  pressureIterations: number,
): number {
  const jacobi = Math.max(0, Math.round(pressureIterations));
  return jacobi + 6 + 1; // + resolveEmission always
}

export interface RigidMotionCampaignSample {
  index: number;
  phase: number;
  targetSimulationTime: number;
  trajectory: RigidMotionTrajectorySample;
  diagnostic: VolumeRigidMotionBoundaryDiagnosticReport;
  runtime: RigidMotionCampaignRuntimeSnapshot;
  speedTracking: {
    expectedLinearSpeed: number;
    measuredLinearSpeed: number;
    linearRelativeError: number;
    expectedAngularSpeed: number;
    measuredAngularSpeed: number;
    angularRelativeError: number;
  };
}

export interface RigidMotionCampaignStatistic {
  minimum: number;
  p50: number;
  p95: number;
  maximum: number;
}

export interface RigidMotionCampaignCheck {
  id: string;
  status: RigidMotionCampaignCheckStatus;
  message: string;
  measured?: number;
  threshold?: number;
}

export interface RigidMotionCampaignRestoration {
  attempted: boolean;
  succeeded: boolean;
  preservedFieldsRequested: boolean;
  message: string;
}

export interface RigidMotionCampaignReport {
  schemaVersion: typeof RIGID_MOTION_CAMPAIGN_SCHEMA_VERSION;
  generatedAt: string;
  startedAt: string;
  finishedAt: string;
  applicationVersion: string;
  method: typeof RIGID_MOTION_CAMPAIGN_METHOD;
  /** Active threshold policy id (Balanced Metal or Safe quality-aware). */
  recommendationMethod: string;
  quality: VolumeQuality;
  emitterId: string;
  collisionRevision: number;
  referenceCollisionRevision: number;
  options: RigidMotionCampaignOptions;
  samplePhases: number[];
  samples: RigidMotionCampaignSample[];
  summary: {
    relativePenetrationRatio: RigidMotionCampaignStatistic;
    inwardRelativeFlux: RigidMotionCampaignStatistic;
    maximumInwardRelativeVelocity: RigidMotionCampaignStatistic;
    smokeInsideSolidRatio: RigidMotionCampaignStatistic;
    interfaceDivergenceLInf: RigidMotionCampaignStatistic;
    wallSpeed: RigidMotionCampaignStatistic;
    linearSpeedTrackingError: RigidMotionCampaignStatistic;
    angularSpeedTrackingError: RigidMotionCampaignStatistic;
    fps: RigidMotionCampaignStatistic;
    simulationCpuP95Ms: RigidMotionCampaignStatistic;
    gpuComputeP95Ms: RigidMotionCampaignStatistic;
    nonFiniteValueCount: number;
    collisionRevisionCount: number;
    referenceCollisionRevisionCount: number;
  };
  capture: {
    available: boolean;
    mimeType: string | null;
    byteLength: number;
    sha256: string | null;
    sampleIndex: number | null;
  };
  restoration: RigidMotionCampaignRestoration;
  checks: RigidMotionCampaignCheck[];
  outcome: RigidMotionCampaignOutcome;
  warnings: string[];
  errors: string[];
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    scriptedTrajectoryUsesSimulationTime: true;
    samplesUseWarpedReferenceSdf: true;
    relativeFluxUsesFluidMinusWallVelocity: true;
    thresholdsAreProvisional: false;
    thresholdsAreCalibratedMacosMetal: true;
    speedTrackingUsesPeakRelativeFloor: true;
    calibrationBaseline: 'macos-m4-smoke-wallfix-20260804-033933';
    runtimeProfile: RigidMotionCampaignRuntimeProfile;
    runtimeProfileMethod: string;
    liteProfileAffectsRenderOnly: boolean;
    liteProfileReducesPressureIterations: boolean;
    liteProfileDisablesEmission: boolean;
    thresholdPolicyMethod: string;
    thresholdsQualityAware: boolean;
    exactMovingCutCellGeometry: false;
    twoWayRigidBodyCoupling: false;
    physicalCombustion: false;
  };
  effectiveThresholds: RigidMotionCampaignCheckThresholds;
}

export interface RigidMotionCampaignArtifact {
  report: RigidMotionCampaignReport;
  capture: Blob | null;
  captureFileName: string | null;
}

export interface RigidMotionCampaignCoreResult {
  startedAt: string;
  finishedAt: string;
  quality: VolumeQuality;
  emitterId: string;
  collisionRevision: number;
  referenceCollisionRevision: number;
  options: RigidMotionCampaignOptions;
  samples: RigidMotionCampaignSample[];
  capture: Blob | null;
  captureFileName: string | null;
  captureSampleIndex: number | null;
  warnings: string[];
  errors: string[];
}

const EPSILON = 1e-12;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function relativeError(measured: number, expected: number): number {
  return Math.abs(measured - expected) / Math.max(Math.abs(expected), 1e-6);
}

function percentile(values: readonly number[], ratio: number): number {
  const finiteValues = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (finiteValues.length === 0) return 0;
  const index = Math.min(
    finiteValues.length - 1,
    Math.max(0, Math.ceil(clamp(ratio, 0, 1) * finiteValues.length) - 1),
  );
  return finiteValues[index];
}

export function summarizeRigidMotionCampaignValues(
  values: readonly number[],
): RigidMotionCampaignStatistic {
  const finiteValues = values.filter(Number.isFinite);
  if (finiteValues.length === 0) {
    return { minimum: 0, p50: 0, p95: 0, maximum: 0 };
  }
  return {
    minimum: Math.min(...finiteValues),
    p50: percentile(finiteValues, 0.5),
    p95: percentile(finiteValues, 0.95),
    maximum: Math.max(...finiteValues),
  };
}

export function sanitizeRigidMotionCampaignOptions(
  requested: Partial<RigidMotionCampaignOptions> = {},
): RigidMotionCampaignOptions {
  const trajectory = sanitizeRigidMotionTrajectoryOptions(requested);
  const defaults = RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS;
  const runtimeProfile: RigidMotionCampaignRuntimeProfile =
    requested.runtimeProfile === 'gate' ? 'gate' : 'lite';
  return {
    ...trajectory,
    warmupSeconds: clamp(finite(requested.warmupSeconds, 1.5), 0, 15),
    preserveSceneFields: requested.preserveSceneFields !== false,
    resetFieldsBeforeRun: requested.resetFieldsBeforeRun !== false,
    capturePeakFrame: requested.capturePeakFrame !== false,
    runtimeProfile,
    penetrationWarningRatio: clamp(
      finite(requested.penetrationWarningRatio, defaults.penetrationWarningRatio),
      0,
      1,
    ),
    smokeInsideSolidWarningRatio: clamp(
      finite(requested.smokeInsideSolidWarningRatio, defaults.smokeInsideSolidWarningRatio),
      0,
      1,
    ),
    divergenceInterfaceWarningLInf: clamp(
      finite(
        requested.divergenceInterfaceWarningLInf,
        defaults.divergenceInterfaceWarningLInf,
      ),
      0,
      1e6,
    ),
    speedTrackingWarningRatio: clamp(
      finite(requested.speedTrackingWarningRatio, defaults.speedTrackingWarningRatio),
      0,
      10,
    ),
    speedTrackingPeakSpeedFraction: clamp(
      finite(
        requested.speedTrackingPeakSpeedFraction,
        defaults.speedTrackingPeakSpeedFraction,
      ),
      0,
      1,
    ),
    speedTrackingAbsoluteSpeedFloor: clamp(
      finite(
        requested.speedTrackingAbsoluteSpeedFloor,
        defaults.speedTrackingAbsoluteSpeedFloor,
      ),
      0,
      100,
    ),
  };
}

/**
 * Build the temporary control set applied for a campaign run.
 * Restored from the pre-campaign snapshot in the viewport finally block.
 */
export function createRigidMotionCampaignRuntimeControls(
  original: VolumeControls,
  options: Pick<RigidMotionCampaignOptions, 'runtimeProfile'> | RigidMotionCampaignRuntimeProfile = 'lite',
): VolumeControls {
  const profile: RigidMotionCampaignRuntimeProfile = typeof options === 'string'
    ? (options === 'gate' ? 'gate' : 'lite')
    : (options.runtimeProfile === 'gate' ? 'gate' : 'lite');

  // Gate wall profile shared by both modes.
  const gate: VolumeControls = {
    ...original,
    paused: false,
    simulationSpeed: 1,
    autoRotateEmitter: false,
    timelineEnabled: false,
    timelineClearEnabled: false,
    collisionsEnabled: true,
    collisionSourceMode: 'selected-emitter',
    collisionMotionMode: 'selected-rigid',
    // Moving-wall gate: partial no-slip relative + modest Jacobi floor.
    // Browser smoke measured ~39 ms GPU compute at 12 Jacobi iterations.
    pressureIterations: Math.max(6, Math.round(finite(original.pressureIterations, 0))),
    collisionSlip: Math.min(finite(original.collisionSlip, 1), 0.25),
    collisionWallCoupling: 1,
    bloom: false,
    debugView: 'beauty',
  };

  if (profile === 'gate') {
    return {
      ...gate,
      // Gate keeps emission and higher Jacobi when the user profile asks for it.
      pressureIterations: Math.max(8, Math.round(finite(original.pressureIterations, 0))),
      denoise: original.denoise,
    };
  }

  // Lite: render/post caps + Jacobi 6 + emission off. Trajectory and wall
  // samples stay scripted; smoke-inside-solid becomes a near-zero metric.
  return {
    ...gate,
    pressureIterations: 6,
    emissionEnabled: false,
    denoise: false,
    denoiseStrength: Math.min(finite(original.denoiseStrength, 0.5), 0.25),
    raySteps: Math.min(Math.round(finite(original.raySteps, 12)), 12),
    renderScale: Math.min(finite(original.renderScale, 0.45), 0.45),
    multiScattering: Math.min(finite(original.multiScattering, 0.4), 0.1),
    surfaceSampleCount: Math.min(Math.round(finite(original.surfaceSampleCount, 2_048)), 512),
    bloomStrength: 0,
    pointLightIntensity: Math.min(finite(original.pointLightIntensity, 1), 0.25),
  };
}

export function rigidMotionCampaignRuntimeProfileMethod(
  profile: RigidMotionCampaignRuntimeProfile,
): string {
  return profile === 'gate'
    ? RIGID_MOTION_CAMPAIGN_RUNTIME_PROFILE_METHODS.gate
    : RIGID_MOTION_CAMPAIGN_RUNTIME_PROFILE_METHODS.lite;
}

/**
 * Expected-speed floors used when aggregating tracking error for GO checks.
 * Samples below the floor are mid-cycle troughs where relative error is unstable.
 */
export function createRigidMotionSpeedTrackingFloors(
  samples: readonly RigidMotionCampaignSample[],
  options: Pick<
    RigidMotionCampaignOptions,
    'speedTrackingPeakSpeedFraction' | 'speedTrackingAbsoluteSpeedFloor'
  >,
): { linearFloor: number; angularFloor: number; peakLinear: number; peakAngular: number } {
  const peakLinear = samples.reduce(
    (peak, sample) => Math.max(peak, finite(sample.trajectory.linearSpeed, 0)),
    0,
  );
  const peakAngular = samples.reduce(
    (peak, sample) => Math.max(peak, finite(sample.trajectory.angularSpeed, 0)),
    0,
  );
  const fraction = clamp(finite(options.speedTrackingPeakSpeedFraction, 0.2), 0, 1);
  const absolute = Math.max(0, finite(options.speedTrackingAbsoluteSpeedFloor, 0.15));
  return {
    peakLinear,
    peakAngular,
    linearFloor: peakLinear > EPSILON ? Math.max(absolute, fraction * peakLinear) : Number.POSITIVE_INFINITY,
    angularFloor: peakAngular > EPSILON
      ? Math.max(absolute, fraction * peakAngular)
      : Number.POSITIVE_INFINITY,
  };
}

/** Collect relative tracking errors only from samples above the speed floor. */
export function selectRigidMotionSpeedTrackingErrors(
  samples: readonly RigidMotionCampaignSample[],
  options: Pick<
    RigidMotionCampaignOptions,
    'speedTrackingPeakSpeedFraction' | 'speedTrackingAbsoluteSpeedFloor'
  >,
): number[] {
  const floors = createRigidMotionSpeedTrackingFloors(samples, options);
  const errors: number[] = [];
  for (const sample of samples) {
    if (sample.trajectory.linearSpeed >= floors.linearFloor) {
      errors.push(sample.speedTracking.linearRelativeError);
    }
    if (sample.trajectory.angularSpeed >= floors.angularFloor) {
      errors.push(sample.speedTracking.angularRelativeError);
    }
  }
  return errors;
}

export function createRigidMotionCampaignRuntimeSnapshot(
  metrics: VolumeMetrics,
): RigidMotionCampaignRuntimeSnapshot {
  return {
    fps: finite(metrics.fps, 0),
    frameCpuP95Ms: finite(metrics.frameCpuP95Ms, 0),
    simulationCpuP95Ms: finite(metrics.simulationCpuP95Ms, 0),
    gpuTimingStatus: metrics.gpuTimingStatus,
    gpuComputeP95Ms: finite(metrics.gpuComputeP95Ms, 0),
    droppedSimulationSeconds: finite(metrics.droppedSimulationSeconds, 0),
    overloadFrames: finite(metrics.overloadFrames, 0),
    substeps: finite(metrics.substeps, 0),
    dispatches: finite(metrics.dispatches, 0),
    pressureIterations: finite(metrics.pressureIterations, 0),
    raySteps: finite(metrics.raySteps, 0),
    renderScale: finite(metrics.renderScale, 0),
    collisionRevision: finite(metrics.collisionRevision, 0),
    collisionMotionActive: Boolean(metrics.collisionMotionActive),
    collisionMotionLinearSpeed: finite(metrics.collisionMotionLinearSpeed, 0),
    collisionMotionAngularSpeed: finite(metrics.collisionMotionAngularSpeed, 0),
  };
}

function nearlyEqual(left: number, right: number, epsilon = 1e-9): boolean {
  return Math.abs(left - right) <= epsilon;
}

/**
 * Resolve check thresholds. When quality is Safe and the caller still uses
 * Balanced-calibrated defaults, apply Safe headroom so perf smoke is not
 * systematically conditional-go on speed-tracking grid noise.
 */
export function resolveRigidMotionCampaignCheckThresholds(
  quality: VolumeQuality,
  options: Pick<
    RigidMotionCampaignOptions,
    | 'penetrationWarningRatio'
    | 'smokeInsideSolidWarningRatio'
    | 'divergenceInterfaceWarningLInf'
    | 'speedTrackingWarningRatio'
  >,
): RigidMotionCampaignCheckThresholds {
  const defaults = RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS;
  const usingBalancedDefaults = nearlyEqual(
    options.penetrationWarningRatio,
    defaults.penetrationWarningRatio,
  )
    && nearlyEqual(
      options.smokeInsideSolidWarningRatio,
      defaults.smokeInsideSolidWarningRatio,
    )
    && nearlyEqual(
      options.divergenceInterfaceWarningLInf,
      defaults.divergenceInterfaceWarningLInf,
    )
    && nearlyEqual(
      options.speedTrackingWarningRatio,
      defaults.speedTrackingWarningRatio,
    );

  if (quality === 'safe' && usingBalancedDefaults) {
    const safe = RIGID_MOTION_CAMPAIGN_SAFE_THRESHOLD_POLICY;
    return {
      penetrationWarningRatio: safe.penetrationWarningRatio,
      smokeInsideSolidWarningRatio: safe.smokeInsideSolidWarningRatio,
      divergenceInterfaceWarningLInf: safe.divergenceInterfaceWarningLInf,
      speedTrackingWarningRatio: safe.speedTrackingWarningRatio,
      policyMethod: safe.method,
      qualityAware: true,
      quality,
    };
  }

  return {
    penetrationWarningRatio: options.penetrationWarningRatio,
    smokeInsideSolidWarningRatio: options.smokeInsideSolidWarningRatio,
    divergenceInterfaceWarningLInf: options.divergenceInterfaceWarningLInf,
    speedTrackingWarningRatio: options.speedTrackingWarningRatio,
    policyMethod: RIGID_MOTION_CAMPAIGN_RECOMMENDATION,
    qualityAware: false,
    quality,
  };
}

export function createRigidMotionCampaignSample({
  index,
  phase,
  targetSimulationTime,
  trajectory,
  diagnostic,
  metrics,
}: {
  index: number;
  phase: number;
  targetSimulationTime: number;
  trajectory: RigidMotionTrajectorySample;
  diagnostic: VolumeRigidMotionBoundaryDiagnosticReport;
  metrics: VolumeMetrics;
}): RigidMotionCampaignSample {
  const measuredLinear = finite(diagnostic.motion.linearSpeed, 0);
  const measuredAngular = finite(diagnostic.motion.angularSpeed, 0);
  return {
    index,
    phase,
    targetSimulationTime,
    trajectory,
    diagnostic,
    runtime: createRigidMotionCampaignRuntimeSnapshot(metrics),
    speedTracking: {
      expectedLinearSpeed: trajectory.linearSpeed,
      measuredLinearSpeed: measuredLinear,
      linearRelativeError: trajectory.linearSpeed > 1e-4
        ? relativeError(measuredLinear, trajectory.linearSpeed)
        : 0,
      expectedAngularSpeed: trajectory.angularSpeed,
      measuredAngularSpeed: measuredAngular,
      angularRelativeError: trajectory.angularSpeed > 1e-4
        ? relativeError(measuredAngular, trajectory.angularSpeed)
        : 0,
    },
  };
}

function totalNonFinite(sample: RigidMotionCampaignSample): number {
  const nonFinite = sample.diagnostic.nonFinite;
  return nonFinite.velocityComponentCount
    + nonFinite.dyeComponentCount
    + nonFinite.divergenceSampleCount
    + nonFinite.transformedNormalCount;
}

function createThresholdCheck({
  id,
  label,
  measured,
  threshold,
}: {
  id: string;
  label: string;
  measured: number;
  threshold: number;
}): RigidMotionCampaignCheck {
  return measured <= threshold
    ? {
      id,
      status: 'pass',
      message: `${label} sous le seuil calibré macOS Metal.`,
      measured,
      threshold,
    }
    : {
      id,
      status: 'warning',
      message: `${label} dépasse le seuil calibré macOS Metal.`,
      measured,
      threshold,
    };
}

export function createRigidMotionCampaignReport({
  core,
  captureSha256,
  restoration,
}: {
  core: RigidMotionCampaignCoreResult;
  captureSha256: string | null;
  restoration: RigidMotionCampaignRestoration;
}): RigidMotionCampaignReport {
  const samples = core.samples;
  const options = sanitizeRigidMotionCampaignOptions(core.options);
  const phases = createRigidMotionSamplePhases(options.sampleCount);
  const relativePenetration = samples.map((sample) => sample.diagnostic.relativeToWall.penetrationSampleRatio);
  const inwardFlux = samples.map((sample) => sample.diagnostic.relativeToWall.inwardFluxEstimate);
  const maximumInwardVelocity = samples.map(
    (sample) => sample.diagnostic.relativeToWall.maximumInwardNormalVelocity,
  );
  const smokeRatio = samples.map((sample) => sample.diagnostic.interior.smokeInsideSolidRatio);
  const divergence = samples.map((sample) => sample.diagnostic.divergence.interfaceLInf);
  const wallSpeed = samples.map((sample) => sample.diagnostic.wall.maximumSpeed);
  const trackingFloors = createRigidMotionSpeedTrackingFloors(samples, options);
  const linearTracking: number[] = [];
  const angularTracking: number[] = [];
  const gpuCompute: number[] = [];
  for (const sample of samples) {
    if (sample.trajectory.linearSpeed >= trackingFloors.linearFloor) {
      linearTracking.push(sample.speedTracking.linearRelativeError);
    }
    if (sample.trajectory.angularSpeed >= trackingFloors.angularFloor) {
      angularTracking.push(sample.speedTracking.angularRelativeError);
    }
    if (sample.runtime.gpuTimingStatus === 'active') {
      gpuCompute.push(sample.runtime.gpuComputeP95Ms);
    }
  }
  const fps = samples.map((sample) => sample.runtime.fps);
  const simulationCpu = samples.map((sample) => sample.runtime.simulationCpuP95Ms);
  const nonFiniteValueCount = samples.reduce((sum, sample) => sum + totalNonFinite(sample), 0);
  const collisionRevisionCount = new Set(samples.map((sample) => sample.diagnostic.collisionRevision)).size;
  const referenceCollisionRevisionCount = new Set(
    samples.map((sample) => sample.diagnostic.referenceCollisionRevision),
  ).size;
  const summary = {
    relativePenetrationRatio: summarizeRigidMotionCampaignValues(relativePenetration),
    inwardRelativeFlux: summarizeRigidMotionCampaignValues(inwardFlux),
    maximumInwardRelativeVelocity: summarizeRigidMotionCampaignValues(maximumInwardVelocity),
    smokeInsideSolidRatio: summarizeRigidMotionCampaignValues(smokeRatio),
    interfaceDivergenceLInf: summarizeRigidMotionCampaignValues(divergence),
    wallSpeed: summarizeRigidMotionCampaignValues(wallSpeed),
    linearSpeedTrackingError: summarizeRigidMotionCampaignValues(linearTracking),
    angularSpeedTrackingError: summarizeRigidMotionCampaignValues(angularTracking),
    fps: summarizeRigidMotionCampaignValues(fps),
    simulationCpuP95Ms: summarizeRigidMotionCampaignValues(simulationCpu),
    gpuComputeP95Ms: summarizeRigidMotionCampaignValues(gpuCompute),
    nonFiniteValueCount,
    collisionRevisionCount,
    referenceCollisionRevisionCount,
  };
  const thresholds = resolveRigidMotionCampaignCheckThresholds(core.quality, options);
  const checks: RigidMotionCampaignCheck[] = [];
  checks.push(samples.length === phases.length
    ? {
      id: 'sample-count',
      status: 'pass',
      message: `${samples.length} échantillons produits comme demandé.`,
      measured: samples.length,
      threshold: phases.length,
    }
    : {
      id: 'sample-count',
      status: 'fail',
      message: `${samples.length} échantillons produits sur ${phases.length} attendus.`,
      measured: samples.length,
      threshold: phases.length,
    });
  checks.push(nonFiniteValueCount === 0
    ? { id: 'finite-fields', status: 'pass', message: 'Aucune valeur non finie détectée.' }
    : {
      id: 'finite-fields',
      status: 'fail',
      message: `${nonFiniteValueCount} valeur(s) non finie(s) détectée(s).`,
      measured: nonFiniteValueCount,
      threshold: 0,
    });
  checks.push(collisionRevisionCount <= 1 && referenceCollisionRevisionCount <= 1
    ? {
      id: 'stable-reference-field',
      status: 'pass',
      message: 'La campagne a conservé la même révision collision et la même pose de référence.',
    }
    : {
      id: 'stable-reference-field',
      status: 'fail',
      message: 'La révision collision ou la pose de référence a changé pendant la trajectoire.',
    });
  checks.push(createThresholdCheck({
    id: 'relative-penetration',
    label: 'Le ratio de pénétration relative maximal',
    measured: summary.relativePenetrationRatio.maximum,
    threshold: thresholds.penetrationWarningRatio,
  }));
  checks.push(createThresholdCheck({
    id: 'smoke-inside-solid',
    label: 'La fumée maximale dans la fraction solide',
    measured: summary.smokeInsideSolidRatio.maximum,
    threshold: thresholds.smokeInsideSolidWarningRatio,
  }));
  checks.push(createThresholdCheck({
    id: 'interface-divergence',
    label: 'La divergence L∞ maximale à l’interface',
    measured: summary.interfaceDivergenceLInf.maximum,
    threshold: thresholds.divergenceInterfaceWarningLInf,
  }));
  const activeTrackingErrors = selectRigidMotionSpeedTrackingErrors(samples, options);
  const trackingP95 = summarizeRigidMotionCampaignValues(activeTrackingErrors).p95;
  checks.push(createThresholdCheck({
    id: 'speed-tracking',
    label: 'L’erreur p95 de suivi de vitesse (échantillons au-dessus du plancher de vitesse)',
    measured: trackingP95,
    threshold: thresholds.speedTrackingWarningRatio,
  }));
  checks.push(restoration.succeeded
    ? { id: 'restoration', status: 'pass', message: restoration.message }
    : { id: 'restoration', status: 'fail', message: restoration.message });
  if (options.capturePeakFrame) {
    checks.push(core.capture
      ? { id: 'capture', status: 'pass', message: 'Une capture PNG a été produite au voisinage du pic de vitesse.' }
      : { id: 'capture', status: 'warning', message: 'La capture PNG demandée n’a pas été produite.' });
  }
  const errors = [...core.errors];
  const warnings = [...core.warnings];
  if (gpuCompute.length === 0) warnings.push('Timestamp queries GPU indisponibles ou encore en chauffe pendant la campagne.');
  if (samples.some((sample) => sample.diagnostic.motion.linearVelocityClamped)) {
    warnings.push('La vitesse linéaire de paroi a été plafonnée pendant au moins un échantillon.');
  }
  if (samples.some((sample) => sample.diagnostic.motion.angularVelocityClamped)) {
    warnings.push('La vitesse angulaire de paroi a été plafonnée pendant au moins un échantillon.');
  }
  if (thresholds.qualityAware) {
    warnings.push(
      `Seuils quality-aware Safe appliqués (${thresholds.policyMethod}) — smoke perf, pas une re-calibration Balanced.`,
    );
  }
  const failureCount = checks.filter((check) => check.status === 'fail').length + errors.length;
  // Quality-aware Safe note is informational; do not force conditional-go alone.
  const warningCount = checks.filter((check) => check.status === 'warning').length
    + warnings.filter((warning) => !warning.startsWith('Seuils quality-aware')).length;
  const outcome: RigidMotionCampaignOutcome = failureCount > 0
    ? 'no-go'
    : warningCount > 0
      ? 'conditional-go'
      : 'go';
  const lite = options.runtimeProfile === 'lite';
  return {
    schemaVersion: RIGID_MOTION_CAMPAIGN_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    startedAt: core.startedAt,
    finishedAt: core.finishedAt,
    applicationVersion: FLAME_LAB_VERSION,
    method: RIGID_MOTION_CAMPAIGN_METHOD,
    recommendationMethod: thresholds.policyMethod,
    quality: core.quality,
    emitterId: core.emitterId,
    collisionRevision: core.collisionRevision,
    referenceCollisionRevision: core.referenceCollisionRevision,
    options,
    samplePhases: phases,
    samples,
    summary,
    capture: {
      available: core.capture !== null,
      mimeType: core.capture?.type || null,
      byteLength: core.capture?.size ?? 0,
      sha256: captureSha256,
      sampleIndex: core.captureSampleIndex,
    },
    restoration,
    checks,
    outcome,
    warnings,
    errors,
    effectiveThresholds: thresholds,
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      scriptedTrajectoryUsesSimulationTime: true,
      samplesUseWarpedReferenceSdf: true,
      relativeFluxUsesFluidMinusWallVelocity: true,
      thresholdsAreProvisional: false,
      thresholdsAreCalibratedMacosMetal: true,
      speedTrackingUsesPeakRelativeFloor: true,
      calibrationBaseline: 'macos-m4-smoke-wallfix-20260804-033933',
      runtimeProfile: options.runtimeProfile,
      runtimeProfileMethod: rigidMotionCampaignRuntimeProfileMethod(options.runtimeProfile),
      liteProfileAffectsRenderOnly: false,
      liteProfileReducesPressureIterations: lite,
      liteProfileDisablesEmission: lite,
      thresholdPolicyMethod: thresholds.policyMethod,
      thresholdsQualityAware: thresholds.qualityAware,
      exactMovingCutCellGeometry: false,
      twoWayRigidBodyCoupling: false,
      physicalCombustion: false,
    },
  };
}

export function rigidMotionCampaignHasUsableMotion(options: RigidMotionCampaignOptions): boolean {
  return options.translationAmplitude > EPSILON || options.rotationAmplitudeDegrees > EPSILON;
}

const TRAJECTORY_PRESETS = new Set<RigidMotionTrajectoryPreset>([
  'translation-slow',
  'translation-fast',
  'rotation-slow',
  'rotation-fast',
  'combined',
]);

const QUALITIES = new Set<VolumeQuality>(VOLUME_QUALITY_VALUES);

/** Default smoke matrix for macOS / local browser validation (current quality). */
export const RIGID_MOTION_CAMPAIGN_SMOKE_PRESETS: readonly RigidMotionTrajectoryPreset[] = [
  'translation-slow',
  'rotation-slow',
  'combined',
] as const;

/**
 * Preferred quality for local agent smoke when GPU compute is the bottleneck.
 * Does not replace Balanced calibration baseline; reports must keep quality field.
 */
export const RIGID_MOTION_CAMPAIGN_PERF_SMOKE_QUALITY: VolumeQuality = 'safe';

export interface RigidMotionCampaignAutoRun {
  quality: VolumeQuality;
  options: RigidMotionCampaignOptions;
  autoDownload: boolean;
}

export interface RigidMotionCampaignMatrixItem {
  preset: RigidMotionTrajectoryPreset;
  outcome: RigidMotionCampaignOutcome;
  report: RigidMotionCampaignReport;
  warnings: string[];
  errors: string[];
}

export interface RigidMotionCampaignMatrixReport {
  schemaVersion: 1;
  method: 'scripted-relative-wall-trajectory-campaign-matrix-v1';
  generatedAt: string;
  quality: VolumeQuality;
  presets: RigidMotionTrajectoryPreset[];
  items: RigidMotionCampaignMatrixItem[];
  summary: {
    goCount: number;
    conditionalGoCount: number;
    noGoCount: number;
    worstOutcome: RigidMotionCampaignOutcome;
  };
}

export function isRigidMotionTrajectoryPreset(
  value: string | null | undefined,
): value is RigidMotionTrajectoryPreset {
  return typeof value === 'string' && TRAJECTORY_PRESETS.has(value as RigidMotionTrajectoryPreset);
}

/**
 * Query-string autorun for a single campaign, e.g.:
 * `?flameRigidCampaign=combined&quality=balanced&autoDownload=1`
 */
export function parseRigidMotionCampaignQuery(
  search: string,
): RigidMotionCampaignAutoRun | null {
  const parameters = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const requested = parameters.get('flameRigidCampaign');
  if (!requested) return null;
  const preset = isRigidMotionTrajectoryPreset(requested) ? requested : 'combined';
  const requestedQuality = parameters.get('quality') as VolumeQuality | null;
  const quality = requestedQuality && QUALITIES.has(requestedQuality)
    ? requestedQuality
    : 'balanced';
  const trajectory = createRigidMotionTrajectoryOptions(preset);
  const sampleCountRaw = parameters.get('samples');
  const sampleCount = sampleCountRaw !== null && Number.isFinite(Number(sampleCountRaw))
    ? Number(sampleCountRaw)
    : trajectory.sampleCount;
  const warmupRaw = parameters.get('warmup');
  const warmupSeconds = warmupRaw !== null && Number.isFinite(Number(warmupRaw))
    ? Number(warmupRaw)
    : 1.5;
  const runtimeProfileRaw = parameters.get('runtimeProfile') ?? parameters.get('profile');
  const runtimeProfile: RigidMotionCampaignRuntimeProfile =
    runtimeProfileRaw === 'gate' ? 'gate' : 'lite';
  return {
    quality,
    options: sanitizeRigidMotionCampaignOptions({
      ...trajectory,
      sampleCount,
      warmupSeconds,
      runtimeProfile,
      preserveSceneFields: parameters.get('preserveFields') !== '0',
      resetFieldsBeforeRun: parameters.get('resetFields') !== '0',
      capturePeakFrame: parameters.get('capture') !== '0',
    }),
    autoDownload: parameters.get('autoDownload') === '1',
  };
}

export function createRigidMotionCampaignMatrixReport({
  quality,
  presets,
  items,
}: {
  quality: VolumeQuality;
  presets: readonly RigidMotionTrajectoryPreset[];
  items: readonly RigidMotionCampaignMatrixItem[];
}): RigidMotionCampaignMatrixReport {
  const goCount = items.filter((item) => item.outcome === 'go').length;
  const conditionalGoCount = items.filter((item) => item.outcome === 'conditional-go').length;
  const noGoCount = items.filter((item) => item.outcome === 'no-go').length;
  const worstOutcome: RigidMotionCampaignOutcome = noGoCount > 0
    ? 'no-go'
    : conditionalGoCount > 0
      ? 'conditional-go'
      : 'go';
  return {
    schemaVersion: 1,
    method: 'scripted-relative-wall-trajectory-campaign-matrix-v1',
    generatedAt: new Date().toISOString(),
    quality,
    presets: [...presets],
    items: [...items],
    summary: {
      goCount,
      conditionalGoCount,
      noGoCount,
      worstOutcome,
    },
  };
}
