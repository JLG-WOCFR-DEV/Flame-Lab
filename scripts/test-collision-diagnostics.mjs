#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  computeCollisionBoundaryDiagnostics,
  summarizeCollisionRebuildSamples,
} from '../src/diagnostics/collisionBoundaryDiagnostics.ts';
import { encodeVolumeFieldTexture } from '../src/volume/fieldMigration.ts';

const grid = [4, 4, 4];
const voxelCount = grid[0] * grid[1] * grid[2];

function voxelIndex(x, y, z) {
  return x + y * grid[0] + z * grid[0] * grid[1];
}

function createInput(velocityX) {
  const velocity = new Float32Array(voxelCount * 4);
  const dye = new Float32Array(voxelCount * 4);
  const divergence = new Float32Array(voxelCount * 4);
  const solidField = new Uint8Array(voxelCount * 4);
  const solidGeometry = new Uint8Array(voxelCount * 4);

  for (let z = 0; z < grid[2]; z += 1) {
    for (let y = 0; y < grid[1]; y += 1) {
      for (let x = 0; x < grid[0]; x += 1) {
        const voxel = voxelIndex(x, y, z);
        const base = voxel * 4;
        velocity[base] = velocityX;
        velocity[base + 1] = 0;
        velocity[base + 2] = 0;
        dye[base] = 1;
        dye[base + 1] = x < 2 ? 4 : 1;
        dye[base + 2] = 0.5;
        dye[base + 3] = 1;
        divergence[base] = x === 1 || x === 2 ? 0.25 : 0.05;

        const solid = x < 2;
        const boundary = x === 1 || x === 2;
        solidField[base] = solid ? 255 : 0;
        solidField[base + 1] = boundary ? 255 : 0;
        solidField[base + 2] = 128;
        solidField[base + 3] = solid ? 255 : 0;

        // Solid occupies the left half, so +X is the outward normal.
        solidGeometry[base] = 255;
        solidGeometry[base + 1] = 128;
        solidGeometry[base + 2] = 128;
        solidGeometry[base + 3] = boundary ? 255 : 0;
      }
    }
  }

  return {
    velocity: encodeVolumeFieldTexture(velocity, grid),
    dye: encodeVolumeFieldTexture(dye, grid),
    divergence: encodeVolumeFieldTexture(divergence, grid),
    solidField,
    solidGeometry,
    collisionGrid: grid,
    domainWorldSize: [4, 4, 4],
    capturedAtSimulationTime: 3.25,
    collisionRevision: 7,
    maximumSampleCount: 1_000,
    penetrationVelocityThreshold: 0.01,
  };
}

const inward = computeCollisionBoundaryDiagnostics(createInput(-2));
assert.equal(inward.schemaVersion, 1);
assert.deepEqual(inward.sampleStride, [1, 1, 1]);
assert.equal(inward.sampledCellCount, voxelCount);
assert.ok(inward.interfaceSampleCount > 0);
assert.ok(inward.interfaceAreaEstimate > 0);
assert.ok(inward.inwardNormalFluxEstimate > 0);
assert.equal(inward.outwardNormalFluxEstimate, 0);
assert.ok(inward.meanInwardNormalVelocity > 1.9);
assert.ok(inward.maximumInwardNormalVelocity > 1.9);
assert.ok(inward.penetrationSampleRatio > 0.99);
assert.ok(Math.abs(inward.smokeInsideSolidRatio - 0.5) < 0.02);
assert.ok(inward.velocityInsideSolidRms > 1.9);
assert.ok(inward.divergenceInterfaceLInf >= 0.249);
assert.equal(inward.nonFiniteVelocityComponentCount, 0);
assert.equal(inward.nonFiniteDyeComponentCount, 0);
assert.equal(inward.nonFiniteDivergenceSampleCount, 0);

const outward = computeCollisionBoundaryDiagnostics(createInput(2));
assert.equal(outward.inwardNormalFluxEstimate, 0);
assert.ok(outward.outwardNormalFluxEstimate > 0);
assert.equal(outward.penetrationSampleCount, 0);
assert.equal(outward.penetrationSampleRatio, 0);
assert.ok(outward.netNormalFluxEstimate > 0);

const samples = [
  {
    index: 1,
    cacheHit: false,
    totalMilliseconds: 30,
    extractionMilliseconds: 5,
    hashMilliseconds: 1,
    cacheRestoreMilliseconds: 0,
    voxelizationMilliseconds: 20,
    uploadMilliseconds: 4,
    collisionRevision: 8,
    solidVoxelCount: 10,
    triangleCount: 12,
    leakRisk: 'low',
  },
  {
    index: 2,
    cacheHit: true,
    totalMilliseconds: 8,
    extractionMilliseconds: 5,
    hashMilliseconds: 1,
    cacheRestoreMilliseconds: 1,
    voxelizationMilliseconds: 0,
    uploadMilliseconds: 1,
    collisionRevision: 9,
    solidVoxelCount: 10,
    triangleCount: 12,
    leakRisk: 'low',
  },
  {
    index: 3,
    cacheHit: true,
    totalMilliseconds: 10,
    extractionMilliseconds: 6,
    hashMilliseconds: 1,
    cacheRestoreMilliseconds: 1,
    voxelizationMilliseconds: 0,
    uploadMilliseconds: 2,
    collisionRevision: 10,
    solidVoxelCount: 10,
    triangleCount: 12,
    leakRisk: 'low',
  },
];
const stress = summarizeCollisionRebuildSamples({
  requestedIterations: 3,
  coldCache: true,
  revisionStart: 7,
  totalElapsedMilliseconds: 55,
  samples,
});
assert.equal(stress.completedIterations, 3);
assert.equal(stress.cacheHits, 2);
assert.equal(stress.cacheMisses, 1);
assert.equal(stress.revisionEnd, 10);
assert.equal(stress.totalMillisecondsMinimum, 8);
assert.equal(stress.totalMillisecondsP50, 10);
assert.equal(stress.totalMillisecondsP95, 30);
assert.equal(stress.totalMillisecondsMaximum, 30);
assert.equal(stress.samples.length, 3);
assert.notEqual(stress.samples[0], samples[0]);

console.log('[collision-validation:behavior] flux normal, pénétration, fumée solide, divergence et synthèse rebuild/cache vérifiés.');
