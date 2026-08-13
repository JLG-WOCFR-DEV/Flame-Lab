#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  analyzeCutCellPackedConsistency,
  CUT_CELL_PACKED_CONSISTENCY_METHOD,
} from '../src/volume/cutCellPackedConsistency.ts';

function faceXIndex(x, y, z, dimensions) {
  return x + y * (dimensions[0] + 1) + z * (dimensions[0] + 1) * dimensions[1];
}
function faceYIndex(x, y, z, dimensions) {
  return x + y * dimensions[0] + z * dimensions[0] * (dimensions[1] + 1);
}
function faceZIndex(x, y, z, dimensions) {
  return x + y * dimensions[0] + z * dimensions[0] * dimensions[1];
}

const dimensions = [4, 3, 2];
const [nx, ny, nz] = dimensions;
const openX = new Float32Array((nx + 1) * ny * nz);
const openY = new Float32Array(nx * (ny + 1) * nz);
const openZ = new Float32Array(nx * ny * (nz + 1));
openX.fill(1);
openY.fill(1);
openZ.fill(1);
const fluidFractions = new Float32Array(nx * ny * nz);
fluidFractions.fill(1);

// Exercise non-grid-aligned values without touching the unrepresentable
// negative domain boundary.
openX[faceXIndex(2, 1, 0, dimensions)] = 0.1234;
openY[faceYIndex(1, 2, 1, dimensions)] = 0.5678;
openZ[faceZIndex(3, 1, 1, dimensions)] = 0.8765;
fluidFractions[1 + nx] = 0.2345;
fluidFractions[2 + nx * ny] = 0.6789;

const result = analyzeCutCellPackedConsistency({
  dimensions,
  cellSize: [0.7, 1.1, 0.45],
  openX,
  openY,
  openZ,
  fluidFractions,
  minimumFluidFraction: 0.1,
});
assert.equal(result.metrics.method, CUT_CELL_PACKED_CONSISTENCY_METHOD);
assert.equal(result.packed.length, nx * ny * nz * 4);
assert.equal(result.metrics.negativeDomainBoundaryFaceMismatchCount, 0);
assert.equal(result.metrics.faceQuantization.withinHalfStepBound, true);
assert.equal(result.metrics.fluidFractionQuantization.withinHalfStepBound, true);
assert.ok(result.metrics.faceQuantization.maximumAbsoluteError <= result.metrics.halfStepErrorBound);
assert.ok(result.metrics.fluidFractionQuantization.maximumAbsoluteError <= result.metrics.halfStepErrorBound);
assert.equal(result.metrics.pressureOracleExecuted, true);
assert.ok(result.metrics.sourceManufacturedResidual.lInf < 1e-10);
assert.ok(Number.isFinite(result.metrics.packedOperatorResidual.l2));
assert.ok(result.metrics.packedOperatorResidual.l2 > 0);
assert.equal(result.metrics.finite, true);
assert.equal(result.metrics.reliable, true);


const oracleSkipped = analyzeCutCellPackedConsistency({
  dimensions,
  cellSize: [1, 1, 1],
  openX,
  openY,
  openZ,
  fluidFractions,
  maximumPressureOracleCells: 1,
});
assert.equal(oracleSkipped.metrics.pressureOracleExecuted, false);
assert.equal(oracleSkipped.metrics.packedOperatorResidual.sampleCount, 0);
assert.ok(oracleSkipped.metrics.warnings.some((warning) => warning.includes('Oracle de pression non exécuté')));

const boundaryMismatchX = openX.slice();
boundaryMismatchX[faceXIndex(0, 0, 0, dimensions)] = 0.25;
const boundaryMismatch = analyzeCutCellPackedConsistency({
  dimensions,
  cellSize: [1, 1, 1],
  openX: boundaryMismatchX,
  openY,
  openZ,
  fluidFractions,
});
assert.equal(boundaryMismatch.metrics.negativeDomainBoundaryFaceMismatchCount, 1);
assert.equal(boundaryMismatch.metrics.reliable, false);
assert.ok(boundaryMismatch.metrics.warnings.some((warning) => warning.includes('frontière négative')));

assert.throws(() => analyzeCutCellPackedConsistency({
  dimensions,
  cellSize: [1, 1, 1],
  openX: new Float32Array(1),
  openY,
  openZ,
  fluidFractions,
}), /dimensions/i);

console.log('[cutcell-packed-consistency:behavior] exact runtime RGBA8 packing, half-step bounds, negative-boundary limitation and manufactured pressure-operator perturbation verified.');
