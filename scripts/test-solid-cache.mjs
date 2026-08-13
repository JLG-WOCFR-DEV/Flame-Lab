#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  computeSolidVoxelizationCacheKey,
  SolidVoxelizationCache,
} from '../src/volume/SolidVoxelizationCache.ts';
import { SolidVoxelizerClient } from '../src/volume/SolidVoxelizerClient.ts';
import { voxelizeTriangleSoup } from '../src/volume/solidVoxelizer.ts';

const triangles = Float32Array.from([
  1, 1, 1, 3, 1, 1, 1, 3, 1,
  1, 1, 3, 1, 3, 3, 3, 1, 3,
]);
const request = {
  triangles,
  dimensions: [12, 12, 12],
  worldMinimum: [0, 0, 0],
  worldMaximum: [4, 4, 4],
  fillMode: 'shell',
  shellThickness: 0,
  closingIterations: 0,
  minimumComponentVoxels: 0,
  distanceBand: 4,
};

const keyA = computeSolidVoxelizationCacheKey(request);
const keyB = computeSolidVoxelizationCacheKey({ ...request, triangles: triangles.slice() });
assert.equal(keyA, keyB, 'identical requests must produce the same key');
assert.notEqual(
  keyA,
  computeSolidVoxelizationCacheKey({ ...request, closingIterations: 1 }),
  'geometry-affecting settings must change the key',
);
assert.notEqual(
  keyA,
  computeSolidVoxelizationCacheKey({
    ...request,
    faceApertureMode: 'geometric-supersampled',
    faceApertureSupersample: 2,
  }),
  'face-aperture construction mode must change the key',
);
const geometricKeyImplicit = computeSolidVoxelizationCacheKey({
  ...request,
  faceApertureMode: 'geometric-supersampled',
});
const geometricKeyExplicit = computeSolidVoxelizationCacheKey({
  ...request,
  faceApertureMode: 'geometric-supersampled',
  faceApertureSupersample: 2,
});
assert.equal(
  geometricKeyImplicit,
  geometricKeyExplicit,
  'implicit and explicit geometric 2x requests must share one cache key',
);
assert.equal(
  geometricKeyExplicit,
  computeSolidVoxelizationCacheKey({
    ...request,
    faceApertureMode: 'geometric-supersampled',
    faceApertureSupersample: 4,
  }),
  'unsupported geometric supersample values must canonicalize to the active 2x mode',
);

const contourKeyImplicit = computeSolidVoxelizationCacheKey({
  ...request,
  faceApertureMode: 'geometric-contour',
});
const contourKeyExplicit = computeSolidVoxelizationCacheKey({
  ...request,
  faceApertureMode: 'geometric-contour',
  faceApertureSupersample: 8,
});
assert.equal(
  contourKeyImplicit,
  contourKeyExplicit,
  'implicit and explicit geometric contour requests must share one cache key',
);
assert.notEqual(
  contourKeyImplicit,
  geometricKeyImplicit,
  'contour and occupancy-supersampled modes must not share a cache key',
);
assert.equal(
  contourKeyExplicit,
  computeSolidVoxelizationCacheKey({
    ...request,
    faceApertureMode: 'geometric-contour',
    faceApertureSupersample: 16,
  }),
  'unsupported contour sample metadata must canonicalize to the active 8-row mode',
);
assert.equal(
  keyA,
  computeSolidVoxelizationCacheKey({
    ...request,
    faceApertureMode: 'sdf',
    faceApertureSupersample: 4,
  }),
  'SDF requests must ignore irrelevant supersample metadata',
);
const moved = triangles.slice();
moved[0] += 0.001;
assert.notEqual(
  keyA,
  computeSolidVoxelizationCacheKey({ ...request, triangles: moved }),
  'triangle bits must participate in the key',
);

const result = voxelizeTriangleSoup(request);
const entryBytes = result.packedField.byteLength
  + result.packedGeometry.byteLength
  + result.packedApertures.byteLength
  + 4096;
const cache = new SolidVoxelizationCache(entryBytes * 2);
assert.equal(cache.get(keyA), null);
cache.set(keyA, result);
const restored = cache.get(keyA);
assert.ok(restored);
assert.notEqual(restored.packedField, result.packedField, 'cache get must isolate mutable arrays');
assert.deepEqual(restored.packedField, result.packedField);
assert.notEqual(restored.packedApertures, result.packedApertures, 'aperture cache get must isolate mutable arrays');
assert.deepEqual(restored.packedApertures, result.packedApertures);
restored.packedField[0] ^= 255;
restored.packedApertures[0] ^= 255;
const restoredAgain = cache.get(keyA);
assert.notEqual(restoredAgain.packedField[0], restored.packedField[0], 'cache storage must remain immutable');
assert.notEqual(restoredAgain.packedApertures[0], restored.packedApertures[0], 'aperture cache storage must remain immutable');

const keyC = computeSolidVoxelizationCacheKey({ ...request, distanceBand: 5 });
const keyD = computeSolidVoxelizationCacheKey({ ...request, distanceBand: 6 });
cache.set(keyC, voxelizeTriangleSoup({ ...request, distanceBand: 5 }));
cache.set(keyD, voxelizeTriangleSoup({ ...request, distanceBand: 6 }));
const stats = cache.getStats();
assert.ok(stats.entries <= 2, 'LRU cache must respect byte budget');
assert.ok(stats.evictions >= 1, 'LRU cache must evict oldest entries');
assert.ok(stats.hits >= 2);
assert.ok(stats.misses >= 1);

cache.clear();
assert.equal(cache.getStats().entries, 0);
assert.equal(cache.getStats().bytes, 0);

const client = new SolidVoxelizerClient({ cacheByteBudget: entryBytes * 3 });
const clientFirst = await client.voxelize(request);
const clientSecond = await client.voxelize({ ...request, triangles: triangles.slice() });
assert.equal(clientFirst.cacheHit, false);
assert.equal(clientSecond.cacheHit, true);
assert.equal(clientFirst.cacheKey, clientSecond.cacheKey);
assert.equal(clientSecond.buildMilliseconds, 0);
assert.ok(clientSecond.cacheStats.hits >= 1);
client.dispose();

console.log('[solid:cache] deterministic SHA-256 keys, immutable restores and LRU eviction confirmed.');
