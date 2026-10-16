import assert from 'node:assert/strict';
import { evaluateFlameOpticalCampaign } from './flame-optical-campaign.mjs';
export function evaluateFlameReconstructionCampaign(report) {
  try {
    assert.equal(evaluateFlameOpticalCampaign(report).status, 'pass', 'Optical campaign failed');
    assert.equal(report.reconstructionProbes.method, 'quadratic-flame-explicit-gpu-reference-v1');
    assert.deepEqual(report.reconstructionProbes.grid, [64, 64, 128]);
    assert.deepEqual(report.reconstructionProbes.cases.map(c => c.pattern), ['constant', 'periodic']);
    let maxReferenceError = 0;
    for (const c of report.reconstructionProbes.cases) {
      assert.equal(c.records.length, 7);
      for (const r of c.records) {
        assert.deepEqual(r.uploadedUVW, r.uvw.map(Math.fround));
        assert(Number.isFinite(r.gpu) && r.gpu >= 0 && r.gpu <= 1);
        const error = Math.abs(r.gpu - r.reference); maxReferenceError = Math.max(error, maxReferenceError);
        assert(error <= 5e-7, 'GPU reconstruction differs from independent CPU reference');
      }
    }
    const results = [];
    for (const [name, bench] of [...report.shapes.map(c => [c.kind, c.renderBenchmark]), ['full', report.fullSupportRenderBenchmark]]) {
      assert.equal(bench.method, 'held-field-raf-renderer-queue-bracket-v4', 'Independent queue markers required');
      assert.equal(bench.markersDisposed, true); assert.equal(bench.pooledTimingUsed, false); assert.equal(bench.perFrameReadback, false);
      assert.equal(new Set(bench.samples.flatMap(s => s.frames.map(f => f.frameId))).size, 300, 'Repeated renderer frames across windows');
      assert.equal(bench.samples.length, 10); assert.equal(bench.raySteps, 40); assert.equal(bench.renderScale, .42);
      assert.deepEqual(bench.memoryBefore, bench.memoryAfter, 'Renderer allocations changed on uniform switch');
      const samples = mode => bench.samples.filter(s => s.mode === mode).map(s => {
        assert.equal(s.renders, 30); assert.equal(s.frames.length, 30);
        assert.equal(new Set(s.frames.map(f => f.frameId)).size, 30, 'Repeated renderer frame');
        for (const frame of s.frames) {
          assert(frame.renderCalls >= 3, 'Offscreen pass cached');
          assert(Number.isInteger(frame.frameId) && frame.frameId > 0);
          assert.equal(frame.queueMarkersNs.length, 2);
          assert(frame.queueMarkersNs.every(t => typeof t === 'string' && /^\d+$/.test(t)));
          const [begin, end] = frame.queueMarkersNs.map(BigInt);
          assert(begin > 0n && end > begin, name + ': invalid independent GPU markers');
          assert(Number.isFinite(frame.gpuMs) && frame.gpuMs > 0);
          assert(Math.abs(Number(end - begin) / 1e6 - frame.gpuMs) < 1e-9, 'Duration differs from raw queue markers');
        }
        const mean = s.frames.reduce((sum, f) => sum + f.gpuMs, 0) / 30;
        assert(Math.abs(s.gpuMeanMs - mean) < 1e-9, 'Summary does not match raw frames');
        return mean;
      }).sort((a,b) => a-b);
      const linear = samples('linear'), quadratic = samples('quadratic');
      assert.equal(linear.length, 5); assert.equal(quadratic.length, 5);
      for (let round = 0; round < 5; round++) assert.deepEqual(bench.samples.slice(round * 2, round * 2 + 2)
        .map(s => [s.round, s.mode]), (round % 2 ? ['quadratic', 'linear'] : ['linear', 'quadratic']).map(mode => [round, mode]));
      results.push({ name, linearMedianMs: linear[2], quadraticMedianMs: quadratic[2], ratio: quadratic[2] / linear[2] });
    }
    for (const item of report.shapes) {
      assert.deepEqual(item.comparisonImages.map(r => r.mode), ['linear', 'quadratic']);
      assert.notEqual(item.comparisonImages[0].rgbaSha256, item.comparisonImages[1].rgbaSha256, 'Filter has no visual effect');
    }
    // Predeclared promotion guard. A paid quality option can remain experimental.
    const acceptedCost = results.every(r => r.ratio <= 1.1);
    return { status: acceptedCost ? 'pass' : 'no-go', numericalParity: 'pass', maxReferenceError, results,
      costPromotionGate: acceptedCost ? 'pass' : 'no-go', visualReview: 'required', enabledByDefault: false };
  } catch (error) { return { status: 'fail', reason: error.message.split('\n')[0] }; }
}
