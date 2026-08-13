import assert from 'node:assert/strict';
import {
  clipTriangleToAxisAlignedBox,
  coplanarTriangleFaceCoverage,
  intersectTriangleWithAxisPlane,
  polygonArea3D,
} from '../src/volume/faceTriangleClipping.ts';

const crossing = intersectTriangleWithAxisPlane([
  [-1, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
], 0, 0);
assert.equal(crossing.kind, 'segment');
assert.equal(crossing.points.length, 2);
assert.ok(crossing.points.every((point) => Math.abs(point[0]) < 1e-12));

const tangent = intersectTriangleWithAxisPlane([
  [0, 0, 0],
  [1, 1, 0],
  [1, -1, 0],
], 0, 0);
assert.equal(tangent.kind, 'point');

const outside = intersectTriangleWithAxisPlane([
  [1, 0, 0],
  [2, 1, 0],
  [2, -1, 0],
], 0, 0);
assert.equal(outside.kind, 'none');

const coplanar = intersectTriangleWithAxisPlane([
  [0, -1, -1],
  [0, 3, -1],
  [0, -1, 3],
], 0, 0);
assert.equal(coplanar.kind, 'coplanar');
const coverage = coplanarTriangleFaceCoverage(coplanar.points, {
  axis: 0,
  coordinate: 0,
  minimum: [0, 0],
  maximum: [1, 1],
});
assert.ok(Math.abs(coverage.faceArea - 1) < 1e-12);
assert.ok(Math.abs(coverage.coveredArea - 1) < 1e-12,
  `le triangle coplanaire doit couvrir le carré: ${coverage.coveredArea}`);
assert.ok(Math.abs(coverage.coveredFraction - 1) < 1e-12);

const clipped = clipTriangleToAxisAlignedBox([
  [-2, 0.5, 0.5],
  [2, 0.5, 0.5],
  [0.5, 2, 0.5],
], {
  minimum: [0, 0, 0],
  maximum: [1, 1, 1],
});
assert.ok(clipped.length >= 3);
assert.ok(clipped.every((point) => point.every((value) => value >= -1e-9 && value <= 1 + 1e-9)));
assert.ok(polygonArea3D(clipped) > 0);

const degenerateCoverage = coplanarTriangleFaceCoverage([
  [0, 0, 0],
  [0, 0, 0],
  [0, 0, 0],
], {
  axis: 2,
  coordinate: 0,
  minimum: [-1, -1],
  maximum: [1, 1],
});
assert.equal(degenerateCoverage.coveredArea, 0);
assert.equal(degenerateCoverage.coveredFraction, 0);

console.log('[face-clipping:behavior] plane intersections, coplanar face coverage and AABB clipping verified.');
