#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  createVolumeBrowserBaselineOptions,
  createVolumeBrowserBaselineReport,
  parseVolumeBrowserBaselineQuery,
  sanitizeVolumeBrowserBaselineOptions,
  summarizeVolumeBrowserBaselineRuntime,
} from '../src/diagnostics/browserBaseline.ts';

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { isSecureContext: true },
});

const parsedDefaults = parseVolumeBrowserBaselineQuery('?flameBaseline=standard');
assert.ok(parsedDefaults);
assert.equal(parsedDefaults.preset, 'standard');
assert.equal(parsedDefaults.quality, 'safe');
assert.equal(parsedDefaults.options.fixture, 'closed-cube');
assert.equal(parsedDefaults.options.rebuildIterations, 10);
assert.equal(parsedDefaults.options.warmupSeconds, 3);
assert.equal(parsedDefaults.options.soakSeconds, 20);

const parsedCustom = parseVolumeBrowserBaselineQuery(
  '?flameBaseline=stress&quality=reference&fixture=fragmented-solids&iterations=999&warmup=-4&soak=9999&coldCache=0&preserveFields=0&autoDownload=1',
);
assert.ok(parsedCustom);
assert.equal(parsedCustom.quality, 'reference');
assert.equal(parsedCustom.options.fixture, 'fragmented-solids');
assert.equal(parsedCustom.options.rebuildIterations, 50);
assert.equal(parsedCustom.options.warmupSeconds, 0.5);
assert.equal(parsedCustom.options.soakSeconds, 600);
assert.equal(parsedCustom.options.coldCache, false);
assert.equal(parsedCustom.options.preserveSceneFields, false);
assert.equal(parsedCustom.autoDownload, true);
assert.equal(parseVolumeBrowserBaselineQuery(''), null);

assert.deepEqual(
  sanitizeVolumeBrowserBaselineOptions({
    fixture: 'not-a-fixture',
    rebuildIterations: Number.NaN,
    warmupSeconds: Number.POSITIVE_INFINITY,
    soakSeconds: -10,
  }),
  {
    fixture: 'closed-cube',
    rebuildIterations: 1,
    warmupSeconds: 0.5,
    soakSeconds: 1,
    coldCache: true,
    preserveSceneFields: true,
  },
);

const baseMetrics = {
  simulatedSeconds: 12,
  droppedSimulationSeconds: 0,
  overloadFrames: 0,
  capabilities: {
    maxTextureDimension3D: 2048,
    maxStorageTexturesPerShaderStage: 8,
    maxSampledTexturesPerShaderStage: 16,
    maxComputeWorkgroupsPerDimension: 65535,
    timestampQuery: true,
    shaderF16: true,
    coreFeaturesAndLimits: true,
    adapterVendor: 'test',
    adapterArchitecture: 'test',
    adapterDevice: 'test',
    adapterDescription: 'test adapter',
    adapterIsFallback: false,
  },
  canvasWidth: 1280,
  canvasHeight: 720,
  pixelRatio: 1,
  collisionSolidVoxelCount: 512,
  collisionInteriorVoxelCount: 216,
  collisionLeakRisk: 'low',
  collisionSourceSolidComponentCount: 1,
  collisionSolidComponentCount: 1,
  collisionRevision: 9,
};

const runtimeSamples = Array.from({ length: 6 }, (_, index) => ({
  wallSeconds: index + 1,
  simulatedSeconds: 12 + index + 1,
  fps: 60 - index,
  frameCpuMs: 5,
  frameCpuP95Ms: 8 + index * 0.1,
  simulationCpuMs: 2,
  simulationCpuP95Ms: 3,
  renderCpuMs: 3,
  renderCpuP95Ms: 4,
  gpuTimingStatus: 'active',
  gpuComputeMs: 2,
  gpuComputeP95Ms: 2.5,
  gpuRenderMs: 3,
  gpuRenderP95Ms: 3.5,
  droppedSimulationSeconds: 0,
  overloadFrames: 0,
  collisionStatus: 'ready',
  collisionRevision: 9,
  collisionSolidVoxelCount: 512,
}));

const summary = summarizeVolumeBrowserBaselineRuntime(
  runtimeSamples,
  5,
  baseMetrics,
  { ...baseMetrics, simulatedSeconds: 18 },
);
assert.equal(summary.sampleCount, 6);
assert.equal(summary.completedSoakSeconds, 6);
assert.equal(summary.simulationSecondsAdvanced, 6);
assert.equal(summary.collisionReadySampleCount, 6);
assert.equal(summary.collisionSolidVoxelMinimum, 512);
assert.equal(summary.collisionSolidVoxelMaximum, 512);
assert.equal(summary.gpuTimingAvailable, true);

const collision = {
  schemaVersion: 1,
  generatedAt: '2026-07-30T00:00:00.000Z',
  applicationVersion: 'test',
  quality: 'safe',
  collisionRevision: 9,
  boundary: {
    nonFiniteVelocityComponentCount: 0,
    nonFiniteDyeComponentCount: 0,
    nonFiniteDivergenceSampleCount: 0,
    penetrationSampleRatio: 0.01,
    smokeInsideSolidRatio: 0.001,
  },
  rebuild: {
    requestedIterations: 1,
    completedIterations: 1,
    cacheHits: 0,
    cacheMisses: 1,
    samples: [{ solidVoxelCount: 512 }],
  },
  interpretation: {},
};

const quickOptions = createVolumeBrowserBaselineOptions('quick', 'closed-cube');
const commonReportInput = {
  quality: 'safe',
  fixture: 'closed-cube',
  options: quickOptions,
  startedAt: '2026-07-30T00:00:00.000Z',
  finishedAt: '2026-07-30T00:00:06.000Z',
  collision,
  runtimeSamples,
  runtimeStart: baseMetrics,
  runtimeEnd: { ...baseMetrics, simulatedSeconds: 18 },
  fixtureMetrics: baseMetrics,
  capture: {
    available: true,
    mimeType: 'image/png',
    byteLength: 4096,
    sha256: 'a'.repeat(64),
  },
  restoration: {
    attempted: true,
    succeeded: true,
    preservedFieldsRequested: true,
    message: 'Scène restaurée.',
  },
};

const goReport = createVolumeBrowserBaselineReport(commonReportInput);
assert.equal(goReport.schemaVersion, 1);
assert.equal(goReport.outcome, 'go');
assert.equal(goReport.errors.length, 0);
assert.ok(goReport.checks.every((check) => check.status === 'pass'));

const conditionalReport = createVolumeBrowserBaselineReport({
  ...commonReportInput,
  runtimeSamples: runtimeSamples.map((sample) => ({
    ...sample,
    gpuTimingStatus: 'unavailable',
    gpuComputeP95Ms: 0,
    gpuRenderP95Ms: 0,
  })),
});
assert.equal(conditionalReport.outcome, 'conditional-go');
assert.ok(conditionalReport.checks.some((check) => check.id === 'gpu-timestamps' && check.status === 'warning'));

const noGoReport = createVolumeBrowserBaselineReport({
  ...commonReportInput,
  restoration: {
    ...commonReportInput.restoration,
    succeeded: false,
    message: 'Restauration échouée.',
  },
  runtimeIssues: ['GPU device lost'],
});
assert.equal(noGoReport.outcome, 'no-go');
assert.ok(noGoReport.checks.some((check) => check.id === 'runtime-issues' && check.status === 'fail'));
assert.ok(noGoReport.checks.some((check) => check.id === 'scene-restoration' && check.status === 'fail'));

console.log('[browser-baseline:behavior] presets, query parsing, runtime summary and GO/conditional/NO-GO classification verified.');
