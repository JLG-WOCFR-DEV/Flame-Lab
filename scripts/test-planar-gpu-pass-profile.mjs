import assert from 'node:assert/strict';
import {
  PLANAR_GPU_PASS_DEFAULT_SAMPLE_COUNT,
  PLANAR_GPU_PASS_PROFILE_METHOD,
  buildPlanarGpuPassProfile,
  clampPlanarGpuPassSampleCount,
  planarGpuPassSampleCountFromOptions,
} from '../src/diagnostics/planarGpuPassProfile.ts';

assert.equal(PLANAR_GPU_PASS_PROFILE_METHOD, 'planar-native-raf-median-v1');
assert.equal(PLANAR_GPU_PASS_DEFAULT_SAMPLE_COUNT, 5);
assert.equal(clampPlanarGpuPassSampleCount(9), 5);
assert.equal(clampPlanarGpuPassSampleCount(1), 1);
assert.equal(planarGpuPassSampleCountFromOptions(), 5);
assert.equal(planarGpuPassSampleCountFromOptions({ sampleCount: 1 }), 1);

const report = buildPlanarGpuPassProfile({
  samples: [
    { computeMs: 4, dispatches: 80, simulatedSeconds: 1 },
    { computeMs: 6, dispatches: 82, simulatedSeconds: 1.1 },
    { computeMs: 5, dispatches: 81, simulatedSeconds: 1.2 },
    { computeMs: 10, dispatches: 90, simulatedSeconds: 1.3 },
    { computeMs: 5.5, dispatches: 81, simulatedSeconds: 1.4 },
  ],
  sampleCount: 5,
  gridResolution: 768,
  pressureLevels: 8,
  canvasWidth: 1280,
  canvasHeight: 800,
  pixelRatio: 2,
});

assert.equal(report.method, PLANAR_GPU_PASS_PROFILE_METHOD);
assert.equal(report.backend, 'planar2d');
assert.equal(report.timestampSource, 'webgpu-timestamp-query-native');
assert.equal(report.captureMode, 'multi-sample-median');
assert.equal(report.sampleCount, 5);
assert.equal(report.interpretation.nativeRequestAnimationFrame, true);
assert.equal(report.interpretation.splitSubmissionPattern, false);
assert.equal(report.totalRenderMs, 0);
assert.equal(report.groups[0].id, 'mac-step');
assert.ok(report.totalComputeMs > 4 && report.totalComputeMs < 7);
assert.doesNotMatch(report.timestampSource, /three-r185/);
assert.ok(report.warnings.some((line) => /requestAnimationFrame|rAF/i.test(line)));

console.log('[planar-gpu-pass-profile:behavior] native rAF median ×5 report verified.');
