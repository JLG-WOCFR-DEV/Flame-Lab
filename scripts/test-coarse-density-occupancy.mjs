import assert from 'node:assert/strict';
import {
  COARSE_DENSITY_BLOCK,
  COARSE_DENSITY_OCCUPANCY_METHOD,
  coarseDensityDimensions,
  coarseEmptyRejectThreshold,
  maxPoolDensityField,
} from '../src/volume/coarseDensityOccupancy.ts';

const dims = coarseDensityDimensions(64, 64, 128);
assert.equal(dims.method, COARSE_DENSITY_OCCUPANCY_METHOD);
assert.equal(dims.block, COARSE_DENSITY_BLOCK);
assert.deepEqual(dims.coarse, [16, 16, 32]);
assert.equal(dims.coarseCellCount, 16 * 16 * 32);

const fine = [8, 8, 8];
const density = new Float32Array(8 * 8 * 8);
// Single non-empty fine voxel at (5,5,5) → coarse cell (1,1,1) with block 4
density[5 + 8 * (5 + 8 * 5)] = 0.42;
const pooled = maxPoolDensityField({ density, fine, block: 4 });
assert.equal(pooled.grid.coarse[0], 2);
assert.ok(Math.abs(pooled.densityMax[1 + 2 * (1 + 2 * 1)] - 0.42) < 1e-5);
// All other coarse cells empty
let nonZero = 0;
for (const value of pooled.densityMax) {
  if (value > 0) nonZero += 1;
}
assert.equal(nonZero, 1);

assert.ok(coarseEmptyRejectThreshold(0.0005) > 0);
assert.ok(coarseEmptyRejectThreshold(0.0005) < 0.0005);

console.log('[coarse-density-occupancy:behavior] dimensions, max-pool emptiness and thresholds verified.');
