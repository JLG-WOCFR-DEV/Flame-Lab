/**
 * Blue-noise tile generator smoke tests (CPU, no browser).
 */
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { generateBlueNoiseField, BLUE_NOISE_TILE_SIZE } = await import(
  pathToFileURL(join(root, 'src/volume/blueNoise.ts')).href
);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const size = 32;
const field = generateBlueNoiseField(size, 42);
assert(field.length === size * size, 'length');
const mean = field.reduce((a, b) => a + b, 0) / field.length;
assert(Math.abs(mean - 0.5) < 0.02, `mean ~0.5 got ${mean}`);
const min = Math.min(...field);
const max = Math.max(...field);
assert(min >= 0 && max <= 1, 'range [0,1]');
// Adjacent pixel correlation should be lower than pure white noise expectation
// for a rough spatial check (not a full spectral proof).
let adjDiff = 0;
let adjCount = 0;
for (let y = 0; y < size; y += 1) {
  for (let x = 0; x < size - 1; x += 1) {
    adjDiff += Math.abs(field[y * size + x] - field[y * size + x + 1]);
    adjCount += 1;
  }
}
const meanAdj = adjDiff / adjCount;
// Rank-normalized blue noise typically has mean |Δ| around ~0.3–0.45 for neighbors.
assert(meanAdj > 0.15 && meanAdj < 0.55, `neighbor mean |Δ| out of band: ${meanAdj}`);
assert(BLUE_NOISE_TILE_SIZE === 64, 'default tile size');

console.log('[blue-noise:behavior] field stats and neighbor spacing verified.');
