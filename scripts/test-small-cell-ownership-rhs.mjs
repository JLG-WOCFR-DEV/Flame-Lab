#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  buildSmallCellNeighborhoodPlan,
} from '../src/volume/smallCellStateRedistribution.ts';
import {
  redistributePressureRhsOneRing,
} from '../src/volume/smallCellGpuRhsRedistribution.ts';
import {
  createOwnershipVsOneRingComparison,
  exportInvertedOwnershipGatherCsr,
  exportNeighborhoodPlanCsrBuffers,
  redistributeExtensiveRhsWithInvertedGatherCsr,
  redistributeExtensiveRhsWithOwnershipPlan,
  SMALL_CELL_CSR_GATHER_LAYOUT,
  SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD,
} from '../src/volume/smallCellOwnershipRhsGather.ts';
import {
  createOwnershipCsrRhsDiagnosticReport,
  createOwnershipGpuFinalizeParity,
  normalizeExtensiveRhsToDivergence,
} from '../src/volume/smallCellOwnershipRhsDiagnostics.ts';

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

// 1D: regular | small | regular | solid
const packed = packedLine([1, 0.05, 1, 0], [1, 1, 0, 0]);
const plan = buildSmallCellNeighborhoodPlan(packed, [4, 1, 1], {
  minimumFluidFraction: 0.1,
  targetNeighborhoodVolume: 0.5,
  maximumNeighborhoodCells: 4,
  maximumNeighborhoodRadius: 2,
});
assert.equal(plan.metrics.smallCellCount, 1);

const csr = exportNeighborhoodPlanCsrBuffers(plan, 7);
assert.equal(csr.method, 'csr-small-cells-offsets-members-ownership-v1');
assert.equal(csr.collisionRevisionHint, 7);
assert.equal(csr.smallCellIndices[0], 1);
assert.equal(csr.ownershipWeights.length, csr.members.length);
assert(csr.ownershipWeights.every((value) => value > 0));

// Manufactured extensive RHS: put mass only on the small cell.
const rawRhs = new Float64Array([0, 10, 0, 0]);
const ownership = redistributeExtensiveRhsWithOwnershipPlan(plan, rawRhs, { strength: 1 });
assert.equal(ownership.metrics.method, SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD);
assert(ownership.metrics.relativeConservationError < 1e-12);
assert.equal(ownership.metrics.smallCellCount, 1);
assert.equal(ownership.metrics.resolvedSmallCellCount, 1);
// Strength 1 fully scatters: source no longer holds the whole 10 alone.
assert(Math.abs(ownership.extensiveRhs[1] - 10) > 1e-6);
assert(Math.abs(ownership.extensiveRhs.reduce((a, b) => a + b, 0) - 10) < 1e-10);

const oneRing = redistributePressureRhsOneRing(
  packed,
  [4, 1, 1],
  rawRhs,
  { enabled: true, minimumFluidFraction: 0.1, minimumOpenFace: 0.01, strength: 1 },
);
assert(oneRing.metrics.relativeConservationError < 1e-12);

const clampExtensive = Float64Array.from(rawRhs);
const compare = createOwnershipVsOneRingComparison(ownership, oneRing, clampExtensive);
assert(Number.isFinite(compare.ownershipVsOneRingL1));
assert(compare.ownershipConservation < 1e-12);
assert(compare.oneRingConservation < 1e-12);

// Identity blend
const identity = redistributeExtensiveRhsWithOwnershipPlan(plan, rawRhs, { strength: 0 });
assert.deepEqual([...identity.extensiveRhs], [...rawRhs]);

// Unresolved isolated small cell keeps source when keepUnresolvedSource
const isolatedPacked = packedLine([1, 0.05, 1], [0, 0, 0]);
const isolatedPlan = buildSmallCellNeighborhoodPlan(isolatedPacked, [3, 1, 1], {
  minimumFluidFraction: 0.1,
  targetNeighborhoodVolume: 0.5,
});
const isolatedRhs = new Float64Array([0, 3, 0]);
const isolated = redistributeExtensiveRhsWithOwnershipPlan(isolatedPlan, isolatedRhs, {
  strength: 1,
  keepUnresolvedSource: true,
});
assert.equal(isolated.metrics.unresolvedSmallCellCount, 1);
assert(Math.abs(isolated.extensiveRhs[1] - 3) < 1e-12);

const threeWay = createOwnershipCsrRhsDiagnosticReport({
  packedApertures: packed,
  dimensions: [4, 1, 1],
  extensiveRhs: rawRhs,
  studyOptions: {
    minimumFluidFraction: 0.1,
    targetNeighborhoodVolume: 0.5,
    maximumNeighborhoodCells: 4,
    maximumNeighborhoodRadius: 2,
  },
  strength: 1,
  gridMode: 'packed-same-resolution',
});
assert.equal(threeWay.method, 'clamp-one-ring-csr-ownership-gpu-divergence-parity-v2');
assert.equal(threeWay.schemaVersion, 2);
assert(threeWay.paths.ownershipCsr.relativeConservationError < 1e-12);
assert(threeWay.paths.oneRing.relativeConservationError < 1e-12);
assert(threeWay.csr.membershipCount >= 2);
assert(threeWay.gpuPrebuildFeasibility.notPerFrame === true);
assert.equal(threeWay.interpretation.ownershipCsrOptInSolver, true);
assert.equal(threeWay.interpretation.gpuFinalizeParityMeasured, false);
assert.equal(threeWay.gpuParity, null);

// Inverted gather CSR must match scatter plan (GPU finalize mirror).
const inverted = exportInvertedOwnershipGatherCsr(plan, { collisionRevisionHint: 7 });
assert.equal(inverted.method, SMALL_CELL_CSR_GATHER_LAYOUT);
assert.equal(inverted.collisionRevisionHint, 7);
assert.equal(inverted.truncated, false);
assert.equal(inverted.offsets.length, plan.fluidFractions.length + 1);
const gather = redistributeExtensiveRhsWithInvertedGatherCsr(inverted, rawRhs, { strength: 1 });
assert(gather.metrics.relativeConservationError < 1e-12);
for (let index = 0; index < rawRhs.length; index += 1) {
  assert(
    Math.abs(gather.extensiveRhs[index] - ownership.extensiveRhs[index]) < 1e-10,
    `scatter/gather mismatch at ${index}`,
  );
}

// Budget truncation still conserves over accepted memberships (unresolved keep source).
const tight = exportInvertedOwnershipGatherCsr(plan, { maximumMemberships: 0 });
assert.equal(tight.truncated, true);
assert.equal(tight.membershipCount, 0);
const tightGather = redistributeExtensiveRhsWithInvertedGatherCsr(tight, rawRhs, { strength: 1 });
assert(tightGather.metrics.relativeConservationError < 1e-12);
assert.deepEqual([...tightGather.extensiveRhs], [...rawRhs]);

// GPU finalize parity helper: CPU divergence mirror of inverted gather is self-consistent.
const cpuDivergence = normalizeExtensiveRhsToDivergence(
  ownership.extensiveRhs,
  plan.fluidFractions,
  0.1,
);
const gpuParity = createOwnershipGpuFinalizeParity({
  gpuDivergence: cpuDivergence,
  extensiveRhs: rawRhs,
  fluidFractions: plan.fluidFractions,
  invertedCsr: inverted,
  strength: 1,
  minimumFluidFraction: 0.1,
  csrStatus: 'active',
  ownershipActiveDuringReadback: true,
  readbackTextureCount: 2,
});
assert.equal(gpuParity.executed, true);
assert(gpuParity.gpuVsCpuDivergence.relativeL1Error < 1e-12);
const withParity = createOwnershipCsrRhsDiagnosticReport({
  packedApertures: packed,
  dimensions: [4, 1, 1],
  extensiveRhs: rawRhs,
  studyOptions: {
    minimumFluidFraction: 0.1,
    targetNeighborhoodVolume: 0.5,
    maximumNeighborhoodCells: 4,
    maximumNeighborhoodRadius: 2,
  },
  strength: 1,
  gpuParity,
});
assert.equal(withParity.interpretation.gpuFinalizeParityMeasured, true);
assert.equal(withParity.interpretation.provesTslParity, true);
assert.equal(withParity.gpuParity.gatherLayout, SMALL_CELL_CSR_GATHER_LAYOUT);

console.log('[small-cell-ownership:behavior] CSR ownership RHS gather, inverted + GPU parity helpers verified.');
