import assert from 'node:assert/strict';
import {
  buildRuntimeApertureGeometry,
  samplePackedRgba8Linear,
} from '../src/volume/runtimeApertureSampling.ts';

const close = (actual, expected, tolerance = 1e-12, label = 'value') => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} != ${expected} (tol ${tolerance})`,
  );
};

function packedCell(values) {
  return values.map((value) => Math.round(value * 255));
}

const collisionDimensions = [2, 1, 1];
const packed = new Uint8Array([
  ...packedCell([0.25, 0.4, 0.6, 0.2]),
  ...packedCell([0.75, 0.8, 0.1, 0.8]),
]);

const center0 = samplePackedRgba8Linear(packed, collisionDimensions, [0.25, 0.5, 0.5]);
const center1 = samplePackedRgba8Linear(packed, collisionDimensions, [0.75, 0.5, 0.5]);
close(center0[0], Math.round(0.25 * 255) / 255, 1e-12, 'center0 R');
close(center0[3], Math.round(0.2 * 255) / 255, 1e-12, 'center0 A');
close(center1[0], Math.round(0.75 * 255) / 255, 1e-12, 'center1 R');
close(center1[3], Math.round(0.8 * 255) / 255, 1e-12, 'center1 A');

const middle = samplePackedRgba8Linear(packed, collisionDimensions, [0.5, 0.5, 0.5]);
close(middle[0], (center0[0] + center1[0]) * 0.5, 1e-12, 'linear midpoint R');
close(middle[3], (center0[3] + center1[3]) * 0.5, 1e-12, 'linear midpoint A');

const sameGrid = buildRuntimeApertureGeometry(packed, collisionDimensions, collisionDimensions);
close(sameGrid.fluidFraction[0], center0[3], 1e-12, 'same-grid fluid 0');
close(sameGrid.fluidFraction[1], center1[3], 1e-12, 'same-grid fluid 1');
assert.equal(sameGrid.faceOpenX.length, 3);
close(sameGrid.faceOpenX[0], 1, 1e-12, 'negative outer X face open');
close(sameGrid.faceOpenX[1], center0[0], 1e-12, 'shared interior X face');
close(sameGrid.faceOpenX[2], 1, 1e-12, 'positive outer X face open');
assert.ok([...sameGrid.faceOpenY].every((value) => value === 1));
assert.ok([...sameGrid.faceOpenZ].every((value) => value === 1));

const fineGrid = buildRuntimeApertureGeometry(packed, collisionDimensions, [4, 1, 1]);
close(fineGrid.fluidFraction[0], center0[3], 1e-12, 'fine fluid 0');
close(
  fineGrid.fluidFraction[1],
  center0[3] * 0.75 + center1[3] * 0.25,
  1e-12,
  'fine fluid 1',
);
close(
  fineGrid.fluidFraction[2],
  center0[3] * 0.25 + center1[3] * 0.75,
  1e-12,
  'fine fluid 2',
);
close(fineGrid.fluidFraction[3], center1[3], 1e-12, 'fine fluid 3');
assert.equal(fineGrid.faceOpenX.length, 5);
close(fineGrid.faceOpenX[0], 1, 1e-12, 'fine outer X-');
close(fineGrid.faceOpenX[4], 1, 1e-12, 'fine outer X+');
close(fineGrid.faceOpenX[2], center0[0], 1e-12, 'coarse shared face at physical x=0.5');

assert.throws(
  () => samplePackedRgba8Linear(new Uint8Array(4), collisionDimensions, [0.5, 0.5, 0.5]),
  /Champ RGBA8 incohérent/,
);
assert.throws(
  () => buildRuntimeApertureGeometry(packed, collisionDimensions, [0, 1, 1]),
  /Dimensions simulation invalides/,
);

console.log('[runtime-aperture:behavior] Three.js/WebGPU linear RGBA8 sampling mirror verified.');
