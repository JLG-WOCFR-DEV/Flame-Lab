#!/usr/bin/env node
import assert from 'node:assert/strict';
import { attestBuild, createBuildIdentity } from './build-provenance/identity.mjs';
const fixtureRuntime = { value: 'a'.repeat(64) };
const fixtureRecipe = { fixture: 'RV1' };
const fixtureIdentity = createBuildIdentity(fixtureRuntime, fixtureRecipe);
const fixtureSource = {
  runtime: fixtureRuntime,
  build: attestBuild({
    identity: fixtureIdentity, recipe: fixtureRecipe,
    outputs: { value: 'b'.repeat(64), fileCount: 2 },
  }, fixtureIdentity),
};
import {
  INTERACTION_VFX_CAMPAIGN_RUN_METHOD,
  INTERACTION_VFX_CAMPAIGN_SCHEMA_VERSION,
  INTERACTION_VFX_IDLE_AFTER_DIAGNOSIS_METHOD,
  aggregateInteractionVfxCampaignRuns,
  diagnoseInteractionVfxIdleAfter,
  evaluateInteractionVfxCampaignRun,
  relativeDeltaPercent,
} from './interaction-vfx-campaign.mjs';
import {
  EXACT_RAF_INTERVALS_METHOD,
  summarizeMetric,
  summarizeProfilerSamples,
} from './interaction-performance-baseline.mjs';

const samples = [
  { fps: 60, frameIntervalMs: 16.5, frameCpuMs: 1, simulationCpuMs: 0.5, renderCpuMs: 0.5, gpuComputeMs: 10, gpuRenderMs: 18, substeps: 2, dispatches: 80 },
  { fps: 58, frameIntervalMs: 17.2, frameCpuMs: 1.2, simulationCpuMs: 0.6, renderCpuMs: 0.6, gpuComputeMs: 11, gpuRenderMs: 19, substeps: 2, dispatches: 81 },
];
const statistics = summarizeProfilerSamples(samples);
const exactSeries = Array.from({ length: 150 }, () => 16.5);
const exactIntervals = {
  method: EXACT_RAF_INTERVALS_METHOD,
  completeness: 'complete',
  exactGateEligible: true,
  recordedCount: exactSeries.length,
  overflowCount: 0,
  intervalsMs: exactSeries,
  statistics: { intervalMs: summarizeMetric(exactSeries) },
};

function state(overrides = {}) {
  return {
    allocated: true,
    particleAllocated: true,
    activeCapsules: 0,
    activeParticles: 0,
    particleDrawEnabled: false,
    appliedPointCount: 0,
    allocationCount: 1,
    particleAllocationCount: 1,
    warmupStatus: 'ready',
    warmupCount: 1,
    ...overrides,
  };
}

function phase(overrides = {}) {
  return {
    profiler: { retainedSampleCount: samples.length, samples, frameIntervals: exactIntervals },
    statistics: {
      ...statistics,
      frameIntervalMs: exactIntervals.statistics.intervalMs,
      frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
    },
    state: state(),
    ...overrides,
  };
}

function run(repetition, overrides = {}) {
  const value = {
    method: INTERACTION_VFX_CAMPAIGN_RUN_METHOD,
    schemaVersion: INTERACTION_VFX_CAMPAIGN_SCHEMA_VERSION,
    generatedAt: `2026-09-04T00:00:0${repetition}.000Z`,
    source: structuredClone(fixtureSource),
    protocol: {
      quality: 'safe',
      repetition,
      idleSeconds: 5,
      burstSeconds: 5,
      strokesPerSecond: 10,
      profilerSettleSeconds: 2,
      frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
    },
    environment: {
      userAgent: 'Electron fixture',
      viewport: { width: 1600, height: 1000, devicePixelRatio: 1 },
      adapter: { vendor: 'apple', architecture: 'metal' },
    },
    phases: {
      activation: { latencyMs: 80, state: state() },
      idleBefore: phase(),
      firstGesture: { latencyMs: 32, state: state({ activeParticles: 8, appliedPointCount: 1 }) },
      burst: phase({
        attemptedStrokes: 50,
        completedStrokes: 50,
        peakActiveParticles: 96,
        maximumCapsuleAllocationCount: 1,
        maximumParticleAllocationCount: 1,
        endState: state({ activeParticles: 80, appliedPointCount: 51 }),
      }),
      decay: { latencyMs: 900, state: state({ appliedPointCount: 51 }) },
      idleAfter: phase({ state: state({ appliedPointCount: 51 }) }),
    },
    counters: { rendererErrorCount: 0, deviceLost: false },
    outcome: { status: 'pass', issues: [] },
  };
  return { ...value, ...overrides };
}

assert.equal(relativeDeltaPercent(11, 10), 10);
const passing = evaluateInteractionVfxCampaignRun(run(1));
assert.equal(passing.status, 'pass');
assert.deepEqual(passing.issues, []);
assert.equal(passing.diagnosis.method, INTERACTION_VFX_IDLE_AFTER_DIAGNOSIS_METHOD);
assert.deepEqual(passing.diagnosis.causes, []);
assert.equal(passing.diagnosis.leftoverParticles, false);

assert.deepEqual(
  evaluateInteractionVfxCampaignRun(run(1, {
    phases: {
      ...run(1).phases,
      decay: { latencyMs: 5_000, state: state({ activeParticles: 2, particleDrawEnabled: true }) },
    },
  })).issues,
  ['particle-pool-did-not-decay'],
);
assert.equal(
  diagnoseInteractionVfxIdleAfter(run(1, {
    phases: {
      ...run(1).phases,
      decay: { latencyMs: 5_000, state: state({ activeParticles: 2, particleDrawEnabled: true }) },
    },
  })).leftoverParticles,
  true,
);

const spiralIntervals = [];
for (let index = 0; index < 250; index += 1) {
  if (index < 111) spiralIntervals.push(16.7);
  else spiralIntervals.push(index % 2 === 0 ? 33.9 : 16.7);
}
const spiralIdleAfterSamples = [
  { fps: 60.09, frameIntervalMs: 16.9, gpuComputeMs: 10, gpuRenderMs: 32.4, substeps: 2, overloadFrames: 0 },
  { fps: 59.83, frameIntervalMs: 17.8, gpuComputeMs: 13, gpuRenderMs: 35.2, substeps: 2, overloadFrames: 0 },
  { fps: 55.79, frameIntervalMs: 34.5, gpuComputeMs: 15, gpuRenderMs: 25.0, substeps: 4, overloadFrames: 4 },
  { fps: 43.01, frameIntervalMs: 16.4, gpuComputeMs: 5, gpuRenderMs: 17.5, substeps: 1, overloadFrames: 16 },
  { fps: 48.69, frameIntervalMs: 16.0, gpuComputeMs: 7, gpuRenderMs: 16.1, substeps: 2, overloadFrames: 22 },
  { fps: 40.50, frameIntervalMs: 34.1, gpuComputeMs: 30, gpuRenderMs: 61.2, substeps: 4, overloadFrames: 31 },
  { fps: 43.01, frameIntervalMs: 33.3, gpuComputeMs: 20, gpuRenderMs: 46.1, substeps: 4, overloadFrames: 39 },
  { fps: 41.70, frameIntervalMs: 32.3, gpuComputeMs: 15, gpuRenderMs: 35.9, substeps: 4, overloadFrames: 59 },
];
const spiralIdleAfterStatistics = {
  ...summarizeProfilerSamples(spiralIdleAfterSamples),
  frameIntervalMs: summarizeMetric(spiralIntervals),
  fps: { ...summarizeMetric(spiralIdleAfterSamples.map((sample) => sample.fps)), p50: 48.7 },
};
const spiralIdleAfter = phase({
  state: state({ appliedPointCount: 51, activeParticles: 0, particleDrawEnabled: false }),
  profiler: {
    retainedSampleCount: spiralIdleAfterSamples.length,
    samples: spiralIdleAfterSamples,
    frameIntervals: {
      method: EXACT_RAF_INTERVALS_METHOD,
      completeness: 'complete',
      exactGateEligible: true,
      recordedCount: spiralIntervals.length,
      overflowCount: 0,
      intervalsMs: spiralIntervals,
      statistics: { intervalMs: summarizeMetric(spiralIntervals) },
    },
  },
  statistics: spiralIdleAfterStatistics,
});
const spiralRun = run(4, {
  phases: {
    ...run(4).phases,
    idleAfter: spiralIdleAfter,
    decay: { latencyMs: 1650, state: state({ appliedPointCount: 51 }) },
  },
});
const spiralVerdict = evaluateInteractionVfxCampaignRun(spiralRun);
assert.equal(spiralVerdict.status, 'fail');
assert.ok(spiralVerdict.issues.includes('idle-after-fps-p50-under-budget'));
assert.ok(spiralVerdict.issues.includes('idle-after-frame-interval-p95-over-budget'));
assert.equal(spiralVerdict.diagnosis.leftoverParticles, false);
assert.ok(spiralVerdict.diagnosis.causes.includes('missed-vsync-spiral'));
assert.ok(spiralVerdict.diagnosis.causes.includes('overload-substep-spike'));
assert.ok(spiralVerdict.diagnosis.causes.includes('gpu-render-elevated'));
assert.ok(!spiralVerdict.diagnosis.causes.includes('leftover-particles'));

const summary = aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map(run));
assert.throws(() => aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => (
  run(repetition, { method: 'flame-lab-interaction-vfx-campaign-run-v1', schemaVersion: 1 })
))), /historique/);
assert.throws(() => aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => (
  run(repetition, { method: 'flame-lab-interaction-vfx-campaign-run-v2', schemaVersion: 2 })
))), /queues exactes/);
assert.throws(() => aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => (
  run(repetition, { source: { runtime: fixtureRuntime } })
))), /sans provenance/);
assert.throws(() => aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => {
  const value = run(repetition);
  if (repetition === 5) value.source.build.outputsSha256 = 'c'.repeat(64);
  return value;
})), /build exécuté différent/);
assert.equal(summary.outcome.status, 'pass');
assert.equal(summary.protocol.repetitions, 5);
assert.equal(summary.counters.attemptedStrokes, 250);
assert.equal(summary.counters.maximumPeakParticles, 96);
assert.equal(summary.statistics.firstGestureLatencyMs.p50, 32);
assert.throws(
  () => aggregateInteractionVfxCampaignRuns([1, 2, 3, 4].map(run)),
  /exactement 5 répétitions/,
);
assert.throws(
  () => aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => (
    repetition === 5
      ? run(repetition, { source: { runtime: { value: 'other' } } })
      : run(repetition)
  ))),
  /source\.runtime\.value diffère/,
);

assert.throws(
  () => aggregateInteractionVfxCampaignRuns([1, 1, 1, 1, 1].map(run)),
  /sans doublon/,
);

const withGrid = (repetition) => {
  const value = run(repetition);
  value.environment = {
    ...value.environment,
    grid: [64, 64, 128],
  };
  return value;
};
assert.equal(aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map(withGrid)).outcome.status, 'pass');

const hiddenDeviceLoss = aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => (
  repetition === 2
    ? run(repetition, {
      counters: { rendererErrorCount: 0, deviceLost: true },
      outcome: { status: 'pass', issues: [] },
    })
    : run(repetition)
)));
assert.equal(hiddenDeviceLoss.outcome.status, 'fail');
assert.ok(hiddenDeviceLoss.outcome.issues.includes('gpu-device-lost'));
assert.equal(hiddenDeviceLoss.counters.deviceLossCount, 1);

const silentFail = aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => (
  repetition === 4
    ? run(repetition, { outcome: { status: 'fail', issues: [] } })
    : run(repetition)
)));
assert.equal(silentFail.outcome.status, 'fail');
assert.ok(silentFail.outcome.issues.includes('run-4-failed'));

const emptyIntervals = aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => {
  const value = run(repetition);
  for (const phaseName of ['idleBefore', 'burst', 'idleAfter']) {
    value.phases[phaseName] = {
      ...value.phases[phaseName],
      profiler: {
        ...value.phases[phaseName].profiler,
        frameIntervals: {
          method: EXACT_RAF_INTERVALS_METHOD,
          completeness: 'complete',
          exactGateEligible: true,
          recordedCount: 0,
          overflowCount: 0,
          intervalsMs: [],
          statistics: { intervalMs: summarizeMetric([]) },
        },
      },
    };
  }
  return value;
}));
assert.equal(emptyIntervals.outcome.status, 'fail');
assert.ok(emptyIntervals.outcome.issues.some((issue) => /empty|too-few|missing/.test(issue)));

const spiralSummary = aggregateInteractionVfxCampaignRuns([1, 2, 3, 4, 5].map((repetition) => (
  repetition === 4 ? spiralRun : run(repetition)
)));
assert.equal(spiralSummary.outcome.status, 'fail');
assert.ok(spiralSummary.diagnosis.causes.includes('missed-vsync-spiral'));
assert.ok(spiralSummary.diagnosis.causes.includes('overload-substep-spike'));
assert.deepEqual(
  spiralSummary.diagnosis.runs.find((entry) => entry.repetition === 4)?.causes.filter(
    (cause) => cause === 'leftover-particles',
  ),
  [],
);

console.log('[interaction-vfx:behavior] préchauffage, premier geste, rafale, décroissance, agrégation 5×, garde CR-03 et diagnostic idle-after vérifiés.');
