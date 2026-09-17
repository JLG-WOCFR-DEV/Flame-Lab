#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  WEBGPU_COPY_BYTES_PER_ROW_ALIGNMENT,
  alignTo,
  assertVolumeFieldSnapshot,
  assertVolumeFieldTextureSnapshot,
  decodeVolumeFieldTexture,
  encodeVolumeFieldTexture,
  float32ToFloat16Bits,
  expectedVolumeSnapshotByteLength,
  halfFloatToNumber,
  migrateVolumeFieldSnapshot,
  numberToHalfFloat,
  packVolumeFieldTexture,
  promoteR32FloatReadbackToRgba16f,
  resampleVolumeFieldTextureNearest,
  unpackVolumeFieldTexture,
  volumeSnapshotBytesPerRow,
} from '../src/volume/fieldMigration.ts';

assert.equal(alignTo(0, 256), 0);
assert.equal(alignTo(1, 256), 256);
assert.equal(alignTo(256, 256), 256);
assert.equal(volumeSnapshotBytesPerRow(2), WEBGPU_COPY_BYTES_PER_ROW_ALIGNMENT);
assert.equal(volumeSnapshotBytesPerRow(2, 4), WEBGPU_COPY_BYTES_PER_ROW_ALIGNMENT);
assert.equal(expectedVolumeSnapshotByteLength([2, 3, 4]), 256 * 3 * 4);

{
  const grid = [2, 1, 1];
  const srcBytesPerRow = volumeSnapshotBytesPerRow(2, 4);
  const native = new ArrayBuffer(srcBytesPerRow);
  const view = new DataView(native);
  view.setFloat32(0, 1.25, true);
  view.setFloat32(4, -2.5, true);
  const promoted = promoteR32FloatReadbackToRgba16f(native, grid, srcBytesPerRow);
  assertVolumeFieldTextureSnapshot(promoted);
  const decoded = decodeVolumeFieldTexture(promoted);
  assert.ok(Math.abs(decoded[0] - 1.25) < 1e-3, 'r32float→RGBA16F preserves 1.25');
  assert.ok(Math.abs(decoded[4] + 2.5) < 1e-3, 'r32float→RGBA16F preserves -2.5');
}

for (const value of [0, -0, 1, -2, 0.5, 6.25, 65_504, 1e-4]) {
  const roundTrip = halfFloatToNumber(numberToHalfFloat(value));
  const tolerance = Math.max(1e-7, Math.abs(value) * 0.0015);
  assert.ok(Math.abs(roundTrip - value) <= tolerance, `half-float round trip ${value} -> ${roundTrip}`);
}
assert.equal(halfFloatToNumber(0x3c00), 1);
assert.equal(numberToHalfFloat(Infinity), 0x7bff, 'non-finite values are clamped to finite half-float range');

assert.equal(
  float32ToFloat16Bits(2 ** -14 - 2 ** -26),
  0x0400,
  'subnormal→normal boundary carry must round up to the smallest normal, not zero',
);
assert.equal(
  float32ToFloat16Bits(-(2 ** -14 - 2 ** -26)),
  0x8400,
  'subnormal→normal boundary carry preserves sign',
);
assert.equal(
  float32ToFloat16Bits(2 ** -24),
  0x0001,
  'smallest subnormal is preserved',
);
assert.equal(
  float32ToFloat16Bits(2 ** -25),
  0x0000,
  'below half-precision subnormal resolution flushes to zero',
);

const half = numberToHalfFloat;
const conservativeVelocity = packVolumeFieldTexture(new Uint16Array([
  half(1), half(2), half(3), half(0),
  half(3), half(4), half(5), half(0),
]), [2, 1, 1]);
const conservativeDye = packVolumeFieldTexture(new Uint16Array([
  half(1), half(4), half(2), half(1),
  half(3), half(2), half(6), half(1),
]), [2, 1, 1]);
const conservativeSource = {
  format: 'rgba16float',
  sourceGrid: [2, 1, 1],
  domainWorldSize: [2, 1, 1],
  capturedAtSimulationTime: 2.5,
  velocity: conservativeVelocity,
  dye: conservativeDye,
};

for (const mode of ['stretch', 'conservative']) {
  for (const targetGrid of [[2, 1, 1], [1, 1, 1]]) {
    const withFuel = migrateVolumeFieldSnapshot({
      ...conservativeSource, dyeLayout: 'density-temperature-age-visual-fuel-v1',
    }, targetGrid, mode);
    const legacy = migrateVolumeFieldSnapshot(conservativeSource, targetGrid, mode);
    assert.equal(withFuel.snapshot.dyeLayout, 'density-temperature-age-visual-fuel-v1');
    assert.deepEqual(withFuel.report, legacy.report, 'fuel metadata must not alter smoke mass or remapping');
    assert.deepEqual(withFuel.snapshot.dye.data, legacy.snapshot.dye.data);
  }
}

const conservativeResult = migrateVolumeFieldSnapshot(
  conservativeSource,
  [1, 1, 1],
  'conservative',
  { targetWorldSize: [2, 1, 1] },
);
assert.equal(conservativeResult.report.mode, 'conservative');
assert.ok(conservativeResult.report.relativeSmokeMassErrorAfter < 0.002);
assert.ok(conservativeResult.report.relativeSmokeMassErrorAfter
  <= conservativeResult.report.relativeSmokeMassErrorBefore + 1e-9);
assert.ok(Math.abs(conservativeResult.report.sourceSmokeMass - 4) < 1e-6);
assert.ok(Math.abs(conservativeResult.report.targetSmokeMassAfterCorrection - 4) < 0.01);
const conservativeDecodedDye = decodeVolumeFieldTexture(conservativeResult.snapshot.dye);
assert.ok(Math.abs(conservativeDecodedDye[0] - 2) < 0.005, 'density average should preserve integrated mass');
assert.ok(conservativeDecodedDye[1] >= 2 && conservativeDecodedDye[1] <= 4, 'temperature remains bounded');
assert.ok(conservativeDecodedDye[2] >= 2 && conservativeDecodedDye[2] <= 6, 'age remains bounded');

const conservativeUpsample = migrateVolumeFieldSnapshot(
  conservativeSource,
  [4, 1, 1],
  'conservative',
  { targetWorldSize: [2, 1, 1] },
);
assert.ok(conservativeUpsample.report.relativeSmokeMassErrorAfter < 0.002);
assert.ok(conservativeUpsample.report.targetDensityMin >= -1e-7);
assert.ok(conservativeUpsample.report.targetTemperatureMin
  >= conservativeUpsample.report.sourceTemperatureMin - 0.01);
assert.ok(conservativeUpsample.report.targetTemperatureMax
  <= conservativeUpsample.report.sourceTemperatureMax + 0.01);

// Same grid but a doubled physical volume must still correct density in conservative mode.
const conservativeWorldResize = migrateVolumeFieldSnapshot(
  conservativeSource,
  [2, 1, 1],
  'conservative',
  { targetWorldSize: [4, 1, 1] },
);
assert.equal(conservativeWorldResize.report.mode, 'conservative');
assert.ok(conservativeWorldResize.report.relativeSmokeMassErrorAfter < 0.002);
assert.ok(conservativeWorldResize.report.targetDensityMax <= 1.51);



function deterministicField(
  grid,
  worldSize,
  seed,
) {
  const voxelCount = grid[0] * grid[1] * grid[2];
  const velocityValues = new Float32Array(voxelCount * 4);
  const dyeValues = new Float32Array(voxelCount * 4);
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
  for (let voxel = 0; voxel < voxelCount; voxel += 1) {
    const base = voxel * 4;
    velocityValues[base] = (random() - 0.5) * 4;
    velocityValues[base + 1] = (random() - 0.5) * 4;
    velocityValues[base + 2] = (random() - 0.5) * 4;
    velocityValues[base + 3] = 0;
    dyeValues[base] = random() * 8;
    dyeValues[base + 1] = random() * 10;
    dyeValues[base + 2] = random() * 5;
    dyeValues[base + 3] = 1;
  }
  return {
    format: 'rgba16float',
    sourceGrid: grid,
    domainWorldSize: worldSize,
    capturedAtSimulationTime: 0,
    velocity: encodeVolumeFieldTexture(velocityValues, grid),
    dye: encodeVolumeFieldTexture(dyeValues, grid),
  };
}

for (const [index, testCase] of [
  { sourceGrid: [3, 4, 5], sourceWorld: [3, 4, 5], targetGrid: [7, 6, 4], targetWorld: [3, 4, 5] },
  { sourceGrid: [7, 5, 3], sourceWorld: [14, 5, 1.5], targetGrid: [2, 3, 4], targetWorld: [14, 5, 1.5] },
  { sourceGrid: [4, 4, 4], sourceWorld: [8, 8, 8], targetGrid: [9, 7, 5], targetWorld: [4, 12, 6] },
  { sourceGrid: [9, 3, 7], sourceWorld: [9, 3, 7], targetGrid: [3, 8, 2], targetWorld: [18, 6, 14] },
].entries()) {
  const result = migrateVolumeFieldSnapshot(
    deterministicField(testCase.sourceGrid, testCase.sourceWorld, 1_234 + index),
    testCase.targetGrid,
    'conservative',
    { targetWorldSize: testCase.targetWorld },
  );
  assert.ok(Number.isFinite(result.report.relativeSmokeMassErrorAfter));
  assert.ok(
    result.report.relativeSmokeMassErrorAfter < 0.005,
    `deterministic conservative case ${index}: ${result.report.relativeSmokeMassErrorAfter}`,
  );
  assert.ok(result.report.targetDensityMin >= -1e-6);
  assert.ok(result.report.targetTemperatureMin >= result.report.sourceTemperatureMin - 0.02);
  assert.ok(result.report.targetTemperatureMax <= result.report.sourceTemperatureMax + 0.02);
}

const sourcePacked = new Uint16Array([
  1, 2, 3, 4,
  10, 20, 30, 40,
]);
const source = packVolumeFieldTexture(sourcePacked, [2, 1, 1]);
assert.deepEqual([...unpackVolumeFieldTexture(source)], [...sourcePacked]);

const upsampled = resampleVolumeFieldTextureNearest(source, [4, 1, 1]);
assert.deepEqual([...unpackVolumeFieldTexture(upsampled)], [
  1, 2, 3, 4,
  1, 2, 3, 4,
  10, 20, 30, 40,
  10, 20, 30, 40,
]);

const fourVoxels = packVolumeFieldTexture(new Uint16Array([
  1, 1, 1, 1,
  2, 2, 2, 2,
  3, 3, 3, 3,
  4, 4, 4, 4,
]), [4, 1, 1]);
const downsampled = resampleVolumeFieldTextureNearest(fourVoxels, [2, 1, 1]);
assert.deepEqual([...unpackVolumeFieldTexture(downsampled)], [
  2, 2, 2, 2,
  4, 4, 4, 4,
]);

const direct = migrateVolumeFieldSnapshot({
  format: 'rgba16float',
  sourceGrid: [2, 1, 1],
  domainWorldSize: [2, 1, 1],
  capturedAtSimulationTime: 0,
  velocity: source,
  dye: source,
}, [2, 1, 1], 'stretch', { targetWorldSize: [2, 1, 1] });
assert.equal(direct.report.mode, 'direct');
assert.notEqual(direct.snapshot.velocity.data, source.data, 'same-grid migration must clone the ArrayBuffer');
new Uint8Array(direct.snapshot.velocity.data)[0] ^= 0xff;
assert.notEqual(new Uint8Array(direct.snapshot.velocity.data)[0], new Uint8Array(source.data)[0]);

assert.throws(
  () => assertVolumeFieldTextureSnapshot({ ...source, bytesPerRow: 16 }),
  /aligné|trop petit/,
);
assert.throws(
  () => assertVolumeFieldTextureSnapshot({ ...source, data: source.data.slice(0, -1) }),
  /tronqué/,
);
assert.throws(
  () => packVolumeFieldTexture(new Uint16Array(3), [1, 1, 1]),
  /incohérent/,
);
assert.throws(
  () => assertVolumeFieldSnapshot({
    format: 'rgba16float',
    sourceGrid: [2, 1, 1],
    capturedAtSimulationTime: 0,
    velocity: source,
    dye: packVolumeFieldTexture(new Uint16Array(4), [1, 1, 1]),
  }),
  /même grille source/,
);
assert.throws(
  () => assertVolumeFieldSnapshot({
    format: 'rgba16float',
    sourceGrid: [2, 1, 1],
    capturedAtSimulationTime: -1,
    velocity: source,
    dye: source,
  }),
  /Temps de simulation/,
);

console.log('[field-migration:behavior] alignement, RGBA16F, nearest bit-exact et migrations conservatrices déterministes de masse vérifiés.');
