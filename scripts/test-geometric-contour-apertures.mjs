#!/usr/bin/env node

import assert from 'node:assert/strict';
import {
  buildGeometricContourFaceFractions,
  GEOMETRIC_CONTOUR_FACE_METHOD,
} from '../src/volume/geometricContourFaceFractions.ts';
import { voxelizeTriangleSoup } from '../src/volume/solidVoxelizer.ts';

function cubeTriangles(minimum = 2, maximum = 6) {
  const p = [
    [minimum, minimum, minimum],
    [maximum, minimum, minimum],
    [maximum, maximum, minimum],
    [minimum, maximum, minimum],
    [minimum, minimum, maximum],
    [maximum, minimum, maximum],
    [maximum, maximum, maximum],
    [minimum, maximum, maximum],
  ];
  const faces = [
    [0, 1, 2, 3],
    [4, 7, 6, 5],
    [0, 4, 5, 1],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [1, 5, 6, 2],
  ];
  const triangles = [];
  for (const [a, b, c, d] of faces) {
    triangles.push(...p[a], ...p[b], ...p[c], ...p[a], ...p[c], ...p[d]);
  }
  return Float32Array.from(triangles);
}

function xFaceIndex(xFace, y, z, nx, ny) {
  return xFace + y * (nx + 1) + z * (nx + 1) * ny;
}

function yFaceIndex(x, yFace, z, nx, ny) {
  return x + yFace * nx + z * nx * (ny + 1);
}

function zFaceIndex(x, y, zFace, nx, ny) {
  return x + y * nx + zFace * nx * ny;
}

const aligned = buildGeometricContourFaceFractions({
  triangles: cubeTriangles(),
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  scanlineSamples: 8,
});
assert.equal(aligned.metrics.method, GEOMETRIC_CONTOUR_FACE_METHOD);
assert.equal(aligned.metrics.reliable, true);
assert.equal(aligned.metrics.openChainComponentCount, 0);
assert.equal(aligned.metrics.nonManifoldNodeCount, 0);
assert.equal(aligned.metrics.oddScanlineCount, 0);
assert.ok(aligned.metrics.closedLoopComponentCount > 0);
assert.equal(aligned.openX[xFaceIndex(3, 3, 3, 8, 8)], 0);
assert.equal(aligned.openY[yFaceIndex(3, 3, 3, 8, 8)], 0);
assert.equal(aligned.openZ[zFaceIndex(3, 3, 3, 8, 8)], 0);
assert.equal(aligned.openX[xFaceIndex(1, 3, 3, 8, 8)], 1);
assert.equal(aligned.openX[xFaceIndex(8, 3, 3, 8, 8)], 1);

const shifted = buildGeometricContourFaceFractions({
  triangles: cubeTriangles(2.25, 5.75),
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  scanlineSamples: 8,
});
assert.ok(shifted.metrics.partiallyOpenFaceCount > 0);
assert.ok(shifted.metrics.minimumNonZeroOpenFraction > 0);
assert.ok(shifted.metrics.maximumPartialOpenFraction < 1);
assert.equal(shifted.metrics.reliable, true);

const nested = buildGeometricContourFaceFractions({
  triangles: Float32Array.from([
    ...cubeTriangles(1, 7),
    ...cubeTriangles(3, 5),
  ]),
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  scanlineSamples: 16,
});
assert.equal(
  nested.openX[xFaceIndex(4, 4, 4, 8, 8)],
  1,
  'even/odd parity must keep the nested cavity open',
);
assert.equal(
  nested.openX[xFaceIndex(4, 2, 2, 8, 8)],
  0,
  'outer solid shell must remain blocked',
);

const openPlane = buildGeometricContourFaceFractions({
  triangles: Float32Array.from([
    2, 2, 4,
    6, 2, 4,
    6, 6, 4,
    2, 2, 4,
    6, 6, 4,
    2, 6, 4,
  ]),
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
});
assert.equal(openPlane.metrics.reliable, false);
assert.ok(
  openPlane.metrics.openChainComponentCount > 0
  || openPlane.metrics.coplanarTriangleCount > 0,
);

const repeat = buildGeometricContourFaceFractions({
  triangles: cubeTriangles(2.25, 5.75),
  dimensions: [8, 8, 8],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  scanlineSamples: 8,
});
assert.deepEqual(repeat.openX, shifted.openX);
assert.deepEqual(repeat.openY, shifted.openY);
assert.deepEqual(repeat.openZ, shifted.openZ);

const repeatedTriangles = Float32Array.from(
  Array.from({ length: 500 }, () => Array.from(cubeTriangles())).flat(),
);
assert.throws(() => buildGeometricContourFaceFractions({
  triangles: repeatedTriangles,
  dimensions: [64, 64, 64],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  maxCandidateTests: 100_000,
}), /tests triangle\/plan/);

const integrated = voxelizeTriangleSoup({
  triangles: cubeTriangles(2.25, 5.75),
  dimensions: [16, 16, 16],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  fillMode: 'closed',
  shellThickness: 0,
  distanceBand: 8,
  faceApertureMode: 'geometric-contour',
});
assert.equal(integrated.metrics.faceApertureMode, 'geometric-contour');
assert.equal(integrated.metrics.faceApertureMethod, GEOMETRIC_CONTOUR_FACE_METHOD);
assert.equal(integrated.metrics.faceApertureSupersample, 8);
assert.equal(integrated.metrics.faceApertureSymmetryMismatchCount, 0);
assert.equal(integrated.packedApertures.length, 16 * 16 * 16 * 4);
assert.ok(integrated.metrics.partiallyOpenFaceCount > 0);
assert.ok(
  integrated.metrics.warnings.some((warning) => warning.includes('Contours géométriques')),
);
assert.equal(integrated.metrics.faceApertureRequestedMode, 'geometric-contour');
assert.equal(integrated.metrics.faceApertureFallbackApplied, false);
assert.equal(integrated.metrics.faceApertureFallbackReason, null);

const openIntegrated = voxelizeTriangleSoup({
  triangles: Float32Array.from([
    2, 2, 4,
    6, 2, 4,
    6, 6, 4,
    2, 2, 4,
    6, 6, 4,
    2, 6, 4,
  ]),
  dimensions: [16, 16, 16],
  worldMinimum: [0, 0, 0],
  worldMaximum: [8, 8, 8],
  fillMode: 'shell',
  shellThickness: 0,
  distanceBand: 8,
  faceApertureMode: 'geometric-contour',
});
assert.equal(openIntegrated.metrics.faceApertureRequestedMode, 'geometric-contour');
assert.equal(openIntegrated.metrics.faceApertureMode, 'sdf');
assert.equal(openIntegrated.metrics.faceApertureFallbackApplied, true);
assert.ok(openIntegrated.metrics.faceApertureFallbackReason);
assert.ok(
  openIntegrated.metrics.warnings.some((warning) => warning.includes('Fallback automatique')),
);

console.log('[geometric-contour:behavior] shared contour faces, even/odd cavity, deterministic closed-mesh solver integration and automatic SDF fallback for open geometry confirmed.');
