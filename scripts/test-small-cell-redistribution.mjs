#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  applyWeightedStateRedistribution,
  buildSmallCellNeighborhoodPlan,
  createNeighborhoodPlanGpuFeasibility,
  runSmallCellConservationStudy,
} from '../src/volume/smallCellStateRedistribution.ts';

function packedLine(fluids, openFaces = []) {
  const packed = new Uint8Array(fluids.length * 4);
  for (let index = 0; index < fluids.length; index += 1) {
    packed[index * 4] = Math.round((openFaces[index] ?? 1) * 255);
    packed[index * 4 + 1] = 255;
    packed[index * 4 + 2] = 255;
    packed[index * 4 + 3] = Math.round(fluids[index] * 255);
  }
  return packed;
}

function weightedMass(plan, values) {
  let total = 0;
  for (let index = 0; index < values.length; index += 1) {
    total += plan.fluidFractions[index] * values[index];
  }
  return total;
}

const packed = packedLine([1, 0.05, 1, 0], [1, 1, 0, 0]);
const plan = buildSmallCellNeighborhoodPlan(packed, [4, 1, 1], {
  minimumFluidFraction: 0.1,
  targetNeighborhoodVolume: 0.5,
  maximumNeighborhoodCells: 4,
  maximumNeighborhoodRadius: 2,
});
assert.equal(plan.metrics.smallCellCount, 1);
assert.equal(plan.metrics.resolvedSmallCellCount, 1);
assert.equal(plan.metrics.unresolvedSmallCellCount, 0);
assert.equal(plan.neighborhoodOffsets.length, 2);
assert(plan.neighborhoodMembers.length >= 2);
assert.equal(plan.smallCellIndices[0], 1);

const state = new Float64Array([2, 100, -1, 0]);
const redistributed = applyWeightedStateRedistribution(plan, state, 1);
assert(Math.abs(weightedMass(plan, redistributed) - weightedMass(plan, state)) < 1e-10);
assert(redistributed.every(Number.isFinite));
assert(Math.min(...redistributed.slice(0, 3)) >= -1 - 1e-12);
assert(Math.max(...redistributed.slice(0, 3)) <= 100 + 1e-12);

const identity = applyWeightedStateRedistribution(plan, state, 0);
assert.deepEqual([...identity], [...state]);

const constant = new Float64Array([1, 1, 1, 0]);
const constantOutput = applyWeightedStateRedistribution(plan, constant, 1);
assert(Math.max(...constantOutput.map((value, index) => Math.abs(value - constant[index]))) < 1e-12);

const isolatedPacked = packedLine([1, 0.05, 1], [0, 0, 0]);
const isolatedPlan = buildSmallCellNeighborhoodPlan(isolatedPacked, [3, 1, 1], {
  minimumFluidFraction: 0.1,
  targetNeighborhoodVolume: 0.5,
});
assert.equal(isolatedPlan.metrics.smallCellCount, 1);
assert.equal(isolatedPlan.metrics.unresolvedSmallCellCount, 1);

const report = runSmallCellConservationStudy(packed, [4, 1, 1], {
  minimumFluidFraction: 0.1,
  targetNeighborhoodVolume: 0.5,
  redistributionStrength: 1,
});
assert.equal(report.schemaVersion, 1);
assert.equal(report.neighborhoods.smallCellCount, 1);
assert.equal(report.gpuPrebuildFeasibility.method, 'csr-overlapping-neighborhood-gpu-prebuild-feasibility-v1');
assert.equal(report.gpuPrebuildFeasibility.notPerFrame, true);
assert.equal(report.gpuPrebuildFeasibility.rebuildPolicy, 'on-collision-revision-change-only');
assert(report.gpuPrebuildFeasibility.storageBytes.total > 0);
assert(report.gpuPrebuildFeasibility.oneRingComparison.meanOverlappingNeighborhoodSize >= 1);
const feasibility = createNeighborhoodPlanGpuFeasibility(plan, packed);
assert.equal(feasibility.smallCellCount, 1);
assert(feasibility.membershipCount >= 2);
assert(report.manufacturedCase.constantStateMaximumError < 1e-12);
assert(report.manufacturedCase.redistributed.nonFiniteCount === 0);
assert(report.manufacturedCase.redistributionRelativeMassError < 1e-12);
assert(report.manufacturedCase.redistributionRelativeMassError <= report.manufacturedCase.clampRelativeMassError + 1e-15);
assert(report.manufacturedCase.outputWithinInputBounds);
assert(Number.isFinite(report.manufacturedCase.redistributionPeakRatio));
assert(report.elapsedMilliseconds >= 0);

const regularPacked = packedLine([1, 1, 1], [1, 1, 0]);
const regularReport = runSmallCellConservationStudy(regularPacked, [3, 1, 1], {
  minimumFluidFraction: 0.1,
});
assert.equal(regularReport.neighborhoods.smallCellCount, 0);
assert(regularReport.warnings.some((warning) => warning.includes('Aucune cellule')));

assert.throws(
  () => buildSmallCellNeighborhoodPlan(new Uint8Array(4), [2, 1, 1]),
  /ne correspond pas/,
);

console.log('[small-cell:behavior] voisinages, conservation, bornes, identité et cellules isolées vérifiés.');
