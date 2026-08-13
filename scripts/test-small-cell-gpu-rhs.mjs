import assert from 'node:assert/strict';
import {
  SMALL_CELL_GPU_RHS_METHOD,
  redistributePressureRhsOneRing,
  sanitizeSmallCellGpuRhsOptions,
} from '../src/volume/smallCellGpuRhsRedistribution.ts';


function gatherMirror(packed, dimensions, rhs, options) {
  const [width, height, depth] = dimensions;
  const count = width * height * depth;
  const indexOf = (x, y, z) => x + width * (y + height * z);
  const coords = (index) => {
    const z = Math.floor(index / (width * height));
    const local = index - z * width * height;
    const y = Math.floor(local / width);
    return [local - y * width, y, z];
  };
  const fluid = (index) => packed[index * 4 + 3] / 255;
  const positiveFace = (index, axis) => packed[index * 4 + axis] / 255;
  const neighboursOf = (sourceIndex) => {
    const [x, y, z] = coords(sourceIndex);
    const neighbours = [];
    if (x + 1 < width) neighbours.push([indexOf(x + 1, y, z), positiveFace(sourceIndex, 0)]);
    if (x > 0) neighbours.push([indexOf(x - 1, y, z), positiveFace(indexOf(x - 1, y, z), 0)]);
    if (y + 1 < height) neighbours.push([indexOf(x, y + 1, z), positiveFace(sourceIndex, 1)]);
    if (y > 0) neighbours.push([indexOf(x, y - 1, z), positiveFace(indexOf(x, y - 1, z), 1)]);
    if (z + 1 < depth) neighbours.push([indexOf(x, y, z + 1), positiveFace(sourceIndex, 2)]);
    if (z > 0) neighbours.push([indexOf(x, y, z - 1), positiveFace(indexOf(x, y, z - 1), 2)]);
    return neighbours;
  };

  const redistributed = new Float64Array(count);
  for (let recipient = 0; recipient < count; recipient += 1) {
    const [x, y, z] = coords(recipient);
    const candidateSources = [recipient];
    if (x + 1 < width) candidateSources.push(indexOf(x + 1, y, z));
    if (x > 0) candidateSources.push(indexOf(x - 1, y, z));
    if (y + 1 < height) candidateSources.push(indexOf(x, y + 1, z));
    if (y > 0) candidateSources.push(indexOf(x, y - 1, z));
    if (z + 1 < depth) candidateSources.push(indexOf(x, y, z + 1));
    if (z > 0) candidateSources.push(indexOf(x, y, z - 1));

    let gathered = 0;
    for (const sourceIndex of candidateSources) {
      const alpha = fluid(sourceIndex);
      const isSmall = options.enabled !== false
        && alpha > 1 / 255
        && alpha < options.minimumFluidFraction;
      if (!isSmall) {
        if (sourceIndex === recipient) gathered += rhs[sourceIndex];
        continue;
      }
      const neighbours = neighboursOf(sourceIndex).filter(([neighbourIndex, aperture]) => (
        aperture >= options.minimumOpenFace
        && fluid(neighbourIndex) > 1 / 255
      ));
      let denominator = Math.max(alpha, 1 / 255);
      for (const [neighbourIndex, aperture] of neighbours) {
        denominator += aperture * fluid(neighbourIndex);
      }
      let weight = sourceIndex === recipient ? Math.max(alpha, 1 / 255) : 0;
      if (sourceIndex !== recipient) {
        const edge = neighbours.find(([neighbourIndex]) => neighbourIndex === recipient);
        if (edge) weight = edge[1] * fluid(recipient);
      }
      gathered += rhs[sourceIndex] * weight / denominator;
    }
    redistributed[recipient] = rhs[recipient]
      + options.strength * (gathered - rhs[recipient]);
  }
  return redistributed;
}

function packed1d(fluids, positiveX) {
  const packed = new Uint8Array(fluids.length * 4);
  for (let index = 0; index < fluids.length; index += 1) {
    packed[index * 4] = Math.round((positiveX[index] ?? 1) * 255);
    packed[index * 4 + 1] = 255;
    packed[index * 4 + 2] = 255;
    packed[index * 4 + 3] = Math.round(fluids[index] * 255);
  }
  return packed;
}

const options = sanitizeSmallCellGpuRhsOptions({
  minimumFluidFraction: 0.1,
  minimumOpenFace: 0.01,
  strength: 1,
});
assert.equal(options.minimumFluidFraction, 0.1);
assert.equal(options.minimumOpenFace, 0.01);
assert.equal(options.strength, 1);
assert.equal(options.enabled, true);

const packed = packed1d([1, 0.05, 1], [1, 1, 1]);
const source = new Float64Array([0, 12, -12]);
const result = redistributePressureRhsOneRing(packed, [3, 1, 1], source, options);
assert.equal(result.metrics.method, SMALL_CELL_GPU_RHS_METHOD);
assert.equal(result.metrics.smallCellCount, 1);
assert.equal(result.metrics.resolvedSmallCellCount, 1);
assert.equal(result.metrics.unresolvedSmallCellCount, 0);
assert(result.extensiveRhs.every(Number.isFinite));
assert(Math.abs(result.metrics.sourceSum - result.metrics.blendedSum) < 1e-12);
assert(result.extensiveRhs[0] > 0, 'left neighbour must receive part of the small-cell RHS');
assert(result.extensiveRhs[1] > 0 && result.extensiveRhs[1] < 12, 'small source must retain a bounded share');
assert(result.extensiveRhs[2] > -12, 'right neighbour must receive a positive share');

const identity = redistributePressureRhsOneRing(packed, [3, 1, 1], source, {
  ...options,
  strength: 0,
});
assert.deepEqual([...identity.extensiveRhs], [...source]);

const disabled = redistributePressureRhsOneRing(packed, [3, 1, 1], source, {
  ...options,
  enabled: false,
});
assert.deepEqual([...disabled.extensiveRhs], [...source]);

const isolatedPacked = packed1d([1, 0.05, 1], [0, 0, 1]);
const isolated = redistributePressureRhsOneRing(isolatedPacked, [3, 1, 1], source, options);
assert.equal(isolated.metrics.smallCellCount, 1);
assert.equal(isolated.metrics.unresolvedSmallCellCount, 1);
assert(Math.abs(isolated.metrics.sourceSum - isolated.metrics.blendedSum) < 1e-12);

const regularPacked = packed1d([1, 1, 1], [1, 1, 1]);
const regular = redistributePressureRhsOneRing(regularPacked, [3, 1, 1], source, options);
assert.equal(regular.metrics.smallCellCount, 0);
assert.deepEqual([...regular.extensiveRhs], [...source]);

const nonFinite = redistributePressureRhsOneRing(packed, [3, 1, 1], [Number.NaN, 1, Number.POSITIVE_INFINITY], options);
assert.equal(nonFinite.metrics.nonFiniteInputCount, 2);
assert.equal(nonFinite.metrics.nonFiniteOutputCount, 0);
assert(nonFinite.extensiveRhs.every(Number.isFinite));

const randomDimensions = [7, 5, 3];
const randomCount = randomDimensions[0] * randomDimensions[1] * randomDimensions[2];
const randomPacked = new Uint8Array(randomCount * 4);
const randomRhs = new Float64Array(randomCount);
let seed = 0x1234abcd;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
};
for (let index = 0; index < randomCount; index += 1) {
  randomPacked[index * 4] = Math.round(random() * 255);
  randomPacked[index * 4 + 1] = Math.round(random() * 255);
  randomPacked[index * 4 + 2] = Math.round(random() * 255);
  randomPacked[index * 4 + 3] = Math.round((0.01 + random() * 0.99) * 255);
  randomRhs[index] = random() * 2 - 1;
}
const randomResult = redistributePressureRhsOneRing(randomPacked, randomDimensions, randomRhs, {
  minimumFluidFraction: 0.2,
  minimumOpenFace: 0.05,
  strength: 0.65,
});
assert(randomResult.metrics.sourceL1Norm > 0);
assert(randomResult.metrics.relativeConservationError < 1e-12);
assert(randomResult.extensiveRhs.every(Number.isFinite));
const gatheredRandom = gatherMirror(randomPacked, randomDimensions, randomRhs, {
  enabled: true,
  minimumFluidFraction: 0.2,
  minimumOpenFace: 0.05,
  strength: 0.65,
});
let maximumScatterGatherDelta = 0;
for (let index = 0; index < randomCount; index += 1) {
  maximumScatterGatherDelta = Math.max(
    maximumScatterGatherDelta,
    Math.abs(randomResult.extensiveRhs[index] - gatheredRandom[index]),
  );
}
assert(maximumScatterGatherDelta < 1e-12,
  `scatter/gather parity exceeded tolerance: ${maximumScatterGatherDelta}`);

assert.throws(
  () => redistributePressureRhsOneRing(new Uint8Array(4), [2, 1, 1], [0, 0]),
  /Champ d’apertures incohérent/,
);

console.log('[small-cell-gpu-rhs:behavior] one-ring conservative pressure-RHS redistribution verified.');
