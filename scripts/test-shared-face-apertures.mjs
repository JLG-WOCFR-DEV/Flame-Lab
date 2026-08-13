#!/usr/bin/env node

import assert from 'node:assert/strict';
import {
  buildGeometricSupersampledFaceApertureField,
  buildSharedSdfFaceApertureField,
  createEmptySharedFaceApertureField,
  sampleSharedFaceApertureStencil,
} from '../src/volume/sharedFaceApertures.ts';

const channel = (packed, cellIndex, component) => packed[cellIndex * 4 + component];

const sdf = buildSharedSdfFaceApertureField(
  Float32Array.from([-0.5, 0.5]),
  [2, 1, 1],
  [1, 1, 1],
  Math.sqrt(3) * 0.5,
  0.1,
);
assert.equal(sdf.summary.mode, 'sdf');
assert.equal(sdf.summary.method, 'sdf-shared-positive-faces-rgba8');
assert.equal(sdf.summary.supersample, 1);
assert.equal(sdf.summary.symmetryMismatchCount, 0);
assert.ok(Math.abs(channel(sdf.packed, 0, 0) / 255 - 0.5) <= 1 / 255);
assert.equal(channel(sdf.packed, 1, 0), 255, 'outer +X boundary must remain open');
assert.ok(channel(sdf.packed, 0, 3) < channel(sdf.packed, 1, 3));
assert.equal(sdf.summary.faceSampleCount, 11, 'two cells must account for unique shared and outer faces');

const empty = createEmptySharedFaceApertureField([2, 2, 2]);
assert.equal(empty.length, 2 * 2 * 2 * 4);
assert.ok(empty.every((value) => value === 255));

const highDimensions = [4, 2, 2];
const allFluid = new Uint8Array(highDimensions[0] * highDimensions[1] * highDimensions[2]);
const open = buildGeometricSupersampledFaceApertureField({
  occupancy: allFluid,
  highResolutionDimensions: highDimensions,
  coarseDimensions: [2, 1, 1],
  supersample: 2,
  minimumFluidFraction: 0.1,
});
assert.equal(open.summary.mode, 'geometric-supersampled');
assert.equal(open.summary.method, 'geometric-supersampled-occupancy-2x');
assert.equal(open.summary.supersample, 2);
assert.equal(open.summary.symmetryMismatchCount, 0);
assert.ok(open.packed.every((value) => value === 255));

const highIndex = (x, y, z) => x + y * 4 + z * 8;
const solidLeft = new Uint8Array(allFluid.length);
for (let z = 0; z < 2; z += 1) {
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 2; x += 1) solidLeft[highIndex(x, y, z)] = 1;
  }
}
const closed = buildGeometricSupersampledFaceApertureField({
  occupancy: solidLeft,
  highResolutionDimensions: highDimensions,
  coarseDimensions: [2, 1, 1],
  supersample: 2,
});
assert.equal(channel(closed.packed, 0, 0), 0, 'shared internal X face must close');
assert.equal(channel(closed.packed, 0, 3), 0, 'left coarse cell must be solid');
assert.equal(channel(closed.packed, 1, 3), 255, 'right coarse cell must be fluid');
assert.equal(closed.summary.fullyClosedFaceCount, 1);
assert.equal(closed.summary.symmetryMismatchCount, 0);

const partialOccupancy = new Uint8Array(allFluid.length);
partialOccupancy[highIndex(1, 0, 0)] = 1;
const partial = buildGeometricSupersampledFaceApertureField({
  occupancy: partialOccupancy,
  highResolutionDimensions: highDimensions,
  coarseDimensions: [2, 1, 1],
  supersample: 2,
});
assert.equal(channel(partial.packed, 0, 0), Math.round(0.75 * 255));
assert.equal(channel(partial.packed, 0, 3), Math.round(0.875 * 255));
assert.equal(partial.summary.partiallyOpenFaceCount, 1);
assert.equal(partial.summary.symmetryMismatchCount, 0);


const coarsePacked = new Uint8Array(2 * 4);
// First coarse +X face closed with a solid cell, second coarse +X boundary open.
coarsePacked.set([0, 255, 255, 0], 0);
coarsePacked.set([255, 255, 255, 255], 4);
const matchingGridLeft = sampleSharedFaceApertureStencil(
  coarsePacked,
  [2, 1, 1],
  [2, 1, 1],
  [0, 0, 0],
);
const matchingGridRight = sampleSharedFaceApertureStencil(
  coarsePacked,
  [2, 1, 1],
  [2, 1, 1],
  [1, 0, 0],
);
assert.equal(matchingGridLeft.right, 0);
assert.equal(matchingGridRight.left, matchingGridLeft.right);
assert.equal(matchingGridLeft.left, 1, 'negative domain boundary must remain open');
assert.equal(matchingGridRight.right, 1, 'positive domain boundary must remain open');

const fineStencils = Array.from({ length: 5 }, (_, x) => (
  sampleSharedFaceApertureStencil(coarsePacked, [2, 1, 1], [5, 1, 1], [x, 0, 0])
));
for (let x = 0; x + 1 < fineStencils.length; x += 1) {
  assert.ok(
    Math.abs(fineStencils[x].right - fineStencils[x + 1].left) <= 1e-12,
    'adjacent simulation cells must reconstruct one identical physical face',
  );
}
assert.ok(
  fineStencils[2].right > 0 && fineStencils[2].right < 1,
  'non-commensurate grids must interpolate the coarse face field',
);
assert.ok(
  Math.abs(fineStencils[2].fluid - 0.5) <= 1 / 255,
  'cell-centred fluid fraction must be linearly reconstructed',
);
assert.throws(() => sampleSharedFaceApertureStencil(
  coarsePacked,
  [2, 1, 1],
  [5, 1, 1],
  [5, 0, 0],
), /hors de la grille/);

assert.throws(() => buildGeometricSupersampledFaceApertureField({
  occupancy: new Uint8Array(1),
  highResolutionDimensions: [4, 2, 2],
  coarseDimensions: [2, 1, 1],
  supersample: 2,
}), /occupation supersamplée/);

console.log('[shared-aperture:behavior] shared SDF faces, geometric 2× aggregation, cross-grid interpolation and symmetry confirmed.');
