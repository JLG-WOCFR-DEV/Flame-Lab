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
import { readFile } from 'node:fs/promises';
import {
  EXACT_RAF_INTERVALS_METHOD,
  INTERACTION_BASELINE_RUN_METHOD,
  INTERACTION_BASELINE_MATRIX_METHOD,
  INTERACTION_BASELINE_QUALITIES,
  INTERACTION_BASELINE_SCENARIOS,
  INTERACTION_BASELINE_SCHEMA_VERSION,
  aggregateInteractionBaselineMatrix,
  aggregateInteractionBaselineRuns,
  evaluateInteractionPerformanceBudget,
  evaluateInteractionBaselineRun,
  exactFrameIntervalIssues,
  metricIsEmpty,
  percentile,
  resolveInteractionPerformanceBudget,
  statisticsFromPerformanceSession,
  summarizeMetric,
  summarizeProfilerSamples,
} from './interaction-performance-baseline.mjs';

assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
assert.equal(percentile([1, 2, 3, 4], 0.5), 2.5);
assert.equal(summarizeMetric([0, 10, 20]).p95, 19);
assert.equal(
  resolveInteractionPerformanceBudget('safe', 'strong-turbulence').id,
  'safe-interactive-60hz-v1',
);
assert.equal(
  resolveInteractionPerformanceBudget('balanced', 'stationary-emission').id,
  'balanced-measure-only-v1',
);
assert.equal(
  resolveInteractionPerformanceBudget('balanced', 'strong-turbulence').id,
  'balanced-measure-only-v1',
);
assert.equal(
  resolveInteractionPerformanceBudget('balanced', 'strong-turbulence').minFpsP50,
  null,
);
assert.equal(
  resolveInteractionPerformanceBudget('balanced', 'strong-turbulence').maxFrameIntervalP95Ms,
  null,
);
assert.deepEqual(
  evaluateInteractionPerformanceBudget({
    fps: { p50: 1 },
    frameIntervalMs: { p95: 5_000 },
  }, 'balanced', 'strong-turbulence').issues,
  [],
);
assert.deepEqual(
  evaluateInteractionPerformanceBudget({
    fps: { p50: 30 },
    frameIntervalMs: { p95: 35 },
  }, 'balanced', 'strong-turbulence').issues,
  [],
);
assert.deepEqual(
  evaluateInteractionPerformanceBudget({
    fps: { p50: 30 },
    frameIntervalMs: { p95: 35 },
  }, 'safe', 'strong-turbulence').issues,
  ['fps-p50-under-budget', 'frame-interval-p95-over-budget'],
);

const cr02Intervals = [];
for (let windowIndex = 0; windowIndex < 10; windowIndex += 1) {
  for (let frame = 0; frame < 30; frame += 1) {
    cr02Intervals.push(frame >= 1 && frame <= 3 ? 40 : 16.7);
  }
}
assert.equal(summarizeMetric(cr02Intervals).p95, 40, 'CR-02 exact p95');
assert.equal(
  summarizeMetric(cr02Intervals.filter((_, index) => index % 30 === 29)).p95,
  16.7,
  'CR-02 HUD last-of-window p95 hides hitches',
);

const sampleSummary = summarizeProfilerSamples([
  { fps: 60, frameIntervalMs: 16, frameCpuMs: 2, simulationCpuMs: 1, renderCpuMs: 1, gpuComputeMs: 8, gpuRenderMs: 10, substeps: 2, dispatches: 20 },
  { fps: 50, frameIntervalMs: 20, frameCpuMs: 3, simulationCpuMs: 2, renderCpuMs: 1, gpuComputeMs: 10, gpuRenderMs: 12, substeps: 2, dispatches: 22 },
]);
assert.equal(sampleSummary.fps.p50, 55);
assert.equal(sampleSummary.frameIntervalMs.p99, 19.96);

const exactSeries = Array.from({ length: 600 }, (_, index) => (index % 10 === 9 ? 16 : 16));
function exactFrameIntervals(values = exactSeries) {
  return {
    method: EXACT_RAF_INTERVALS_METHOD,
    completeness: 'complete',
    exactGateEligible: true,
    recordedCount: values.length,
    overflowCount: 0,
    intervalsMs: values,
    statistics: { intervalMs: summarizeMetric(values) },
  };
}

assert.deepEqual(
  exactFrameIntervalIssues({ method: EXACT_RAF_INTERVALS_METHOD, completeness: 'overflow', exactGateEligible: false, recordedCount: 8 }),
  ['exact-frame-intervals-overflow'],
);
assert.deepEqual(exactFrameIntervalIssues(null), ['exact-frame-intervals-missing']);
assert.equal(
  statisticsFromPerformanceSession({
    samples: [{ fps: 60, frameIntervalMs: 16.7, frameCpuMs: 2, simulationCpuMs: 1, renderCpuMs: 1, gpuComputeMs: 8, gpuRenderMs: 10, substeps: 2, dispatches: 20 }],
    frameIntervals: exactFrameIntervals(cr02Intervals),
  }).frameIntervalMs.p95,
  40,
);

function run(repetition, overrides = {}) {
  return {
    method: INTERACTION_BASELINE_RUN_METHOD,
    schemaVersion: INTERACTION_BASELINE_SCHEMA_VERSION,
    generatedAt: `2026-08-25T00:00:0${repetition}.000Z`,
    source: structuredClone(fixtureSource),
    protocol: {
      scenario: 'stationary-emission',
      quality: 'safe',
      repetition,
      warmupSeconds: 5,
      measureSeconds: 20,
      performanceBudget: resolveInteractionPerformanceBudget('safe', 'stationary-emission'),
      frameMetricMethod: EXACT_RAF_INTERVALS_METHOD,
    },
    scenario: { id: 'stationary-emission', label: 'Émission stationnaire' },
    environment: {
      viewport: { width: 1600, height: 965, devicePixelRatio: 1 },
      adapter: { vendor: 'apple', architecture: 'metal' },
      userAgent: 'Electron fixture',
    },
    outcome: { status: 'pass', issues: [] },
    statistics: sampleSummary,
    counters: {
      overloadFramesDelta: 0,
      droppedSimulationSecondsDelta: 0,
      deviceLost: false,
      rendererErrorCount: 0,
    },
    memory: { estimatedWorkingSetMiB: 128 },
    profiler: {
      retainedSampleCount: 2,
      samples: [
        { fps: 60, frameIntervalMs: 16, frameCpuMs: 2, simulationCpuMs: 1, renderCpuMs: 1, gpuComputeMs: 8, gpuRenderMs: 10, substeps: 2, dispatches: 20 },
        { fps: 50, frameIntervalMs: 20, frameCpuMs: 3, simulationCpuMs: 2, renderCpuMs: 1, gpuComputeMs: 10, gpuRenderMs: 12, substeps: 2, dispatches: 22 },
      ],
      frameIntervals: exactFrameIntervals([16, 20]),
    },
    ...overrides,
  };
}

const summary = aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map(run));
assert.throws(() => aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((repetition) => (
  run(repetition, { method: 'flame-lab-interaction-performance-baseline-run-v1', schemaVersion: 1 })
))), /historique/);
assert.throws(() => aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((repetition) => (
  run(repetition, { method: 'flame-lab-interaction-performance-baseline-run-v2', schemaVersion: 2 })
))), /queues exactes/);
assert.throws(() => aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((repetition) => (
  run(repetition, { source: { runtime: fixtureRuntime } })
))), /sans provenance/);
assert.throws(() => aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((repetition) => {
  const value = run(repetition);
  if (repetition === 5) value.source.build.outputsSha256 = 'c'.repeat(64);
  return value;
})), /build exécuté différent/);
assert.equal(summary.outcome.status, 'pass');
assert.equal(summary.protocol.repetitions, 5);
assert.equal(summary.statistics.fps.sampleCount, 10);
assert.equal(summary.statistics.fps.p50, 55);
assert.equal(summary.memory.estimatedWorkingSetMiB.p50, 128);

assert.throws(
  () => aggregateInteractionBaselineRuns([1, 2, 3, 4].map(run)),
  /exactement 5 répétitions/,
);
assert.throws(
  () => aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((value) => (
    value === 5 ? run(value, { source: { runtime: { value: 'different' } } }) : run(value)
  ))),
  /runtimeSourceSha256 diffère/,
);

const failed = aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((value) => (
  value === 3 ? run(value, { outcome: { status: 'fail', issues: ['device-lost'] } }) : run(value)
)));
assert.equal(failed.outcome.status, 'fail');
assert.deepEqual(failed.outcome.failedRepetitions, [3]);

assert.throws(
  () => aggregateInteractionBaselineRuns([1, 1, 1, 1, 1].map(run)),
  /sans doublon/,
);

const hiddenLoss = aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((value) => (
  value === 2
    ? run(value, {
      counters: {
        overloadFramesDelta: 0,
        droppedSimulationSecondsDelta: 0,
        deviceLost: true,
        rendererErrorCount: 0,
      },
      outcome: { status: 'pass', issues: [] },
    })
    : run(value)
)));
assert.equal(hiddenLoss.outcome.status, 'fail');
assert.deepEqual(hiddenLoss.outcome.failedRepetitions, [2]);
assert.ok(hiddenLoss.outcome.issues.includes('gpu-device-lost'));
assert.deepEqual(
  evaluateInteractionBaselineRun(run(2, {
    counters: {
      overloadFramesDelta: 0,
      droppedSimulationSecondsDelta: 0,
      deviceLost: true,
      rendererErrorCount: 0,
    },
  })).issues,
  ['gpu-device-lost'],
);

const silentFail = aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((value) => (
  value === 4 ? run(value, { outcome: { status: 'fail', issues: [] } }) : run(value)
)));
assert.equal(silentFail.outcome.status, 'fail');
assert.deepEqual(silentFail.outcome.failedRepetitions, [4]);
assert.ok(silentFail.outcome.issues.includes('run-4-failed'));

assert.equal(summarizeMetric([]).sampleCount, 0);
assert.equal(summarizeMetric([]).empty, true);
assert.equal(metricIsEmpty(summarizeMetric([])), true);
assert.equal(metricIsEmpty(summarizeMetric([16.7])), false);
assert.deepEqual(
  evaluateInteractionPerformanceBudget({
    fps: { p50: 60, sampleCount: 0 },
    frameIntervalMs: { p95: 0, sampleCount: 0 },
  }, 'balanced', 'stationary-emission').issues.toSorted(),
  ['fps-samples-empty', 'frame-interval-samples-empty'],
);

const matrixSummaries = Object.keys(INTERACTION_BASELINE_SCENARIOS).flatMap(
  (scenarioId) => INTERACTION_BASELINE_QUALITIES.map((quality) => (
    aggregateInteractionBaselineRuns([1, 2, 3, 4, 5].map((repetitionValue) => {
      const fixture = run(repetitionValue);
      return {
        ...fixture,
        protocol: {
          ...fixture.protocol,
          scenario: scenarioId,
          quality,
          performanceBudget: resolveInteractionPerformanceBudget(quality, scenarioId),
        },
        scenario: { id: scenarioId, label: scenarioId },
      };
    }))
  )),
);
const matrix = aggregateInteractionBaselineMatrix(matrixSummaries);
assert.equal(matrix.method, INTERACTION_BASELINE_MATRIX_METHOD);
assert.equal(matrix.outcome.status, 'pass');
assert.equal(matrix.cells.length, 16);
assert.equal(matrix.protocol.totalMeasuredWindows, 80);

const matrixWithSlowSafe = matrixSummaries.map((value, index) => (
  index === 0
    ? {
      ...value,
      statistics: {
        ...value.statistics,
        fps: { ...value.statistics.fps, p50: 20 },
      },
    }
    : value
));
assert.equal(aggregateInteractionBaselineMatrix(matrixWithSlowSafe).outcome.status, 'fail');
assert.throws(
  () => aggregateInteractionBaselineMatrix(matrixSummaries.slice(1)),
  /exactement 16 résumés/,
);

const electronRunnerSource = await readFile(
  new URL('./run-interaction-performance-baseline-electron.mjs', import.meta.url),
  'utf8',
);
const emptyScenarioSource = electronRunnerSource.slice(
  electronRunnerSource.indexOf("if (scenarioId === 'empty-volume')"),
  electronRunnerSource.indexOf("if (scenarioId === 'strong-turbulence')"),
);
assert.match(emptyScenarioSource, /button\[aria-label="Retirer"\]:visible/);
assert.doesNotMatch(emptyScenarioSource, /activeEmitterSlots/);

const rigidScenarioSource = electronRunnerSource.slice(
  electronRunnerSource.indexOf("if (scenarioId === 'closed-obstacle' || scenarioId === 'selected-rigid')"),
  electronRunnerSource.indexOf("if (scenarioId === 'eight-emitters')"),
);
assert.doesNotMatch(rigidScenarioSource, /\.check\(\)/);
assert.match(rigidScenarioSource, /collisionMotionActive === true/);
assert.match(rigidScenarioSource, /collisionStatus === 'ready'/);

console.log('[interaction-baseline:behavior] percentiles p99, empreinte comparable, garde 5× et agrégation vérifiés.');
