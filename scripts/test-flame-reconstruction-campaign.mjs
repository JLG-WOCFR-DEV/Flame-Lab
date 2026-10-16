import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluateFlameReconstructionCampaign } from './lib/flame-reconstruction-campaign.mjs';
// Actual retained GPU report: fixture use validates the evidence guard on CPU,
// and must never be presented as a new GPU execution.
const original = JSON.parse(await readFile(new URL('./fixtures/flame-reconstruction-report.json', import.meta.url), 'utf8'));
assert.equal(evaluateFlameReconstructionCampaign(original).status, 'fail', 'Cached-pass timing is not a complete-renderer proof');
// Synthetic timing validates the new guard; these values are not GPU measurements.
for (const bench of [...original.shapes.map(s => s.renderBenchmark), original.fullSupportRenderBenchmark]) {
  bench.method = 'held-field-raf-renderer-queue-bracket-v4';
  Object.assign(bench, { markersDisposed: true, pooledTimingUsed: false, perFrameReadback: false });
  let nextFrame = 0;
  for (const s of bench.samples) {
    const gpuMs = s.mode === 'linear' ? 1 : 1.2;
    s.frames = Array.from({ length: 30 }, () => {
      const frameId = ++nextFrame, begin = BigInt(frameId) * 5000000n;
      return { frameId, renderCalls: 3, gpuMs, queueMarkersNs: [begin.toString(), (begin + BigInt(Math.round(gpuMs * 1e6))).toString()] };
    });
    s.gpuMeanMs = s.frames.reduce((sum, f) => sum + f.gpuMs, 0) / 30;
  }
}
assert.equal(evaluateFlameReconstructionCampaign(original).status, 'no-go');
for (const corrupt of [
  r => { r.outcome.status = 'pass'; r.errors.push('Shader failed'); },
  r => { r.reconstructionProbes.cases[1].records[3].reference += .1; },
  r => { r.reconstructionProbes.cases[0].records.pop(); },
  r => { r.reconstructionProbes.cases[1].records[0].uploadedUVW[0] = .01; },
  r => { r.shapes[0].renderBenchmark.samples.pop(); },
  r => { r.shapes[0].renderBenchmark.samples[0].gpuMeanMs = NaN; },
  r => { r.shapes[0].renderBenchmark.samples[0].frames[0].renderCalls = 1; },
  r => { r.shapes[0].renderBenchmark.markersDisposed = false; },
  r => { r.shapes[0].renderBenchmark.pooledTimingUsed = true; },
  r => { r.shapes[0].renderBenchmark.samples[0].frames[0].queueMarkersNs[0] = '-1'; },
  r => { r.shapes[0].renderBenchmark.samples[0].frames[0].queueMarkersNs[1] = '0'; },
  r => { r.shapes[0].renderBenchmark.samples[0].frames[0].queueMarkersNs[1] = 'NaN'; },
  r => { r.shapes[0].renderBenchmark.samples[0].frames[0].frameId = 2; },
  r => { r.shapes[0].renderBenchmark.samples[0].gpuMeanMs = .01; },
  r => { r.shapes[0].renderBenchmark.samples[2].mode = 'linear'; },
  r => { r.shapes[0].renderBenchmark.memoryAfter.textures++; },
  r => { r.shapes[0].comparisonImages[1].rgbaSha256 = r.shapes[0].comparisonImages[0].rgbaSha256; },
  r => { r.fullSupportRenderBenchmark = null; },
]) { const report = structuredClone(original); corrupt(report); assert.equal(evaluateFlameReconstructionCampaign(report).status, 'fail'); }
const claimed = structuredClone(original);
claimed.reconstructionOutcome.status = 'pass';
assert.equal(evaluateFlameReconstructionCampaign(claimed).status, 'no-go', 'A claimed pass cannot overwrite measured cost');
console.log('[flame-reconstruction-campaign] PASS: cached-pass rejection, raw renderer frames, synthetic cost verdict, optical guard and allocation stability; CPU only.');
