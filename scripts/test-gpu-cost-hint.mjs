import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { estimateGpuCostHint } = await import(
  pathToFileURL(join(root, 'src/workbench/gpuCostHint.ts')).href
);

const light = estimateGpuCostHint('safe', {
  raySteps: 20,
  renderScale: 0.5,
  pressureIterations: 2,
  simulationQuality: 0.5,
  temporalDenoise: false,
  denoise: false,
  bloom: true,
});
assert.equal(light.band, 'light', `expected light got ${light.band} score ${light.score}`);
assert.equal(light.compactLabel, 'léger');
assert.equal(light.label, 'GPU léger');

const survival = estimateGpuCostHint('low', {
  raySteps: 16,
  renderScale: 0.28,
  pressureIterations: 2,
  simulationQuality: 1,
  temporalDenoise: false,
  denoise: false,
  bloom: false,
});
assert.equal(survival.band, 'light');
assert.ok(survival.score <= light.score);

const heavy = estimateGpuCostHint('high', {
  raySteps: 48,
  renderScale: 0.9,
  pressureIterations: 12,
  simulationQuality: 1,
  temporalDenoise: true,
  denoise: true,
  bloom: true,
});
assert.equal(heavy.band, 'heavy', `expected heavy got ${heavy.band} score ${heavy.score}`);
assert.equal(heavy.compactLabel, 'lourd');
assert.ok(heavy.score > light.score);

console.log('[gpu-cost-hint:behavior] relative light/heavy bands verified.');
