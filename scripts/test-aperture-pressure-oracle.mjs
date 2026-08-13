import assert from 'node:assert/strict';
import {
  cellIndex3D,
  computeAperturePressureResidual,
  createPressureField,
  createUniformAperturePressureGeometry,
  faceXIndex,
  jacobiAperturePressureSweep,
  manufactureDivergenceFromPressure,
  solveAperturePressureJacobi,
  summarizePressureResidual,
} from '../src/volume/aperturePressureOracle.ts';

const dimensions = [5, 4, 3];
const geometry = createUniformAperturePressureGeometry(dimensions, [0.7, 1.3, 0.45]);
const exactPressure = createPressureField(dimensions, (x, y, z) => (
  0.25 * x * x - 0.18 * y * y + 0.11 * z * z + 0.4 * x - 0.3 * z
));
const divergence = manufactureDivergenceFromPressure(geometry, exactPressure, 0.1);
const problem = { ...geometry, divergence, minimumFluidFraction: 0.1 };
const exactResidual = summarizePressureResidual(
  computeAperturePressureResidual(problem, exactPressure),
);
assert.ok(exactResidual.lInf < 1e-10, `résidu manufacturé exact trop grand: ${exactResidual.lInf}`);

const initialResidual = summarizePressureResidual(
  computeAperturePressureResidual(problem, new Float64Array(exactPressure.length)),
);
const solved = solveAperturePressureJacobi(problem, { iterations: 2_500 });
assert.ok(solved.residual.l2 < initialResidual.l2 * 0.02,
  `Jacobi ne réduit pas suffisamment le résidu: ${initialResidual.l2} -> ${solved.residual.l2}`);
assert.ok(Number.isFinite(solved.residual.lInf));

const constantPressure = new Float64Array(exactPressure.length);
constantPressure.fill(7.25);
const constantDivergence = manufactureDivergenceFromPressure(geometry, constantPressure, 0.1);
assert.ok([...constantDivergence].every((value) => Math.abs(value) < 1e-12));

const barrier = createUniformAperturePressureGeometry([4, 1, 1], [1, 1, 1]);
barrier.faceOpenX[faceXIndex(2, 0, 0, barrier.dimensions)] = 0;
const splitPressure = new Float64Array([1, 1, -2, -2]);
const splitDivergence = manufactureDivergenceFromPressure(barrier, splitPressure, 0.1);
assert.ok([...splitDivergence].every((value) => Math.abs(value) < 1e-12),
  'la barrière fermée doit découpler les deux demi-domaines constants');

const smallCell = createUniformAperturePressureGeometry([3, 1, 1], [1, 1, 1]);
smallCell.fluidFraction[cellIndex3D(1, 0, 0, smallCell.dimensions)] = 0.001;
const smallProblem = {
  ...smallCell,
  divergence: new Float64Array([0, 2, 0]),
  minimumFluidFraction: 0.1,
};
const smallOutput = jacobiAperturePressureSweep(
  smallProblem,
  new Float64Array(3),
);
assert.ok([...smallOutput].every(Number.isFinite));
assert.equal(smallOutput[1], -0.1, 'le RHS doit employer le clamp 0,1');

const isolated = createUniformAperturePressureGeometry([1, 1, 1], [1, 1, 1], {
  interiorOpenFraction: 0,
  boundaryOpenFraction: 0,
});
const isolatedOutput = jacobiAperturePressureSweep({
  ...isolated,
  divergence: new Float64Array([99]),
  minimumFluidFraction: 0.1,
}, new Float64Array([3]));
assert.equal(isolatedOutput[0], 0, 'une cellule isolée doit recevoir une pression bornée à zéro');

console.log('[aperture-oracle:behavior] manufactured residuals, anisotropy, barriers, small cells and isolated pockets verified.');
