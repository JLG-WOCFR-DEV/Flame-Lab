#!/usr/bin/env node

import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  closeBinarySolidSurface,
  createEmptySolidField,
  createEmptySolidGeometryField,
  createSolidDistanceGeometry,
  triangleIntersectsUnitVoxel,
  voxelizeTriangleSoup,
} from '../src/volume/solidVoxelizer.ts';

function triangleSoup(triangles) {
  return Float32Array.from(triangles.flat(2));
}

function cubeTriangles(minimum = 2, maximum = 6) {
  const v = {
    '000': [minimum, minimum, minimum],
    '001': [minimum, minimum, maximum],
    '010': [minimum, maximum, minimum],
    '011': [minimum, maximum, maximum],
    '100': [maximum, minimum, minimum],
    '101': [maximum, minimum, maximum],
    '110': [maximum, maximum, minimum],
    '111': [maximum, maximum, maximum],
  };
  const quad = (a, b, c, d) => [[v[a], v[b], v[c]], [v[a], v[c], v[d]]];
  return triangleSoup([
    ...quad('000', '100', '110', '010'),
    ...quad('001', '011', '111', '101'),
    ...quad('000', '001', '101', '100'),
    ...quad('010', '110', '111', '011'),
    ...quad('000', '010', '011', '001'),
    ...quad('100', '101', '111', '110'),
  ]);
}

const baseRequest = {
  triangles: cubeTriangles(),
  dimensions: [24, 24, 24],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  fillMode: 'closed',
  shellThickness: 0,
  distanceBand: 8,
};

assert.equal(
  triangleIntersectsUnitVoxel([0.1, 0.1, 0.5, 0.9, 0.1, 0.5, 0.1, 0.9, 0.5], 0, 0, 0),
  true,
  'triangle inside unit voxel should overlap',
);
assert.equal(
  triangleIntersectsUnitVoxel([2.1, 2.1, 2.5, 2.9, 2.1, 2.5, 2.1, 2.9, 2.5], 0, 0, 0),
  false,
  'distant triangle should not overlap',
);

const closed = voxelizeTriangleSoup(baseRequest);
assert.equal(closed.metrics.triangleCount, 12);
assert.ok(closed.metrics.surfaceVoxelCount > 0);
assert.ok(closed.metrics.interiorVoxelCount > 0, 'closed cube must have an interior');
assert.ok(closed.metrics.solidVoxelCount > closed.metrics.surfaceVoxelCount);
assert.equal(closed.metrics.likelyOpenMesh, false);
assert.equal(closed.metrics.boundaryContactVoxelCount, 0);
assert.equal(closed.packedField.length, 24 * 24 * 24 * 4);
assert.equal(closed.packedGeometry.length, 24 * 24 * 24 * 4);
assert.equal(closed.metrics.distanceMethod, 'euclidean-separable-edt');
assert.ok(closed.metrics.normalVoxelCount > 0);
assert.ok(closed.metrics.distanceBandWorld > 0);
assert.equal(closed.metrics.faceApertureMode, 'sdf');
assert.equal(closed.metrics.faceApertureMethod, 'sdf-shared-positive-faces-rgba8');
assert.equal(closed.metrics.faceApertureSupersample, 1);
assert.equal(closed.metrics.faceApertureSymmetryMismatchCount, 0);
assert.equal(closed.packedApertures.length, 24 * 24 * 24 * 4);
assert.ok(closed.metrics.faceSampleCount > 0);
assert.ok(closed.metrics.partiallyOpenFaceCount > 0);
assert.ok(closed.metrics.fullyClosedFaceCount > 0);
assert.ok(closed.metrics.fullyOpenFaceCount > 0);
assert.ok(closed.metrics.meanFaceOpenFraction > 0 && closed.metrics.meanFaceOpenFraction < 1);


const geometricApertures = voxelizeTriangleSoup({
  ...baseRequest,
  dimensions: [10, 10, 10],
  faceApertureMode: 'geometric-supersampled',
  faceApertureSupersample: 2,
  maxGeometricApertureCandidateTests: 20_000_000,
});
assert.equal(geometricApertures.metrics.faceApertureMode, 'geometric-supersampled');
assert.equal(
  geometricApertures.metrics.faceApertureMethod,
  'geometric-supersampled-occupancy-2x',
);
assert.equal(geometricApertures.metrics.faceApertureSupersample, 2);
assert.equal(geometricApertures.metrics.faceApertureVoxelCount, 20 * 20 * 20);
assert.ok(geometricApertures.metrics.faceApertureCandidateTests > 0);
assert.equal(geometricApertures.metrics.faceApertureSymmetryMismatchCount, 0);
assert.equal(geometricApertures.packedApertures.length, 10 * 10 * 10 * 4);
assert.ok(
  geometricApertures.metrics.warnings.some((warning) => warning.includes('géométriques expérimentales')),
);

const shell = voxelizeTriangleSoup({ ...baseRequest, fillMode: 'shell' });
assert.equal(shell.metrics.interiorVoxelCount, 0);
assert.equal(shell.metrics.solidVoxelCount, shell.metrics.surfaceVoxelCount);
assert.ok(shell.metrics.solidVoxelCount < closed.metrics.solidVoxelCount);

const thickShell = voxelizeTriangleSoup({
  ...baseRequest,
  fillMode: 'shell',
  shellThickness: 1,
});
assert.ok(thickShell.metrics.surfaceVoxelCount > shell.metrics.surfaceVoxelCount);

const binaryWithHole = new Uint8Array(7 * 7 * 7);
const binaryIndex = (x, y, z) => x + y * 7 + z * 49;
for (let z = 1; z <= 5; z += 1) {
  for (let y = 1; y <= 5; y += 1) {
    for (let x = 1; x <= 5; x += 1) binaryWithHole[binaryIndex(x, y, z)] = 1;
  }
}
binaryWithHole[binaryIndex(3, 3, 3)] = 0;
const closedHole = closeBinarySolidSurface(binaryWithHole, [7, 7, 7], 1);
assert.equal(closedHole.surface[binaryIndex(3, 3, 3)], 1, 'morphological closing must seal a one-voxel hole');
assert.ok(closedHole.changedVoxelCount >= 1);

const openPlane = voxelizeTriangleSoup({
  ...baseRequest,
  triangles: triangleSoup([
    [[2, 2, 4], [6, 2, 4], [6, 6, 4]],
    [[2, 2, 4], [6, 6, 4], [2, 6, 4]],
  ]),
});
assert.equal(openPlane.metrics.interiorVoxelCount, 0);
assert.equal(openPlane.metrics.likelyOpenMesh, true);
assert.ok(openPlane.metrics.warnings.some((warning) => warning.includes('intérieur fermé')));

const boundaryContact = voxelizeTriangleSoup({
  ...baseRequest,
  triangles: triangleSoup([
    [[0, 1, 1], [0, 7, 1], [0, 1, 7]],
  ]),
  fillMode: 'shell',
});
assert.ok(boundaryContact.metrics.boundaryContactVoxelCount > 0);
assert.ok(boundaryContact.metrics.warnings.some((warning) => warning.includes('frontière')));

const separatedComponents = voxelizeTriangleSoup({
  ...baseRequest,
  triangles: Float32Array.from([
    ...cubeTriangles(1, 3),
    ...triangleSoup([[[6.5, 6.5, 6.5], [6.8, 6.5, 6.5], [6.5, 6.8, 6.5]]]),
  ]),
  fillMode: 'shell',
  minimumComponentVoxels: 0,
});
assert.ok(separatedComponents.metrics.sourceSolidComponentCount >= 2);
const filteredComponents = voxelizeTriangleSoup({
  ...baseRequest,
  triangles: Float32Array.from([
    ...cubeTriangles(1, 3),
    ...triangleSoup([[[6.5, 6.5, 6.5], [6.8, 6.5, 6.5], [6.5, 6.8, 6.5]]]),
  ]),
  fillMode: 'shell',
  minimumComponentVoxels: 8,
});
assert.ok(filteredComponents.metrics.removedComponentCount >= 1);
assert.ok(filteredComponents.metrics.removedVoxelCount >= 1);
assert.ok(filteredComponents.metrics.solidComponentCount < filteredComponents.metrics.sourceSolidComponentCount);
assert.equal(filteredComponents.metrics.minimumComponentVoxels, 8);

const empty = createEmptySolidField([4, 5, 6]);
assert.equal(empty.length, 4 * 5 * 6 * 4);
for (let index = 0; index < empty.length; index += 4) {
  assert.equal(empty[index], 0);
  assert.equal(empty[index + 1], 0);
  assert.equal(empty[index + 2], 255);
  assert.equal(empty[index + 3], 0);
}


const emptyGeometry = createEmptySolidGeometryField([4, 5, 6]);
assert.equal(emptyGeometry.length, 4 * 5 * 6 * 4);
for (let index = 0; index < emptyGeometry.length; index += 4) {
  assert.equal(emptyGeometry[index], 128);
  assert.equal(emptyGeometry[index + 1], 128);
  assert.equal(emptyGeometry[index + 2], 128);
  assert.equal(emptyGeometry[index + 3], 0);
}

const singleOccupancy = new Uint8Array(7 * 7 * 7);
const singleIndex = (x, y, z) => x + y * 7 + z * 49;
singleOccupancy[singleIndex(3, 3, 3)] = 1;
const exactDistance = createSolidDistanceGeometry(
  singleOccupancy,
  [7, 7, 7],
  [0, 0, 0],
  [7, 7, 7],
  6,
);
assert.ok(
  Math.abs(exactDistance.signedDistance[singleIndex(4, 4, 4)] - (Math.SQRT2 + 0.5)) < 1e-5,
  'separable EDT must preserve diagonal Euclidean distance to the nearest voxel-boundary site',
);
assert.ok(
  Math.abs(exactDistance.signedDistance[singleIndex(6, 6, 6)] - (Math.sqrt(22) + 0.5)) < 1e-5,
  'separable EDT must preserve the diagonal distance to the nearest boundary site',
);
const normalOffset = singleIndex(4, 3, 3) * 3;
assert.ok(exactDistance.normals[normalOffset] > 0.99, 'outward normal must point away from the solid');
assert.ok(Math.abs(exactDistance.normals[normalOffset + 1]) < 1e-6);
assert.ok(Math.abs(exactDistance.normals[normalOffset + 2]) < 1e-6);
assert.equal(exactDistance.normalValidity[singleIndex(4, 3, 3)], 255);

const anisotropicOccupancy = new Uint8Array(6 * 4 * 4);
const anisotropicIndex = (x, y, z) => x + y * 6 + z * 24;
for (let z = 0; z < 4; z += 1) {
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x <= 1; x += 1) anisotropicOccupancy[anisotropicIndex(x, y, z)] = 1;
  }
}
const anisotropic = createSolidDistanceGeometry(
  anisotropicOccupancy,
  [6, 4, 4],
  [0, 0, 0],
  [12, 4, 4],
  8,
);
assert.deepEqual(anisotropic.cellSize, [2, 1, 1]);
assert.equal(anisotropic.minimumCellSize, 1);
assert.ok(
  Math.abs(anisotropic.signedDistance[anisotropicIndex(4, 2, 2)] - 4.5) < 1e-5,
  'EDT must use world-space anisotropic cell metrics',
);

const deterministicA = voxelizeTriangleSoup(baseRequest);
const deterministicB = voxelizeTriangleSoup(baseRequest);
const hash = (value) => createHash('sha256').update(value).digest('hex');
assert.equal(hash(deterministicA.packedField), hash(deterministicB.packedField));
assert.equal(hash(deterministicA.packedGeometry), hash(deterministicB.packedGeometry));
assert.equal(hash(deterministicA.packedApertures), hash(deterministicB.packedApertures));
assert.deepEqual(deterministicA.metrics, deterministicB.metrics);

const [nx, ny] = closed.dimensions;
const at = (x, y, z, channel) => closed.packedField[(x + y * nx + z * nx * ny) * 4 + channel];
assert.ok(at(12, 12, 12, 0) > 0, 'cube center must be occupied');
assert.ok(at(12, 12, 12, 2) < 128, 'inside signed distance must be negative');
assert.ok(at(12, 12, 12, 3) > 128, 'solid center must expose a high solid fraction');
assert.equal(at(1, 1, 1, 0), 0, 'outside cell must be empty');
assert.ok(at(1, 1, 1, 2) > 128, 'outside signed distance must be positive');
assert.equal(at(1, 1, 1, 3), 0, 'far outside cell must have zero solid fraction');

assert.throws(() => voxelizeTriangleSoup({
  ...baseRequest,
  dimensions: [64, 64, 64],
  triangles: triangleSoup([
    [[0, 0, 0], [8, 8, 0], [8, 0, 8]],
  ]),
  maxCandidateTests: 100_000,
}), /Budget de voxelisation dépassé/);

console.log('[solid:behavior] SAT, fill modes, anisotropic Euclidean EDT, normals, sub-voxel fraction, face apertures and budgets confirmed.');
