#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  measurePolygonBooleanArea,
  POLYGON_BOOLEAN_AREA_METHOD,
  PolygonBooleanAreaBudgetError,
} from '../src/volume/polygonBooleanArea.ts';

const rectangle = { minimumX: 0, maximumX: 1, minimumY: 0, maximumY: 1 };
const leftHalf = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]];
const rightThreeQuarters = [[0.25, 0], [1, 0], [1, 1], [0.25, 1]];

const half = measurePolygonBooleanArea({ rectangle, unionPolygons: [leftHalf] });
assert.equal(half.metrics.method, POLYGON_BOOLEAN_AREA_METHOD);
assert.ok(Math.abs(half.area - 0.5) < 1e-12);
assert.equal(half.metrics.segmentPairTests, 0);
assert.equal(half.metrics.slabCount, 0);

const duplicate = measurePolygonBooleanArea({
  rectangle,
  unionPolygons: [leftHalf, leftHalf],
});
assert.ok(Math.abs(duplicate.area - 0.5) < 1e-12);
assert.ok(Math.abs(duplicate.metrics.unionInputAreaSum - 1) < 1e-12);
assert.ok(Math.abs(duplicate.metrics.unionOverlapArea - 0.5) < 1e-12);
assert.equal(duplicate.metrics.segmentPairTests, 0);

const overlap = measurePolygonBooleanArea({
  rectangle,
  unionPolygons: [leftHalf, rightThreeQuarters],
});
assert.ok(Math.abs(overlap.area - 1) < 1e-12);
assert.ok(Math.abs(overlap.metrics.unionOverlapArea - 0.25) < 1e-12);

const outer = [[0, 0], [1, 0], [1, 1], [0, 1]];
const hole = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]];

const triangleA = [[0, 0], [1, 0], [0, 1]];
const triangleB = [[1, 0], [1, 1], [0, 1]];
const triangulatedSquare = measurePolygonBooleanArea({
  rectangle,
  unionPolygons: [triangleA, triangleB],
});
assert.ok(Math.abs(triangulatedSquare.area - 1) < 1e-12);
assert.ok(triangulatedSquare.metrics.segmentPairTests > 0);
assert.equal(triangulatedSquare.metrics.slabCount, 0);

const contourContainsTriangulation = measurePolygonBooleanArea({
  rectangle,
  parityPolygons: [outer],
  unionPolygons: [triangleA, triangleB],
});
assert.ok(Math.abs(contourContainsTriangulation.area - 1) < 1e-12);
assert.equal(contourContainsTriangulation.metrics.slabCount, 0);
assert.ok(Math.abs(contourContainsTriangulation.metrics.parityUnionOverlapArea - 1) < 1e-12);

const concaveContainer = [[0, 0], [1, 0], [1, 0.4], [0.4, 0.4], [0.4, 1], [0, 1]];
const concaveCombined = measurePolygonBooleanArea({
  rectangle,
  parityPolygons: [concaveContainer],
  unionPolygons: [[[0.05, 0.05], [0.3, 0.05], [0.3, 0.3], [0.05, 0.3]]],
});
assert.ok(Math.abs(concaveCombined.area - 0.64) < 1e-12);
assert.ok(concaveCombined.metrics.slabCount > 0);
const hollow = measurePolygonBooleanArea({
  rectangle,
  parityPolygons: [outer, hole],
});
assert.ok(Math.abs(hollow.area - 0.75) < 1e-12);

const fillHole = measurePolygonBooleanArea({
  rectangle,
  parityPolygons: [outer, hole],
  unionPolygons: [hole],
});
assert.ok(Math.abs(fillHole.area - 1) < 1e-12);
assert.ok(Math.abs(fillHole.metrics.parityUnionOverlapArea) < 1e-12);

const crossingA = [[0, 0], [1, 0.5], [0, 1]];
const crossingB = [[1, 0], [0, 0.5], [1, 1]];
const crossed = measurePolygonBooleanArea({
  rectangle,
  unionPolygons: [crossingA, crossingB],
});
assert.ok(Math.abs(crossed.area - 0.75) < 1e-12);
assert.ok(crossed.metrics.segmentIntersectionCount >= 1);

function compareFastAndGeneral(request, tolerance = 1e-11) {
  const fast = measurePolygonBooleanArea(request);
  const general = measurePolygonBooleanArea({
    ...request,
    forceVerticalDecomposition: true,
  });
  assert.ok(Math.abs(fast.area - general.area) <= tolerance,
    `fast/general mismatch: ${fast.area} vs ${general.area}`);
  assert.ok(Math.abs(fast.metrics.parityArea - general.metrics.parityArea) <= tolerance);
  assert.ok(Math.abs(fast.metrics.unionArea - general.metrics.unionArea) <= tolerance);
  assert.ok(Math.abs(fast.metrics.combinedArea - general.metrics.combinedArea) <= tolerance);
  return { fast, general };
}

compareFastAndGeneral({ rectangle, unionPolygons: [leftHalf] });
compareFastAndGeneral({ rectangle, unionPolygons: [leftHalf, leftHalf] });
compareFastAndGeneral({ rectangle, unionPolygons: [triangleA, triangleB] });
compareFastAndGeneral({ rectangle, parityPolygons: [outer], unionPolygons: [triangleA, triangleB] });

for (let index = 1; index <= 24; index += 1) {
  const width = 0.15 + (index % 7) * 0.1;
  const height = 0.2 + (index % 5) * 0.12;
  const minimumX = (index % 3) * 0.03;
  const minimumY = (index % 4) * 0.02;
  const maximumX = Math.min(0.98, minimumX + width);
  const maximumY = Math.min(0.98, minimumY + height);
  const a = [[minimumX, minimumY], [maximumX, minimumY], [minimumX, maximumY]];
  const b = [[maximumX, minimumY], [maximumX, maximumY], [minimumX, maximumY]];
  compareFastAndGeneral({ rectangle, unionPolygons: [a, b] }, 2e-11);
}

assert.throws(
  () => measurePolygonBooleanArea({
    rectangle,
    unionPolygons: [leftHalf, rightThreeQuarters],
    maximumSegmentPairTests: 1,
  }),
  PolygonBooleanAreaBudgetError,
);

console.log('[polygon-boolean-area:behavior] exact vertical decomposition, safe direct paths, deduplication, disjoint triangulations, even/odd holes, contour/union OR and budget guard verified.');
