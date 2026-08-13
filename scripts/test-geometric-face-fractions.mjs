#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  buildGeometricFaceFractionField,
  buildSdfFaceFractionFieldFromPackedSolid,
  buildSharedFaceFractionFieldFromPackedApertures,
  compareGeometricAndCandidateFaceFractions,
  compareGeometricAndSdfFaceFractions,
  GEOMETRIC_FACE_FRACTION_METHOD,
} from '../src/volume/geometricFaceFractions.ts';
import { GeometricFaceFractionClient } from '../src/volume/GeometricFaceFractionClient.ts';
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

function faceXIndex(xFace, y, z, dimensions) {
  return xFace + (dimensions[0] + 1) * (y + dimensions[1] * z);
}

const alignedTriangles = new Float32Array(cubeTriangles([-1, -1, -1], [1, 1, 1]));
const aligned = buildGeometricFaceFractionField({
  triangles: alignedTriangles,
  dimensions: [4, 4, 4],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
assert.equal(aligned.metrics.method, GEOMETRIC_FACE_FRACTION_METHOD);
assert.deepEqual(aligned.dimensions, [4, 4, 4]);
assert.equal(aligned.openX.length, 5 * 4 * 4);
assert.equal(aligned.openY.length, 4 * 5 * 4);
assert.equal(aligned.openZ.length, 4 * 4 * 5);
assert.equal(aligned.metrics.partiallyOpenFaceCount, 0);
assert.equal(aligned.metrics.fullyClosedFaceCount, 36);
assert.equal(aligned.metrics.closedLoopCount, 9);
assert.equal(aligned.metrics.openChainComponentCount, 0);
assert.equal(aligned.metrics.reliableClosedManifoldReference, true);
assert.equal(aligned.openX[faceXIndex(2, 1, 1, aligned.dimensions)], 0);
assert.equal(aligned.openX[faceXIndex(0, 1, 1, aligned.dimensions)], 1);

const invalidAugmentedTriangles = new Float32Array([
  ...alignedTriangles,
  Number.NaN, 0, 0,  0, 0, 0,  0, 0, 0,
]);
const invalidAugmented = buildGeometricFaceFractionField({
  triangles: invalidAugmentedTriangles,
  dimensions: [4, 4, 4],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
assert.equal(invalidAugmented.metrics.skippedTriangleCount, 1);
assert.equal(invalidAugmented.metrics.reliableClosedManifoldReference, false);

const shiftedTriangles = new Float32Array(cubeTriangles([-0.75, -1, -1], [1.25, 1, 1]));
const shifted = buildGeometricFaceFractionField({
  triangles: shiftedTriangles,
  dimensions: [4, 4, 4],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
assert.ok(shifted.metrics.partiallyOpenFaceCount > 0);
const shiftedFractions = new Set(
  [...shifted.openX, ...shifted.openY, ...shifted.openZ].map((value) => value.toFixed(3)),
);
assert.ok(shiftedFractions.has('0.250'));
// The exact Boolean reconstruction removes the former 0.5 artefact caused by
// signed/clamped double counting at contour/coplanar overlaps.
assert.ok(!shiftedFractions.has('0.500'));
assert.ok(shiftedFractions.has('0.750'));

const hollowTriangles = new Float32Array([
  ...cubeTriangles([-1.5, -1.5, -1.5], [1.5, 1.5, 1.5]),
  ...cubeTriangles([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]),
]);
const hollow = buildGeometricFaceFractionField({
  triangles: hollowTriangles,
  dimensions: [8, 8, 8],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
assert.equal(hollow.metrics.openChainComponentCount, 0);
assert.equal(hollow.metrics.nonManifoldNodeCount, 0);
assert.ok(hollow.metrics.closedLoopCount > aligned.metrics.closedLoopCount);
// On the central X plane, the inner contour is a hole and must remain open.
assert.equal(hollow.openX[faceXIndex(4, 3, 3, hollow.dimensions)], 1);
// The shell around the hole remains blocked.
assert.equal(hollow.openX[faceXIndex(4, 2, 3, hollow.dimensions)], 0);

const openTriangle = new Float32Array([
  -1.5, -1.5, -1.5,
  1.5, 1.5, -1.5,
  1.5, -1.5, 1.5,
]);
const openReference = buildGeometricFaceFractionField({
  triangles: openTriangle,
  dimensions: [8, 8, 8],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
assert.ok(openReference.metrics.openChainComponentCount > 0);
assert.equal(openReference.metrics.reliableClosedManifoldReference, false);
assert.ok(openReference.metrics.warnings.some((warning) => warning.includes('ouverte')));

const voxelized = voxelizeTriangleSoup({
  triangles: alignedTriangles,
  dimensions: [8, 8, 8],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
  fillMode: 'closed',
  shellThickness: 0,
  closingIterations: 0,
  minimumComponentVoxels: 0,
  distanceBand: 8,
});
const geometric8 = buildGeometricFaceFractionField({
  triangles: alignedTriangles,
  dimensions: [8, 8, 8],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
const sdf8 = buildSdfFaceFractionFieldFromPackedSolid(
  voxelized.packedField,
  [8, 8, 8],
  [-2, -2, -2],
  [2, 2, 2],
  voxelized.metrics.distanceBandWorld,
);
const comparison = compareGeometricAndSdfFaceFractions(geometric8, sdf8);
assert.equal(comparison.faceCount, 3 * 9 * 8 * 8);
assert.ok(Number.isFinite(comparison.meanAbsoluteError));
assert.ok(Number.isFinite(comparison.rootMeanSquareError));
assert.ok(comparison.maximumAbsoluteError >= comparison.meanAbsoluteError);
assert.ok(comparison.withinFivePercentRatio >= 0 && comparison.withinFivePercentRatio <= 1);
assert.equal(comparison.interpretation.runtimeSolverIntegration, true);
assert.equal(comparison.interpretation.coplanarOverlapUsesBooleanUnion, true);
assert.equal(comparison.interpretation.contourCoplanarCombinationUsesBooleanOr, true);

const activePacked = buildSharedFaceFractionFieldFromPackedApertures(
  voxelized.packedApertures,
  [8, 8, 8],
);
const activeComparison = compareGeometricAndCandidateFaceFractions(
  geometric8,
  activePacked,
  voxelized.metrics.faceApertureMethod,
);
assert.equal(activeComparison.faceCount, comparison.faceCount);
assert.equal(activeComparison.candidateRole, 'active-solver');
assert.equal(activeComparison.candidateMethod, voxelized.metrics.faceApertureMethod);
assert.ok(Number.isFinite(activeComparison.meanAbsoluteError));
assert.ok(Number.isFinite(activeComparison.rootMeanSquareError));
assert.ok(activeComparison.withinFivePercentRatio >= 0 && activeComparison.withinFivePercentRatio <= 1);
assert.equal(activePacked.openX[faceXIndex(0, 1, 1, activePacked.dimensions)], 1);

const coplanarSquare = new Float32Array([
  0, -1, -1,  0, 1, -1,  0, 1, 1,
  0, -1, -1,  0, 1, 1,   0, -1, 1,
  // Duplicate coverage must be clamped rather than exceed one.
  0, -1, -1,  0, 1, -1,  0, 1, 1,
  0, -1, -1,  0, 1, 1,   0, -1, 1,
]);
const coplanarReference = buildGeometricFaceFractionField({
  triangles: coplanarSquare,
  dimensions: [4, 4, 4],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
assert.equal(coplanarReference.metrics.coplanarTriangleCount, 4);
assert.equal(coplanarReference.openX[faceXIndex(2, 1, 1, coplanarReference.dimensions)], 0);
assert.ok([...coplanarReference.openX].every((value) => value >= 0 && value <= 1));
assert.ok(coplanarReference.metrics.warnings.some((warning) => warning.includes('union booléenne')));
assert.equal(coplanarReference.metrics.coplanarOverlapFaceCount, 4);
assert.ok(Math.abs(coplanarReference.metrics.coplanarUnionAreaSaved - 4) < 1e-9);
assert.ok(coplanarReference.metrics.totalPolygonBooleanSegmentPairTests > 0);
assert.equal(coplanarReference.metrics.maximumPolygonsPerBooleanFace, 4);


const repeatedCoplanarSquare = new Float32Array(coplanarSquare.length * 12);
for (let index = 0; index < 12; index += 1) {
  repeatedCoplanarSquare.set(coplanarSquare, index * coplanarSquare.length);
}
const deduplicatedReference = buildGeometricFaceFractionField({
  triangles: repeatedCoplanarSquare,
  dimensions: [4, 4, 4],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
  maximumPolygonBooleanSegmentPairTests: 1_000,
});
assert.equal(deduplicatedReference.openX[faceXIndex(2, 1, 1, deduplicatedReference.dimensions)], 0);
assert.ok(deduplicatedReference.metrics.coplanarUnionAreaSaved > coplanarReference.metrics.coplanarUnionAreaSaved);

const uniqueOverlappingPatches = [];
for (let index = 0; index < 20; index += 1) {
  const shift = index * 0.0075;
  uniqueOverlappingPatches.push(
    0, -1 + shift, -1,  0, 1, -1 + shift,  0, 1 - shift, 1,
    0, -1 + shift, -1,  0, 1 - shift, 1,  0, -1, 1 - shift,
  );
}
assert.throws(() => buildGeometricFaceFractionField({
  triangles: new Float32Array(uniqueOverlappingPatches),
  dimensions: [4, 4, 4],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
  maximumPolygonBooleanSegmentPairTests: 1_000,
}), /budget|union polygonale/i);

const cancellableClient = new GeometricFaceFractionClient();
const cancelledBuild = cancellableClient.build({
  triangles: hollowTriangles,
  dimensions: [24, 24, 24],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
cancellableClient.cancel('Test d’annulation.');
await assert.rejects(cancelledBuild, (error) => error?.name === 'AbortError');
cancellableClient.dispose();

const repeatedTriangles = new Float32Array(100 * openTriangle.length);
for (let index = 0; index < 100; index += 1) repeatedTriangles.set(openTriangle, index * openTriangle.length);
assert.throws(() => buildGeometricFaceFractionField({
  triangles: repeatedTriangles,
  dimensions: [16, 16, 16],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
  maximumTrianglePlaneTests: 1_000,
}), /budget/i);

const client = new GeometricFaceFractionClient();
const fallback = await client.build({
  triangles: alignedTriangles,
  dimensions: [4, 4, 4],
  worldMinimum: [-2, -2, -2],
  worldMaximum: [2, 2, 2],
});
assert.equal(fallback.metrics.fullyClosedFaceCount, aligned.metrics.fullyClosedFaceCount);
client.dispose();
await assert.rejects(
  () => client.build({
    triangles: alignedTriangles,
    dimensions: [4, 4, 4],
    worldMinimum: [-2, -2, -2],
    worldMaximum: [2, 2, 2],
  }),
  /détruit/,
);

console.log('[geometric-face-fractions:behavior] shared face arrays, closed/nested contours, partial/coplanar Boolean coverage, overlap removal, open-chain warnings, triangle/plane and polygon budgets, cancellation, SDF/active packed comparison and client fallback verified.');
