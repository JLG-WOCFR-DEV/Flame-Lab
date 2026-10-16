import assert from 'node:assert/strict';
import { quadraticFlameWeights, reconstructFlameReference } from '../src/volume/flameReconstruction.ts';
for (let i = 0; i <= 1000; i++) {
  const d = i / 1000 - 0.5, weights = quadraticFlameWeights(d);
  assert(weights.every(w => w >= 0));
  assert(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-15);
  assert.deepEqual(weights, quadraticFlameWeights(-d).toReversed());
}
const grid = [5, 4, 3], constant = new Float32Array(60).fill(0.375);
for (const uvw of [[0, 0, 0], [1, 1, 1], [-1, 2, 0.7], [0.51, 0.39, 0.23]])
  assert(Math.abs(reconstructFlameReference(constant, grid, uvw) - 0.375) < 1e-15, 'Constant/edge replication');
const impulse = new Float32Array(60); impulse[2 + 5 * (2 + 4)] = 1;
assert.equal(reconstructFlameReference(impulse, grid, [2.5 / 5, 2.5 / 4, 1.5 / 3]), .75 ** 3);
for (const uvw of [[0, 0, 0], [.43, .52, .38], [1, 1, 1]]) {
  const value = reconstructFlameReference(impulse, grid, uvw); assert(value >= 0 && value <= 1);
}
assert.throws(() => quadraticFlameWeights(NaN));
assert.throws(() => reconstructFlameReference(new Float32Array(1), grid, [0, 0, 0]));
console.log('[flame-reconstruction] PASS: partition of unity, symmetry, constants, clamped edges, impulse and boundedness; CPU only.');
