#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  buildGeometricCutCellFractionField,
  GEOMETRIC_CUT_CELL_METHOD,
} from '../src/volume/geometricCutCellFractions.ts';
import { voxelizeTriangleSoup } from '../src/volume/solidVoxelizer.ts';

function cubeTriangles(minimum, maximum) {
  const [x0, y0, z0] = minimum;
  const [x1, y1, z1] = maximum;
  const vertices = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  const faces = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [3, 7, 6], [3, 6, 2],
    [0, 4, 7], [0, 7, 3],
    [1, 2, 6], [1, 6, 5],
  ];
  return faces.flatMap((face) => face.flatMap((index) => vertices[index]));
}

function reverseTriangleSoup(values) {
  const reversed = [];
  for (let offset = 0; offset < values.length; offset += 9) {
    reversed.push(
      values[offset], values[offset + 1], values[offset + 2],
      values[offset + 6], values[offset + 7], values[offset + 8],
      values[offset + 3], values[offset + 4], values[offset + 5],
    );
  }
  return reversed;
}

function approx(actual, expected, tolerance, label) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} n'est pas dans ±${tolerance} de ${expected}`,
  );
}

const alignedTriangles = new Float32Array(cubeTriangles([2, 2, 2], [6, 6, 6]));
const aligned = buildGeometricCutCellFractionField({
  triangles: alignedTriangles,
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
});
assert.equal(aligned.metrics.method, GEOMETRIC_CUT_CELL_METHOD);
assert.equal(aligned.metrics.reliable, true);
assert.equal(aligned.metrics.partiallyFilledCellCount, 0);
assert.equal(aligned.metrics.fullySolidCellCount, 64);
approx(aligned.metrics.integratedSolidVolume, 64, 1e-9, 'volume du cube aligné');
approx(aligned.metrics.globalVolumeRelativeError ?? 1, 0, 1e-12, 'erreur relative du cube aligné');
assert.equal(aligned.metrics.inconsistentCellCount, 0);
assert.equal(aligned.metrics.clampedCellCount, 0);
assert.equal(aligned.metrics.faceMetrics.polygonBooleanAreaMethod,
  'vertical-decomposition-even-odd-or-union-v1');
assert.ok(aligned.metrics.faceMetrics.totalPolygonBooleanSegmentPairTests > 0);
assert.equal(aligned.metrics.packedConsistency.reliable, true);
assert.equal(aligned.metrics.packedConsistency.negativeDomainBoundaryFaceMismatchCount, 0);
assert.equal(aligned.metrics.packedConsistency.faceQuantization.withinHalfStepBound, true);
assert.equal(aligned.metrics.packedConsistency.fluidFractionQuantization.withinHalfStepBound, true);
assert.ok(aligned.metrics.packedConsistency.sourceManufacturedResidual.lInf < 1e-10);
assert.ok(Number.isFinite(aligned.metrics.packedConsistency.packedOperatorResidual.l2));

const shiftedTriangles = new Float32Array(cubeTriangles([2.25, 2.25, 2.25], [5.75, 5.75, 5.75]));
const shifted = buildGeometricCutCellFractionField({
  triangles: shiftedTriangles,
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
});
const shiftedVolume = 3.5 ** 3;
assert.equal(shifted.metrics.reliable, true);
assert.ok(shifted.metrics.partiallyFilledCellCount > 0);
approx(shifted.metrics.integratedSolidVolume, shiftedVolume, 1e-6, 'volume du cube décalé');
approx(shifted.metrics.globalVolumeRelativeError ?? 1, 0, 1e-6, 'erreur relative du cube décalé');
assert.ok([...shifted.solidFractions].some((value) => value > 0 && value < 1));
assert.ok(shifted.metrics.maximumAxisSpread < 1e-5);

const reversed = buildGeometricCutCellFractionField({
  triangles: new Float32Array(reverseTriangleSoup(cubeTriangles([2, 2, 2], [6, 6, 6]))),
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
});
assert.equal(reversed.metrics.reliable, true);
approx(reversed.metrics.integratedSolidVolume, 64, 1e-9, 'volume après inversion de winding');
assert.notEqual(reversed.metrics.orientationFlipped, aligned.metrics.orientationFlipped);

const outer = cubeTriangles([1, 1, 1], [7, 7, 7]);
const innerOpposite = reverseTriangleSoup(cubeTriangles([3, 3, 3], [5, 5, 5]));
const cavity = buildGeometricCutCellFractionField({
  triangles: new Float32Array([...outer, ...innerOpposite]),
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
});
assert.equal(cavity.metrics.reliable, true);
approx(cavity.metrics.integratedSolidVolume, (6 ** 3) - (2 ** 3), 1e-6, 'volume avec cavité');
assert.equal(cavity.fluidFractions[4 + 4 * 8 + 4 * 64], 1);

const integrated = voxelizeTriangleSoup({
  triangles: shiftedTriangles,
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  fillMode: 'closed',
  shellThickness: 0,
  closingIterations: 0,
  minimumComponentVoxels: 0,
  distanceBand: 8,
  faceApertureMode: 'geometric-cutcell',
  maxGeometricApertureCandidateTests: 4_000_000,
});
assert.equal(integrated.metrics.faceApertureRequestedMode, 'geometric-cutcell');
assert.equal(integrated.metrics.faceApertureMode, 'geometric-cutcell');
assert.equal(integrated.metrics.faceApertureMethod, GEOMETRIC_CUT_CELL_METHOD);
assert.equal(integrated.metrics.faceApertureFallbackApplied, false);
assert.equal(integrated.metrics.geometricCellVolumeReliable, true);
assert.ok(integrated.metrics.geometricCellVolumeTriangleCellTests > 0);
assert.ok(integrated.metrics.geometricCellVolumePartialCellCount > 0);
assert.equal(integrated.metrics.geometricFaceFractionMethod,
  'plane-contour-even-odd-boolean-union-shared-face-v2');
assert.equal(integrated.metrics.geometricFacePolygonBooleanMethod,
  'vertical-decomposition-even-odd-or-union-v1');
assert.ok(integrated.metrics.geometricFaceBooleanSegmentPairTests >= 0);
assert.equal(integrated.metrics.geometricPackedConsistencyReliable, true);
assert.ok(integrated.metrics.geometricPackedFaceMaximumError <= 0.5 / 255 + 2e-7);
assert.ok(integrated.metrics.geometricPackedFluidMaximumError <= 0.5 / 255 + 2e-7);
assert.ok(Number.isFinite(integrated.metrics.geometricPackedPressureResidualL2));
const alphaValues = [];
for (let offset = 3; offset < integrated.packedApertures.length; offset += 4) {
  alphaValues.push(integrated.packedApertures[offset]);
}
assert.ok(alphaValues.some((value) => value > 0 && value < 255));

const openPlane = new Float32Array([
  2, 2, 4,  6, 2, 4,  6, 6, 4,
  2, 2, 4,  6, 6, 4,  2, 6, 4,
]);
const openIntegrated = voxelizeTriangleSoup({
  triangles: openPlane,
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  fillMode: 'shell',
  shellThickness: 0,
  closingIterations: 0,
  minimumComponentVoxels: 0,
  distanceBand: 8,
  faceApertureMode: 'geometric-cutcell',
  maxGeometricApertureCandidateTests: 4_000_000,
});
assert.equal(openIntegrated.metrics.faceApertureRequestedMode, 'geometric-cutcell');
assert.equal(openIntegrated.metrics.faceApertureMode, 'sdf');
assert.equal(openIntegrated.metrics.faceApertureFallbackApplied, true);
assert.equal(openIntegrated.metrics.geometricCellVolumeReliable, false);
assert.match(openIntegrated.metrics.faceApertureFallbackReason ?? '', /ouvert|manifold|orientation/i);

const repeated = new Float32Array(alignedTriangles.length * 120);
for (let index = 0; index < 120; index += 1) {
  repeated.set(alignedTriangles, index * alignedTriangles.length);
}
assert.throws(() => buildGeometricCutCellFractionField({
  triangles: repeated,
  dimensions: [16, 16, 16],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  maximumTrianglePlaneTests: 1_000,
  maximumTriangleCellTests: 1_000,
}), /budget/i);

console.log('[geometric-cut-cells:behavior] Boolean-unioned shared geometric faces, divergence-theorem cell volumes, winding correction, nested cavity, RGBA8/operator consistency, packed solver integration, open-mesh fallback and candidate budgets verified.');
