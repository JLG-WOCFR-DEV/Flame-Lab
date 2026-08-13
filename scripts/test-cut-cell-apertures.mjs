#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  SDF_FACE_APERTURE_METHOD,
  apertureWeightedJacobiUpdate,
  faceHalfDiagonal,
  faceOpenFractionFromSignedDistance,
  fluidFractionFromSignedDistance,
  summarizeSdfFaceApertures,
} from '../src/volume/cutCellAperture.ts';

assert.equal(fluidFractionFromSignedDistance(-10, 1), 0);
assert.equal(fluidFractionFromSignedDistance(10, 1), 1);
assert.equal(fluidFractionFromSignedDistance(0, 1), 0.5);
assert.ok(Math.abs(faceHalfDiagonal(0, [2, 3, 4]) - 2.5) < 1e-12);
assert.ok(Math.abs(faceOpenFractionFromSignedDistance(-1, 1, 2) - 0.5) < 1e-12);
assert.equal(faceOpenFractionFromSignedDistance(-10, -10, 1), 0);
assert.equal(faceOpenFractionFromSignedDistance(10, 10, 1), 1);

const summary = summarizeSdfFaceApertures(
  Float32Array.from([-1, 1]),
  [2, 1, 1],
  [1, 1, 1],
  Math.sqrt(3) * 0.5,
  0.1,
);
assert.equal(summary.method, SDF_FACE_APERTURE_METHOD);
assert.equal(summary.faceSampleCount, 1);
assert.equal(summary.partiallyOpenFaceCount, 1);
assert.equal(summary.fullyOpenFaceCount, 0);
assert.equal(summary.fullyClosedFaceCount, 0);
assert.ok(Math.abs(summary.meanOpenFraction - 0.5) < 1e-12);

const classic = apertureWeightedJacobiUpdate({
  neighborPressure: [1, 2, 3, 4, 5, 6],
  faceOpenFraction: [1, 1, 1, 1, 1, 1],
  inverseCellSizeSquared: [1, 1, 1],
  divergence: 6,
  fluidFraction: 1,
  minimumFluidFraction: 0.1,
});
assert.ok(Math.abs(classic - 2.5) < 1e-12, 'full-open update must match classic Jacobi');

const xOnly = apertureWeightedJacobiUpdate({
  neighborPressure: [8, 2, 100, 100, 100, 100],
  faceOpenFraction: [1, 1, 0, 0, 0, 0],
  inverseCellSizeSquared: [1, 1, 1],
  divergence: 0,
  fluidFraction: 1,
  minimumFluidFraction: 0.1,
});
assert.equal(xOnly, 5, 'closed faces must be removed from the operator denominator');

const smallCell = apertureWeightedJacobiUpdate({
  neighborPressure: [0, 0, 0, 0, 0, 0],
  faceOpenFraction: [0.5, 0.5, 0, 0, 0, 0],
  inverseCellSizeSquared: [4, 1, 1],
  divergence: 10,
  fluidFraction: 0.001,
  minimumFluidFraction: 0.1,
});
assert.ok(Number.isFinite(smallCell));
assert.ok(Math.abs(smallCell + 0.25) < 1e-12, 'small-cell clamp must bound the pressure RHS');

assert.equal(apertureWeightedJacobiUpdate({
  neighborPressure: [1, 2, 3, 4, 5, 6],
  faceOpenFraction: [0, 0, 0, 0, 0, 0],
  inverseCellSizeSquared: [1, 1, 1],
  divergence: 1,
  fluidFraction: 0,
  minimumFluidFraction: 0.1,
}), 0);

console.log('[aperture:behavior] SDF face apertures, small-cell stabilization and variable-coefficient Jacobi verified.');
