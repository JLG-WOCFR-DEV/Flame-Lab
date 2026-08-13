import assert from 'node:assert/strict';
import {
  createRigidMotionCampaignMatrixReport,
  createRigidMotionCampaignReport,
  createRigidMotionCampaignRuntimeControls,
  createRigidMotionCampaignSample,
  createRigidMotionSpeedTrackingFloors,
  estimateRigidMotionCampaignDispatchesPerSubstep,
  parseRigidMotionCampaignQuery,
  resolveRigidMotionCampaignCheckThresholds,
  RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS,
  RIGID_MOTION_CAMPAIGN_RECOMMENDATION,
  RIGID_MOTION_CAMPAIGN_RUNTIME_PROFILE_METHODS,
  RIGID_MOTION_CAMPAIGN_SAFE_THRESHOLD_POLICY,
  RIGID_MOTION_CAMPAIGN_PERF_SMOKE_QUALITY,
  RIGID_MOTION_CAMPAIGN_SMOKE_PRESETS,
  rigidMotionCampaignHasUsableMotion,
  sanitizeRigidMotionCampaignOptions,
  selectRigidMotionSpeedTrackingErrors,
  summarizeRigidMotionCampaignValues,
} from '../src/volume/rigidMotionValidationCampaign.ts';
import {
  buildAgentDebugHints,
  createAgentDebugSnapshot,
} from '../src/diagnostics/agentDebugSnapshot.ts';
import {
  createEnvironmentSnapshot,
} from '../src/diagnostics/environmentSnapshot.ts';
import {
  analyzeRigidMotionCampaignTracking,
} from '../src/volume/rigidMotionTrackingDiagnostics.ts';
import {
  VOLUME_INTERACTIVE_QUALITY,
  VOLUME_QUALITY_PROFILES,
  VOLUME_VALIDATION_QUALITY,
} from '../src/volume/quality.ts';
import {
  createRigidMotionSamplePhases,
  createRigidMotionTrajectoryOptions,
  evaluateRigidMotionTrajectory,
} from '../src/volume/rigidMotionTrajectory.ts';

const pose = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
  uniformScale: 1,
  center: [0, 0, 0],
};
const baseTransform = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
  scale: [1, 1, 1],
};

function diagnostic({
  linearSpeed = 0,
  angularSpeed = 0,
  penetration = 0.01,
  inwardFlux = 0.001,
  inwardVelocity = 0.01,
  smoke = 0.002,
  divergence = 0.1,
  collisionRevision = 5,
  referenceCollisionRevision = 5,
  nonFinite = 0,
} = {}) {
  const flux = {
    inwardFluxEstimate: inwardFlux,
    outwardFluxEstimate: 0,
    netFluxEstimate: -inwardFlux,
    meanInwardNormalVelocity: inwardVelocity * 0.5,
    rmsNormalVelocity: inwardVelocity * 0.75,
    maximumInwardNormalVelocity: inwardVelocity,
    penetrationSampleCount: penetration > 0 ? 1 : 0,
    penetrationSampleRatio: penetration,
  };
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    applicationVersion: 'test',
    method: 'warped-reference-sdf-relative-moving-wall-flux-v1',
    motionMethod: 'reference-field-rigid-warp-moving-wall-v1',
    apertureMethod: 'warped-sdf-face-fraction-v1',
    quality: 'safe',
    capturedAtSimulationTime: 1,
    collisionRevision,
    referenceCollisionRevision,
    emitterId: 'emitter-1',
    simulationGrid: [4, 4, 4],
    collisionGrid: [4, 4, 4],
    domainWorldSize: [4, 4, 4],
    domainCenter: [0, 0, 0],
    sampleStride: [1, 1, 1],
    sampledCellCount: 64,
    referenceDomainMissSampleCount: 0,
    interfaceSampleCount: 16,
    interfaceAreaEstimate: 4,
    penetrationVelocityThreshold: 1e-3,
    motion: {
      referencePose: pose,
      currentPose: pose,
      linearVelocity: [linearSpeed, 0, 0],
      angularVelocity: [0, angularSpeed, 0],
      linearSpeed,
      angularSpeed,
      wallCoupling: 1,
      slip: 1,
      linearVelocityClamped: false,
      angularVelocityClamped: false,
    },
    absoluteFluid: flux,
    relativeToWall: flux,
    wall: {
      meanNormalVelocity: 0,
      rmsNormalVelocity: 0,
      maximumSpeed: Math.max(linearSpeed, angularSpeed),
      rmsSpeed: Math.max(linearSpeed, angularSpeed) * 0.5,
      inwardFluxEstimate: 0,
      outwardFluxEstimate: 0,
      netFluxEstimate: 0,
    },
    interior: {
      integratedSmokeDensity: 1,
      integratedSmokeDensityInsideSolid: smoke,
      smokeInsideSolidRatio: smoke,
      integratedTemperatureInsideSolid: 0,
      fluidVelocityInsideSolidRms: 0,
      relativeVelocityInsideSolidRms: 0,
      wallVelocityInsideSolidRms: 0,
    },
    divergence: {
      fluidL1: 0.01,
      fluidL2: 0.02,
      fluidLInf: 0.03,
      interfaceL1: divergence * 0.5,
      interfaceL2: divergence * 0.75,
      interfaceLInf: divergence,
    },
    nonFinite: {
      velocityComponentCount: nonFinite,
      dyeComponentCount: 0,
      divergenceSampleCount: 0,
      transformedNormalCount: 0,
    },
    elapsedMilliseconds: 1,
    warnings: [],
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      interfaceIsWarpedReferenceSdf: true,
      wallVelocityIncludesConfiguredCoupling: true,
      relativeFluxUsesFluidMinusWallVelocity: true,
      fluxIsSampledAreaEstimate: true,
      exactMovingCutCellGeometry: false,
      twoWayRigidBodyCoupling: false,
      physicalCombustion: false,
    },
  };
}

function metrics({ linearSpeed = 0, angularSpeed = 0, gpu = true } = {}) {
  return {
    fps: 60,
    frameCpuP95Ms: 4,
    simulationCpuP95Ms: 2,
    gpuTimingStatus: gpu ? 'active' : 'unavailable',
    gpuComputeP95Ms: gpu ? 3 : 0,
    droppedSimulationSeconds: 0,
    overloadFrames: 0,
    collisionRevision: 5,
    collisionMotionActive: true,
    collisionMotionLinearSpeed: linearSpeed,
    collisionMotionAngularSpeed: angularSpeed,
  };
}

function createCore({
  options = sanitizeRigidMotionCampaignOptions({
    ...createRigidMotionTrajectoryOptions('combined'),
    capturePeakFrame: false,
  }),
  diagnosticOverrides = {},
  revisions = null,
  gpu = true,
  errors = [],
  warnings = [],
} = {}) {
  const phases = createRigidMotionSamplePhases(options.sampleCount);
  const samples = phases.map((phase, index) => {
    const trajectory = evaluateRigidMotionTrajectory(
      baseTransform,
      options,
      phase * options.durationSeconds,
    );
    const revision = revisions?.[index] ?? 5;
    const currentDiagnostic = diagnostic({
      linearSpeed: trajectory.linearSpeed,
      angularSpeed: trajectory.angularSpeed,
      collisionRevision: revision,
      referenceCollisionRevision: revision,
      ...diagnosticOverrides,
    });
    return createRigidMotionCampaignSample({
      index,
      phase,
      targetSimulationTime: phase * options.durationSeconds,
      trajectory,
      diagnostic: currentDiagnostic,
      metrics: metrics({
        linearSpeed: trajectory.linearSpeed,
        angularSpeed: trajectory.angularSpeed,
        gpu,
      }),
    });
  });
  return {
    startedAt: '2026-08-03T00:00:00.000Z',
    finishedAt: '2026-08-03T00:00:10.000Z',
    quality: 'balanced',
    emitterId: 'emitter-1',
    collisionRevision: 5,
    referenceCollisionRevision: 5,
    options,
    samples,
    capture: null,
    captureFileName: null,
    captureSampleIndex: null,
    warnings,
    errors,
  };
}

const defaultOptions = sanitizeRigidMotionCampaignOptions({
  preset: 'translation-slow',
});
assert.equal(RIGID_MOTION_CAMPAIGN_RECOMMENDATION, 'calibrated-relative-wall-thresholds-macos-metal-v1');
assert.equal(defaultOptions.runtimeProfile, 'lite');
assert.equal(RIGID_MOTION_CAMPAIGN_PERF_SMOKE_QUALITY, 'safe');
assert.equal(
  RIGID_MOTION_CAMPAIGN_RUNTIME_PROFILE_METHODS.lite,
  'campaign-lite-safe-render-pressure-v2',
);
assert.equal(
  estimateRigidMotionCampaignDispatchesPerSubstep(6),
  13,
);
assert.equal(
  estimateRigidMotionCampaignDispatchesPerSubstep(8),
  15,
);

const balancedThresholds = resolveRigidMotionCampaignCheckThresholds('balanced', defaultOptions);
assert.equal(balancedThresholds.qualityAware, false);
assert.equal(balancedThresholds.policyMethod, RIGID_MOTION_CAMPAIGN_RECOMMENDATION);
const safeThresholds = resolveRigidMotionCampaignCheckThresholds('safe', defaultOptions);
assert.equal(safeThresholds.qualityAware, true);
assert.equal(safeThresholds.policyMethod, RIGID_MOTION_CAMPAIGN_SAFE_THRESHOLD_POLICY.method);
assert.equal(
  safeThresholds.speedTrackingWarningRatio,
  RIGID_MOTION_CAMPAIGN_SAFE_THRESHOLD_POLICY.speedTrackingWarningRatio,
);
const customThresholds = resolveRigidMotionCampaignCheckThresholds('safe', {
  ...defaultOptions,
  speedTrackingWarningRatio: 0.5,
});
assert.equal(customThresholds.qualityAware, false);
assert.equal(customThresholds.speedTrackingWarningRatio, 0.5);
assert.equal(
  defaultOptions.penetrationWarningRatio,
  RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS.penetrationWarningRatio,
);

const gateOptions = sanitizeRigidMotionCampaignOptions({
  preset: 'combined',
  runtimeProfile: 'gate',
});
assert.equal(gateOptions.runtimeProfile, 'gate');

const baseControls = {
  emissionEnabled: true,
  paused: true,
  simulationSpeed: 0.5,
  smokeDensity: 1,
  temperature: 1,
  motionBoost: 1,
  windStrength: 0,
  buoyancy: 1,
  smokeWeight: 1,
  turbulence: 0,
  turbulenceDecay: 0,
  turbulenceFrequency: 1,
  velocityDamping: 0,
  smokeLifespan: 1,
  fireLifespan: 1,
  pressureIterations: 12,
  raySteps: 24,
  renderScale: 0.8,
  denoise: true,
  denoiseStrength: 0.7,
  bloom: true,
  bloomStrength: 1,
  bloomRadius: 1,
  bloomThreshold: 0.5,
  fireIntensity: 1,
  glowSpread: 1,
  shadowAbsorption: 1,
  shadowAmbient: 0.1,
  asymmetry: 0,
  powderStrength: 0,
  multiScattering: 0.8,
  saturation: 1,
  fireHue: 0,
  fireStartColor: '#000',
  fireMidColor: '#000',
  fireEndColor: '#000',
  exposure: 1,
  teapotEmissive: 1,
  pointLightIntensity: 1,
  keyLightIntensity: 1,
  debugView: 'beauty',
  sliceAxis: 'z',
  slicePosition: 0.5,
  diagnosticGain: 1,
  diagnosticGrid: false,
  surfaceSampleCount: 8192,
  surfaceEmissionRate: 1,
  surfaceJitter: 0,
  surfaceNormalOffset: 0,
  autoRotateEmitter: true,
  collisionsEnabled: false,
  collisionSourceMode: 'all',
  collisionMotionMode: 'static',
  collisionSlip: 1,
  collisionWallCoupling: 0.5,
  timelineEnabled: true,
  timelineClearEnabled: true,
};
const liteControls = createRigidMotionCampaignRuntimeControls(baseControls, 'lite');
assert.equal(liteControls.paused, false);
assert.equal(liteControls.autoRotateEmitter, false);
assert.equal(liteControls.collisionsEnabled, true);
assert.equal(liteControls.collisionSourceMode, 'selected-emitter');
assert.equal(liteControls.collisionMotionMode, 'selected-rigid');
assert.equal(liteControls.pressureIterations, 6);
assert.equal(liteControls.emissionEnabled, false);
assert.equal(liteControls.bloom, false);
assert.equal(liteControls.denoise, false);
assert.equal(liteControls.raySteps, 12);
assert.ok(liteControls.renderScale <= 0.45);
assert.ok(liteControls.collisionSlip <= 0.25);
assert.equal(liteControls.collisionWallCoupling, 1);

const gateControls = createRigidMotionCampaignRuntimeControls(baseControls, 'gate');
assert.equal(gateControls.pressureIterations, 12);
assert.equal(gateControls.emissionEnabled, true);
assert.equal(gateControls.denoise, true);
assert.equal(gateControls.raySteps, 24);
assert.equal(gateControls.bloom, false);

const agentSnap = createAgentDebugSnapshot({
  applicationVersion: 'test',
  apiVersion: 10,
  backend: 'volume3d',
  quality: 'balanced',
  status: { phase: 'ready', message: 'ok' },
  busy: {
    sceneBusy: false,
    baselineBusy: false,
    collisionValidationBusy: false,
    apertureCalibrationBusy: false,
    geometricApertureBusy: false,
    smallCellStudyBusy: false,
    smallCellGpuRhsBusy: false,
    pressureConvergenceBusy: false,
    rigidMotionCampaignBusy: false,
    rigidMotionDiagnosticBusy: false,
  },
  metrics: {
    fps: 20,
    frameCpuP95Ms: 10,
    simulationCpuP95Ms: 5,
    renderCpuP95Ms: 4,
    gpuTimingStatus: 'active',
    gpuComputeP95Ms: 33,
    gpuRenderP95Ms: 5,
    droppedSimulationSeconds: 0.4,
    overloadFrames: 2,
    substeps: 1,
    dispatches: 20,
    pressureIterations: 8,
    raySteps: 12,
    renderScale: 0.45,
    grid: [80, 80, 160],
    collisionStatus: 'ready',
    collisionRevision: 3,
    collisionMotionActive: true,
    collisionMotionMethod: 'reference-field-rigid-warp-moving-wall-v1',
    collisionMotionLinearSpeed: 0.5,
    collisionMotionAngularSpeed: 0,
    collisionMotionWallCoupling: 1,
    collisionMotionFallbackReason: null,
    collisionFaceApertureMode: 'sdf',
    collisionFaceApertureFallbackApplied: false,
    estimatedWorkingSetMiB: 200,
  },
  emitterScene: { selectedEmitterId: 'e1', emitters: [{}], activeEmitterCount: 1 },
  environment: {
    userAgent: 'test',
    platform: 'test',
    language: 'fr',
    hardwareConcurrency: 8,
    deviceMemoryGiB: 8,
    secureContext: true,
    webgpu: true,
  },
  recentRuntimeEvents: [{
    id: 1,
    capturedAt: new Date(0).toISOString(),
    capturedAtMs: 0,
    kind: 'diagnostic',
    scope: 'volume3d',
    message: 'Diagnostic prêt',
    detail: {},
  }],
});
assert.equal(agentSnap.method, 'flame-lab-agent-debug-snapshot-v2');
assert.equal(agentSnap.runtime.readyForCampaign, true);
assert.equal(agentSnap.hints.severity, 'attention');
assert.ok(agentSnap.hints.headline.includes('GPU') || agentSnap.hints.nextActions.length > 0);
assert.equal(agentSnap.recentRuntimeEvents.length, 1);

const blockedHints = buildAgentDebugHints({
  backend: 'planar2d',
  status: { phase: 'ready', message: 'ok' },
  anyBusy: false,
  readyForCampaign: false,
  metrics: null,
  campaign: null,
  selectedEmitterId: null,
});
assert.equal(blockedHints.severity, 'blocked');

const envSnap = createEnvironmentSnapshot({
  quality: 'safe',
  backend: 'volume3d',
  applicationVersion: 'test',
  metrics: {
    fps: 40,
    gpuComputeP95Ms: 12,
    gpuTimingStatus: 'active',
    pressureIterations: 8,
    raySteps: 12,
    renderScale: 0.45,
    droppedSimulationSeconds: 0.1,
    capabilities: {
      maxTextureDimension3D: 2048,
      maxStorageTexturesPerShaderStage: 8,
      maxSampledTexturesPerShaderStage: 16,
      maxComputeWorkgroupsPerDimension: 65535,
      timestampQuery: true,
      shaderF16: true,
      coreFeaturesAndLimits: true,
      adapterVendor: 'apple',
      adapterArchitecture: 'metal-3',
      adapterDevice: 'gpu',
      adapterDescription: 'Apple M-series',
      adapterIsFallback: false,
    },
  },
});
assert.equal(envSnap.method, 'flame-lab-environment-snapshot-v1');
assert.equal(envSnap.qualityProfile?.grid[0], 64);
assert.equal(envSnap.adapter?.vendor, 'apple');
assert.equal(envSnap.runtimeHints.gpuComputeP95Ms, 12);
assert.equal(
  defaultOptions.divergenceInterfaceWarningLInf,
  RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS.divergenceInterfaceWarningLInf,
);
assert.equal(
  defaultOptions.speedTrackingWarningRatio,
  RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS.speedTrackingWarningRatio,
);
assert.equal(
  defaultOptions.speedTrackingPeakSpeedFraction,
  RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS.speedTrackingPeakSpeedFraction,
);
assert.equal(
  defaultOptions.speedTrackingAbsoluteSpeedFloor,
  RIGID_MOTION_CAMPAIGN_CALIBRATED_DEFAULTS.speedTrackingAbsoluteSpeedFloor,
);

const sanitized = sanitizeRigidMotionCampaignOptions({
  preset: 'translation-fast',
  warmupSeconds: 999,
  penetrationWarningRatio: -1,
  speedTrackingWarningRatio: 999,
});
assert.equal(sanitized.warmupSeconds, 15);
assert.equal(sanitized.penetrationWarningRatio, 0);
assert.equal(sanitized.speedTrackingWarningRatio, 10);
assert.equal(rigidMotionCampaignHasUsableMotion(sanitized), true);
assert.equal(rigidMotionCampaignHasUsableMotion({
  ...sanitized,
  translationAmplitude: 0,
  rotationAmplitudeDegrees: 0,
}), false);

assert.deepEqual(summarizeRigidMotionCampaignValues([3, 1, 2]), {
  minimum: 1,
  p50: 2,
  p95: 3,
  maximum: 3,
});

const goodCore = createCore();
const goodReport = createRigidMotionCampaignReport({
  core: goodCore,
  captureSha256: null,
  restoration: {
    attempted: true,
    succeeded: true,
    preservedFieldsRequested: true,
    message: 'Scène restaurée.',
  },
});
assert.equal(goodReport.outcome, 'go');
assert.equal(goodReport.recommendationMethod, RIGID_MOTION_CAMPAIGN_RECOMMENDATION);
assert.equal(goodReport.interpretation.thresholdsAreCalibratedMacosMetal, true);
assert.equal(goodReport.interpretation.speedTrackingUsesPeakRelativeFloor, true);
assert.equal(goodReport.interpretation.thresholdsAreProvisional, false);
assert.equal(goodReport.samples.length, goodReport.samplePhases.length);
assert.equal(goodReport.summary.nonFiniteValueCount, 0);
assert.equal(goodReport.summary.collisionRevisionCount, 1);
assert.ok(goodReport.summary.linearSpeedTrackingError.maximum < 1e-12);
assert.ok(goodReport.summary.angularSpeedTrackingError.maximum < 1e-12);

const warningCore = createCore({
  diagnosticOverrides: {
    penetration: 0.2,
    smoke: 0.05,
    divergence: 2,
  },
  gpu: false,
});
const warningReport = createRigidMotionCampaignReport({
  core: warningCore,
  captureSha256: null,
  restoration: {
    attempted: true,
    succeeded: true,
    preservedFieldsRequested: false,
    message: 'Scène restaurée.',
  },
});
assert.equal(warningReport.outcome, 'conditional-go');
assert.ok(warningReport.checks.some((check) => check.id === 'relative-penetration' && check.status === 'warning'));
assert.ok(warningReport.warnings.some((warning) => /Timestamp queries/i.test(warning)));

const brokenCore = createCore({
  diagnosticOverrides: { nonFinite: 1 },
  revisions: [5, 6, 6, 6, 6, 6, 6],
  errors: ['Erreur synthétique.'],
});
const brokenReport = createRigidMotionCampaignReport({
  core: brokenCore,
  captureSha256: null,
  restoration: {
    attempted: true,
    succeeded: false,
    preservedFieldsRequested: true,
    message: 'Restauration échouée.',
  },
});
assert.equal(brokenReport.outcome, 'no-go');
assert.ok(brokenReport.checks.some((check) => check.id === 'finite-fields' && check.status === 'fail'));
assert.ok(brokenReport.checks.some((check) => check.id === 'stable-reference-field' && check.status === 'fail'));
assert.ok(brokenReport.checks.some((check) => check.id === 'restoration' && check.status === 'fail'));

const peakTrajectory = evaluateRigidMotionTrajectory(
  baseTransform,
  createRigidMotionTrajectoryOptions('translation-fast'),
  0.75,
);
const trackedSample = createRigidMotionCampaignSample({
  index: 0,
  phase: 0.25,
  targetSimulationTime: 0.75,
  trajectory: peakTrajectory,
  diagnostic: diagnostic({ linearSpeed: peakTrajectory.linearSpeed * 0.5 }),
  metrics: metrics({ linearSpeed: peakTrajectory.linearSpeed * 0.5 }),
});
assert.ok(Math.abs(trackedSample.speedTracking.linearRelativeError - 0.5) < 1e-12);

// API/UI merge regression: selecting a pure translation preset must zero rotation.
const pureTranslation = createRigidMotionTrajectoryOptions('translation-slow', {
  // Simulate a polluted partial merge that only renames the preset while
  // keeping combined-like rotation leftover fields.
  rotationAmplitudeDegrees: 60,
  sampleCount: 5,
});
// Explicit override still wins when the caller sets rotation intentionally.
assert.equal(pureTranslation.rotationAmplitudeDegrees, 60);
const pureFromPresetOnly = createRigidMotionTrajectoryOptions('translation-slow');
assert.equal(pureFromPresetOnly.rotationAmplitudeDegrees, 0);
assert.equal(pureFromPresetOnly.translationAmplitude, 1);
const pureRotation = createRigidMotionTrajectoryOptions('rotation-slow');
assert.equal(pureRotation.translationAmplitude, 0);
assert.equal(pureRotation.rotationAmplitudeDegrees, 50);

assert.equal(parseRigidMotionCampaignQuery(''), null);
assert.equal(parseRigidMotionCampaignQuery('?foo=1'), null);
const autoRun = parseRigidMotionCampaignQuery(
  '?flameRigidCampaign=rotation-slow&quality=safe&autoDownload=1&samples=5&warmup=0.5',
);
assert.ok(autoRun);
assert.equal(autoRun.quality, 'safe');
assert.equal(autoRun.options.preset, 'rotation-slow');
assert.equal(autoRun.options.sampleCount, 5);
assert.equal(autoRun.options.warmupSeconds, 0.5);
assert.equal(autoRun.autoDownload, true);
assert.deepEqual([...RIGID_MOTION_CAMPAIGN_SMOKE_PRESETS], [
  'translation-slow',
  'rotation-slow',
  'combined',
]);
const matrix = createRigidMotionCampaignMatrixReport({
  quality: 'balanced',
  presets: RIGID_MOTION_CAMPAIGN_SMOKE_PRESETS,
  items: [
    {
      preset: 'translation-slow',
      outcome: 'go',
      report: warningReport,
      warnings: [],
      errors: [],
    },
    {
      preset: 'rotation-slow',
      outcome: 'conditional-go',
      report: warningReport,
      warnings: ['seuil'],
      errors: [],
    },
    {
      preset: 'combined',
      outcome: 'no-go',
      report: brokenReport,
      warnings: [],
      errors: ['Erreur synthétique.'],
    },
  ],
});
assert.equal(matrix.method, 'scripted-relative-wall-trajectory-campaign-matrix-v1');
assert.equal(matrix.summary.goCount, 1);
assert.equal(matrix.summary.conditionalGoCount, 1);
assert.equal(matrix.summary.noGoCount, 1);
assert.equal(matrix.summary.worstOutcome, 'no-go');

// Peak-relative floor: trough-only tracking error must not force a warning.
const troughOptions = sanitizeRigidMotionCampaignOptions({
  ...createRigidMotionTrajectoryOptions('translation-slow'),
  sampleCount: 3,
  capturePeakFrame: false,
  speedTrackingWarningRatio: 0.2,
  speedTrackingPeakSpeedFraction: 0.2,
  speedTrackingAbsoluteSpeedFloor: 0.15,
});
const troughPhases = createRigidMotionSamplePhases(troughOptions.sampleCount);
const troughSamples = troughPhases.map((phase, index) => {
  const trajectory = evaluateRigidMotionTrajectory(
    baseTransform,
    troughOptions,
    phase * troughOptions.durationSeconds,
  );
  // Perfect match at high speed; catastrophic relative error only near trough.
  const measuredLinear = trajectory.linearSpeed < 0.12
    ? trajectory.linearSpeed * 0.05
    : trajectory.linearSpeed;
  return createRigidMotionCampaignSample({
    index,
    phase,
    targetSimulationTime: phase * troughOptions.durationSeconds,
    trajectory,
    diagnostic: diagnostic({ linearSpeed: measuredLinear, angularSpeed: 0, penetration: 0.01 }),
    metrics: metrics({ linearSpeed: measuredLinear }),
  });
});
const troughFloors = createRigidMotionSpeedTrackingFloors(troughSamples, troughOptions);
assert.ok(troughFloors.peakLinear > 0.3, 'synthetic trajectory should have a clear peak');
assert.ok(troughFloors.linearFloor >= 0.15);
const troughActive = selectRigidMotionSpeedTrackingErrors(troughSamples, troughOptions);
assert.ok(troughActive.length >= 1, 'at least one above-floor sample');
assert.ok(
  troughActive.every((error) => error < 0.15),
  'trough relative error must be excluded from the active tracking set',
);
const troughReport = createRigidMotionCampaignReport({
  core: {
    startedAt: '2026-08-03T00:00:00.000Z',
    finishedAt: '2026-08-03T00:00:10.000Z',
    quality: 'balanced',
    emitterId: 'emitter-1',
    collisionRevision: 5,
    referenceCollisionRevision: 5,
    options: troughOptions,
    samples: troughSamples,
    capture: null,
    captureFileName: null,
    captureSampleIndex: null,
    warnings: [],
    errors: [],
  },
  captureSha256: null,
  restoration: {
    attempted: true,
    succeeded: true,
    preservedFieldsRequested: true,
    message: 'Scène restaurée.',
  },
});
assert.equal(troughReport.outcome, 'go');
assert.ok(troughReport.checks.every((check) => check.id !== 'speed-tracking' || check.status === 'pass'));

// High-speed tracking error above the calibrated threshold still warns.
const highSpeedOptions = sanitizeRigidMotionCampaignOptions({
  ...createRigidMotionTrajectoryOptions('translation-slow'),
  sampleCount: 3,
  capturePeakFrame: false,
  speedTrackingWarningRatio: 0.2,
});
const highSpeedPhases = createRigidMotionSamplePhases(highSpeedOptions.sampleCount);
const highSpeedSamples = highSpeedPhases.map((phase, index) => {
  const trajectory = evaluateRigidMotionTrajectory(
    baseTransform,
    highSpeedOptions,
    phase * highSpeedOptions.durationSeconds,
  );
  const measuredLinear = trajectory.linearSpeed * 0.4; // 60% relative error at all speeds
  return createRigidMotionCampaignSample({
    index,
    phase,
    targetSimulationTime: phase * highSpeedOptions.durationSeconds,
    trajectory,
    diagnostic: diagnostic({ linearSpeed: measuredLinear, angularSpeed: 0, penetration: 0.01 }),
    metrics: metrics({ linearSpeed: measuredLinear }),
  });
});
const highSpeedActive = selectRigidMotionSpeedTrackingErrors(highSpeedSamples, highSpeedOptions);
assert.ok(highSpeedActive.some((error) => error > 0.5));
const highSpeedReport = createRigidMotionCampaignReport({
  core: {
    startedAt: '2026-08-03T00:00:00.000Z',
    finishedAt: '2026-08-03T00:00:10.000Z',
    quality: 'balanced',
    emitterId: 'emitter-1',
    collisionRevision: 5,
    referenceCollisionRevision: 5,
    options: highSpeedOptions,
    samples: highSpeedSamples,
    capture: null,
    captureFileName: null,
    captureSampleIndex: null,
    warnings: [],
    errors: [],
  },
  captureSha256: null,
  restoration: {
    attempted: true,
    succeeded: true,
    preservedFieldsRequested: true,
    message: 'Scène restaurée.',
  },
});
assert.equal(highSpeedReport.outcome, 'conditional-go');
assert.ok(highSpeedReport.checks.some((check) => check.id === 'speed-tracking' && check.status === 'warning'));

// Replaying wallfix maxima under calibrated defaults is GO for tracking/pen/div
// when synthetic residuals match baseline-class physics (not a browser claim).
const wallfixLike = createRigidMotionCampaignReport({
  core: createCore({
    options: sanitizeRigidMotionCampaignOptions({
      ...createRigidMotionTrajectoryOptions('translation-slow'),
      sampleCount: 5,
      capturePeakFrame: false,
    }),
    diagnosticOverrides: {
      penetration: 0.099,
      divergence: 2.65,
      smoke: 0,
    },
  }),
  captureSha256: null,
  restoration: {
    attempted: true,
    succeeded: true,
    preservedFieldsRequested: true,
    message: 'Scène restaurée.',
  },
});
assert.equal(wallfixLike.recommendationMethod, RIGID_MOTION_CAMPAIGN_RECOMMENDATION);
assert.ok(wallfixLike.checks.find((check) => check.id === 'relative-penetration')?.status === 'pass');
assert.ok(wallfixLike.checks.find((check) => check.id === 'interface-divergence')?.status === 'pass');

// Safe quality-aware headroom: Balanced defaults + Safe quality accept
// measured Safe smoke tracking noise (~0.99) without forcing conditional-go.
const safeNoiseOptions = sanitizeRigidMotionCampaignOptions({
  ...createRigidMotionTrajectoryOptions('translation-slow'),
  sampleCount: 3,
  capturePeakFrame: false,
});
const safeNoise = createRigidMotionCampaignReport({
  core: {
    startedAt: '2026-08-03T00:00:00.000Z',
    finishedAt: '2026-08-03T00:00:10.000Z',
    quality: 'safe',
    emitterId: 'emitter-1',
    collisionRevision: 5,
    referenceCollisionRevision: 5,
    options: safeNoiseOptions,
    samples: createRigidMotionSamplePhases(3).map((phase, index) => {
      const trajectory = evaluateRigidMotionTrajectory(
        baseTransform,
        safeNoiseOptions,
        phase * safeNoiseOptions.durationSeconds,
      );
      // ~90% relative tracking error — fails Balanced 0.25, passes Safe 1.1.
      const measuredLinear = trajectory.linearSpeed * 0.1;
      return createRigidMotionCampaignSample({
        index,
        phase,
        targetSimulationTime: phase * safeNoiseOptions.durationSeconds,
        trajectory,
        diagnostic: diagnostic({
          linearSpeed: measuredLinear,
          penetration: 0.12,
          divergence: 3.5,
          smoke: 0,
        }),
        metrics: metrics({ linearSpeed: measuredLinear }),
      });
    }),
    capture: null,
    captureFileName: null,
    captureSampleIndex: null,
    warnings: [],
    errors: [],
  },
  captureSha256: null,
  restoration: {
    attempted: true,
    succeeded: true,
    preservedFieldsRequested: true,
    message: 'Scène restaurée.',
  },
});
assert.equal(safeNoise.recommendationMethod, RIGID_MOTION_CAMPAIGN_SAFE_THRESHOLD_POLICY.method);
assert.equal(safeNoise.effectiveThresholds.qualityAware, true);
assert.equal(safeNoise.outcome, 'go');
assert.ok(safeNoise.checks.find((check) => check.id === 'speed-tracking')?.status === 'pass');
assert.ok(safeNoise.checks.find((check) => check.id === 'interface-divergence')?.status === 'pass');

// Product roles: Safe interactive, Balanced validation.
assert.equal(VOLUME_INTERACTIVE_QUALITY, 'safe');
assert.equal(VOLUME_VALIDATION_QUALITY, 'balanced');
assert.equal(VOLUME_QUALITY_PROFILES.safe.role, 'interactive');
assert.equal(VOLUME_QUALITY_PROFILES.balanced.role, 'validation');

// Tracking diagnostic: compound samples flagged when both axes high.
const trackingDiag = analyzeRigidMotionCampaignTracking(safeNoise);
assert.equal(trackingDiag.method, 'rigid-motion-speed-tracking-sample-breakdown-v1');
assert.ok(trackingDiag.samples.length === 3);
assert.ok(typeof trackingDiag.interpretation.hypothesisCompoundSafeNoise === 'string');

console.log('[rigid-motion-campaign:behavior] options, trajectory samples, thresholds, speed tracking, restoration, query autorun, matrix and GO classification verified.');
