/** Deterministic CPU-only checks for flame-lab-performance-session-v1. */
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  addPerformanceSessionMarker,
  appendPerformanceSessionSample,
  createPerformanceSession,
  finishPerformanceSession,
  PERFORMANCE_SESSION_METHOD,
} = await import(pathToFileURL(join(root, 'src/diagnostics/performanceSession.ts')).href);

function sample(overrides = {}) {
  return {
    backend: 'volume3d',
    quality: 'safe',
    phase: 'ready',
    fps: 60,
    frameCpuMs: 10,
    frameCpuP95Ms: 12,
    simulationCpuMs: 3,
    simulationCpuP95Ms: 4,
    renderCpuMs: 4,
    renderCpuP95Ms: 5,
    gpuTimingStatus: 'active',
    gpuComputeMs: 6,
    gpuComputeP95Ms: 8,
    gpuRenderMs: 14,
    gpuRenderP95Ms: 18,
    substeps: 2,
    dispatches: 30,
    overloadFrames: 2,
    droppedSimulationSeconds: 0.1,
    simulatedSeconds: 1,
    pressureIterations: 4,
    effectivePressureIterations: 4,
    raySteps: 32,
    effectiveRaySteps: 32,
    renderScale: 0.78,
    effectiveRenderScale: 0.78,
    ...overrides,
  };
}

let session = createPerformanceSession({ nowMs: 1_000, maxSamples: 3 });
session = appendPerformanceSessionSample(session, sample(), 1_000);
session = appendPerformanceSessionSample(session, sample({
  fps: 40,
  frameCpuMs: 20,
  frameCpuP95Ms: 24,
  overloadFrames: 5,
  droppedSimulationSeconds: 0.25,
  effectiveRaySteps: 24,
}), 2_000);
session = addPerformanceSessionMarker(session, 'Rotation caméra', 2_200);
session = appendPerformanceSessionSample(session, sample({
  quality: 'balanced',
  fps: 50,
  frameCpuMs: 15,
  frameCpuP95Ms: 18,
  overloadFrames: 7,
  droppedSimulationSeconds: 0.4,
}), 3_000);
session = appendPerformanceSessionSample(session, sample({
  backend: 'planar2d',
  quality: null,
  gpuTimingStatus: 'unavailable',
  gpuComputeMs: 0,
  gpuComputeP95Ms: 0,
  gpuRenderMs: 0,
  gpuRenderP95Ms: 0,
  dispatches: 55,
  overloadFrames: 1,
  droppedSimulationSeconds: 0.02,
}), 4_000);

const report = finishPerformanceSession(session, 5_000, {
  runtimeEvents: [{
    id: 1,
    capturedAt: new Date(2_500).toISOString(),
    capturedAtMs: 2_500,
    kind: 'control',
    scope: 'volume3d',
    message: 'Contrôle structurel · raySteps',
    detail: { value: 48 },
  }],
  timingSamples: [
    {
      capturedAt: new Date(2_500).toISOString(),
      capturedAtMs: 2_500,
      scope: 'volume.simulation-submit',
      durationMs: 2,
    },
    {
      capturedAt: new Date(2_600).toISOString(),
      capturedAtMs: 2_600,
      scope: 'volume.simulation-submit',
      durationMs: 6,
    },
  ],
});
assert.equal(report.method, PERFORMANCE_SESSION_METHOD, 'method');
assert.equal(report.durationMs, 4_000, 'duration');
assert.equal(report.totalSampleCount, 4, 'total sample count');
assert.equal(report.retainedSampleCount, 3, 'bounded retained sample count');
assert.equal(report.droppedSampleCount, 1, 'bounded buffer drops oldest');
assert.deepEqual(report.backends, ['volume3d', 'planar2d'], 'backend transition retained');
assert.deepEqual(report.qualities, ['safe', 'balanced'], 'quality list ignores null');
assert.equal(report.incidents.fpsUnder45Samples, 1, 'low-fps window');
assert.equal(report.incidents.overloadFramesDelta, 5, 'counter delta survives truncation');
assert(Math.abs(report.incidents.droppedSimulationSecondsDelta - 0.3) < 1e-9, 'drop delta');
assert(report.markers.some(({ kind }) => kind === 'manual'), 'manual marker');
assert(report.markers.some(({ kind }) => kind === 'backend'), 'backend marker');
assert(report.markers.some(({ kind }) => kind === 'quality'), 'quality marker');
assert(report.markers.some(({ kind }) => kind === 'budget'), 'budget marker');
assert(report.statistics.frameCpuMs.p50 === 15, 'retained median');
assert(report.warnings.some((warning) => /plusieurs backends/i.test(warning)), 'mixed backend warning');
assert(report.warnings.some((warning) => /retirée/i.test(warning)), 'bounded-buffer warning');
assert.equal(report.runtimeEvents.length, 1, 'runtime event correlation');
assert.equal(report.timingSamples.length, 2, 'raw User Timing samples retained');
assert.equal(report.timingSummaries[0].p50Ms, 4, 'timing summary median');
assert.equal(report.frameIntervals, null, 'exact rAF series is attached by the recorder, not the HUD window buffer');
assert(report.warnings.some((warning) => /intervalle rAF exact/i.test(warning)), 'missing exact series warning');

console.log('[performance-session:behavior] buffer borné, agrégats, deltas et marqueurs vérifiés.');
