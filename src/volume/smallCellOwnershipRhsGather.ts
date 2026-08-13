/**
 * Ownership-weighted extensive pressure-RHS redistribution over a prebuilt CSR
 * overlapping-neighbourhood plan.
 *
 * Two equivalent views of the same plan:
 * - source-oriented CSR (scatter) — `exportNeighborhoodPlanCsrBuffers`
 * - recipient-oriented CSR (gather) — `exportInvertedOwnershipGatherCsr`
 *   for the opt-in TSL finalize path (no atomics, one dispatch)
 *
 * Distinct from:
 * - clamp (local max(alpha, alpha_min) normalisation happens after finalize)
 * - open-face-weighted-pressure-rhs-gather-v1 (one Cartesian ring, no ownership)
 * - equal-ownership-weighted-state-redistribution-v1 (scalar state SRD oracle)
 *
 * Runtime default remains clamp. Ownership is opt-in (`redistribute-rhs-ownership`)
 * with clamp fallback when the gather CSR is missing or over budget.
 */

import type { SmallCellNeighborhoodPlan } from './smallCellStateRedistribution.ts';

export const SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD =
  'csr-ownership-weighted-pressure-rhs-gather-v1' as const;

/** Recipient-centric layout bound read-only on the GPU finalize pass. */
export const SMALL_CELL_CSR_GATHER_LAYOUT =
  'csr-recipient-gather-offsets-sources-weights-v1' as const;

/** Recommended max membership slots for a fixed GPU buffer (see feasibility). */
export const SMALL_CELL_CSR_GATHER_RECOMMENDED_MAX_NEIGHBORHOOD = 16;

export interface SmallCellOwnershipRhsOptions {
  strength?: number;
  /** If true (default), unresolved small cells keep their source RHS (clamp-like). */
  keepUnresolvedSource?: boolean;
}

export interface SmallCellOwnershipRhsMetrics {
  method: typeof SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD;
  cellCount: number;
  smallCellCount: number;
  resolvedSmallCellCount: number;
  unresolvedSmallCellCount: number;
  transferredSourceCount: number;
  membershipSlotsUsed: number;
  sourceSum: number;
  sourceL1Norm: number;
  redistributedSum: number;
  blendedSum: number;
  absoluteConservationError: number;
  relativeConservationError: number;
  l1Change: number;
  l2Change: number;
  lInfChange: number;
  nonFiniteInputCount: number;
  nonFiniteOutputCount: number;
  strength: number;
}

export interface SmallCellOwnershipRhsResult {
  extensiveRhs: Float64Array;
  metrics: SmallCellOwnershipRhsMetrics;
}

export interface SmallCellCsrBuffers {
  method: 'csr-small-cells-offsets-members-ownership-v1';
  smallCellIndices: Int32Array;
  offsets: Int32Array;
  members: Int32Array;
  /** Per membership slot: fluid_m / max(1, overlap_m), not yet neighbourhood-normalised. */
  ownershipWeights: Float32Array;
  resolved: Uint8Array;
  collisionRevisionHint: number | null;
}

/**
 * Inverted (recipient → sources) CSR for a gather TSL pass.
 * `weights` are already neighbourhood-normalised scatter weights.
 */
export interface SmallCellInvertedOwnershipGatherCsr {
  method: typeof SMALL_CELL_CSR_GATHER_LAYOUT;
  cellCount: number;
  /** offsets[i] .. offsets[i+1] list contributions *to* cell i. */
  offsets: Int32Array;
  /** Source small-cell linear indices (one per membership slot). */
  sources: Int32Array;
  /** Normalised weight for each (source → recipient) contribution (f64 on CPU; upload as f32). */
  weights: Float64Array;
  /** 1 when the cell is a *resolved* small cell (base RHS cleared before gather). */
  resolvedSmallMask: Uint8Array;
  membershipCount: number;
  smallCellCount: number;
  resolvedSmallCellCount: number;
  unresolvedSmallCellCount: number;
  collisionRevisionHint: number | null;
  /** True when memberships were dropped due to maximumMemberships budget. */
  truncated: boolean;
  maximumMembershipBudget: number | null;
  storageBytes: number;
}

const EPSILON = 1e-12;
const FLUID_EPSILON = 1 / 255;

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Export CSR buffers for a future GPU bind group. Ownership weights are raw
 * fluid/ownership terms; the gather normalises per neighbourhood.
 */
export function exportNeighborhoodPlanCsrBuffers(
  plan: SmallCellNeighborhoodPlan,
  collisionRevisionHint: number | null = null,
): SmallCellCsrBuffers {
  const membershipCount = plan.neighborhoodMembers.length;
  const ownershipWeights = new Float32Array(membershipCount);
  for (let slot = 0; slot < membershipCount; slot += 1) {
    const member = plan.neighborhoodMembers[slot];
    const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
    const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
    ownershipWeights[slot] = fluid / ownership;
  }
  return {
    method: 'csr-small-cells-offsets-members-ownership-v1',
    smallCellIndices: Int32Array.from(plan.smallCellIndices),
    offsets: Int32Array.from(plan.neighborhoodOffsets),
    members: Int32Array.from(plan.neighborhoodMembers),
    ownershipWeights,
    resolved: Uint8Array.from(plan.resolved),
    collisionRevisionHint,
  };
}

/**
 * Invert the source-oriented ownership plan into a recipient gather CSR.
 * Only *resolved* small cells contribute scatter slots; unresolved cells keep
 * their source RHS on the gather path via resolvedSmallMask === 0.
 */
export function exportInvertedOwnershipGatherCsr(
  plan: SmallCellNeighborhoodPlan,
  options: {
    maximumMemberships?: number;
    collisionRevisionHint?: number | null;
  } = {},
): SmallCellInvertedOwnershipGatherCsr {
  const cellCount = plan.fluidFractions.length;
  const maximumMemberships = options.maximumMemberships != null
    && Number.isFinite(options.maximumMemberships)
    && options.maximumMemberships >= 0
    ? Math.floor(options.maximumMemberships)
    : null;
  const collisionRevisionHint = options.collisionRevisionHint ?? null;

  const counts = new Int32Array(cellCount);
  const resolvedSmallMask = new Uint8Array(cellCount);
  let resolvedSmallCellCount = 0;
  let unresolvedSmallCellCount = 0;
  let plannedMemberships = 0;

  for (let ordinal = 0; ordinal < plan.smallCellIndices.length; ordinal += 1) {
    const sourceIndex = plan.smallCellIndices[ordinal];
    const begin = plan.neighborhoodOffsets[ordinal];
    const end = plan.neighborhoodOffsets[ordinal + 1];
    const resolved = plan.resolved[ordinal] === 1 && end > begin;
    if (!resolved) {
      unresolvedSmallCellCount += 1;
      continue;
    }
    let weightSum = 0;
    for (let slot = begin; slot < end; slot += 1) {
      const member = plan.neighborhoodMembers[slot];
      const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
      const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
      weightSum += fluid / ownership;
    }
    if (weightSum <= EPSILON) {
      unresolvedSmallCellCount += 1;
      continue;
    }
    resolvedSmallCellCount += 1;
    resolvedSmallMask[sourceIndex] = 1;
    for (let slot = begin; slot < end; slot += 1) {
      const member = plan.neighborhoodMembers[slot];
      counts[member] += 1;
      plannedMemberships += 1;
    }
  }

  let truncated = false;
  let membershipBudget = plannedMemberships;
  if (maximumMemberships != null && plannedMemberships > maximumMemberships) {
    truncated = true;
    membershipBudget = maximumMemberships;
  }

  const offsets = new Int32Array(cellCount + 1);
  if (!truncated) {
    for (let index = 0; index < cellCount; index += 1) {
      offsets[index + 1] = offsets[index] + counts[index];
    }
  } else {
    // Truncated path: rebuild by streaming resolved cells until budget is full.
    // Prefer full neighbourhoods; drop remaining small cells (they fall back to
    // keeping source by clearing their resolved mask).
    resolvedSmallMask.fill(0);
    resolvedSmallCellCount = 0;
    unresolvedSmallCellCount = 0;
    counts.fill(0);
    const accepted: Array<{ sourceIndex: number; begin: number; end: number; weightSum: number }> = [];
    let used = 0;
    for (let ordinal = 0; ordinal < plan.smallCellIndices.length; ordinal += 1) {
      const sourceIndex = plan.smallCellIndices[ordinal];
      const begin = plan.neighborhoodOffsets[ordinal];
      const end = plan.neighborhoodOffsets[ordinal + 1];
      const resolved = plan.resolved[ordinal] === 1 && end > begin;
      if (!resolved) {
        unresolvedSmallCellCount += 1;
        continue;
      }
      let weightSum = 0;
      for (let slot = begin; slot < end; slot += 1) {
        const member = plan.neighborhoodMembers[slot];
        const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
        const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
        weightSum += fluid / ownership;
      }
      if (weightSum <= EPSILON) {
        unresolvedSmallCellCount += 1;
        continue;
      }
      const size = end - begin;
      if (used + size > membershipBudget) {
        unresolvedSmallCellCount += 1;
        continue;
      }
      accepted.push({ sourceIndex, begin, end, weightSum });
      resolvedSmallMask[sourceIndex] = 1;
      resolvedSmallCellCount += 1;
      for (let slot = begin; slot < end; slot += 1) {
        counts[plan.neighborhoodMembers[slot]] += 1;
      }
      used += size;
    }
    for (let index = 0; index < cellCount; index += 1) {
      offsets[index + 1] = offsets[index] + counts[index];
    }
    const sources = new Int32Array(used);
    const weights = new Float64Array(used);
    const cursor = Int32Array.from(offsets.subarray(0, cellCount));
    for (const entry of accepted) {
      for (let slot = entry.begin; slot < entry.end; slot += 1) {
        const member = plan.neighborhoodMembers[slot];
        const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
        const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
        const weight = (fluid / ownership) / entry.weightSum;
        const dest = cursor[member];
        sources[dest] = entry.sourceIndex;
        weights[dest] = weight;
        cursor[member] = dest + 1;
      }
    }
    const membershipCount = used;
    // GPU upload uses f32 weights; byte estimate matches storage buffers.
    const storageBytes = (cellCount + 1) * 4 + membershipCount * 4 + membershipCount * 4 + cellCount;
    return {
      method: SMALL_CELL_CSR_GATHER_LAYOUT,
      cellCount,
      offsets,
      sources,
      weights,
      resolvedSmallMask,
      membershipCount,
      smallCellCount: plan.smallCellIndices.length,
      resolvedSmallCellCount,
      unresolvedSmallCellCount,
      collisionRevisionHint,
      truncated: true,
      maximumMembershipBudget: maximumMemberships,
      storageBytes,
    };
  }

  const membershipCount = offsets[cellCount];
  const sources = new Int32Array(membershipCount);
  const weights = new Float64Array(membershipCount);
  const cursor = Int32Array.from(offsets.subarray(0, cellCount));

  for (let ordinal = 0; ordinal < plan.smallCellIndices.length; ordinal += 1) {
    const sourceIndex = plan.smallCellIndices[ordinal];
    if (resolvedSmallMask[sourceIndex] !== 1) continue;
    const begin = plan.neighborhoodOffsets[ordinal];
    const end = plan.neighborhoodOffsets[ordinal + 1];
    let weightSum = 0;
    for (let slot = begin; slot < end; slot += 1) {
      const member = plan.neighborhoodMembers[slot];
      const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
      const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
      weightSum += fluid / ownership;
    }
    for (let slot = begin; slot < end; slot += 1) {
      const member = plan.neighborhoodMembers[slot];
      const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
      const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
      const weight = (fluid / ownership) / weightSum;
      const dest = cursor[member];
      sources[dest] = sourceIndex;
      weights[dest] = weight;
      cursor[member] = dest + 1;
    }
  }

  const storageBytes = (cellCount + 1) * 4
    + membershipCount * 4
    + membershipCount * 4
    + cellCount;

  return {
    method: SMALL_CELL_CSR_GATHER_LAYOUT,
    cellCount,
    offsets,
    sources,
    weights,
    resolvedSmallMask,
    membershipCount,
    smallCellCount: plan.smallCellIndices.length,
    resolvedSmallCellCount,
    unresolvedSmallCellCount,
    collisionRevisionHint,
    truncated: false,
    maximumMembershipBudget: maximumMemberships,
    storageBytes,
  };
}

/**
 * Apply recipient gather CSR (GPU finalize mirror). Matches scatter plan when
 * the inverted CSR was built without truncation.
 */
export function redistributeExtensiveRhsWithInvertedGatherCsr(
  csr: SmallCellInvertedOwnershipGatherCsr,
  extensiveRhsInput: ArrayLike<number>,
  requestedOptions: SmallCellOwnershipRhsOptions = {},
): SmallCellOwnershipRhsResult {
  if (extensiveRhsInput.length !== csr.cellCount) {
    throw new Error(
      `RHS gather CSR incohérent : ${extensiveRhsInput.length} valeurs, ${csr.cellCount} attendues.`,
    );
  }
  const strength = clamp01(finite(requestedOptions.strength, 1));
  const cellCount = csr.cellCount;
  const source = new Float64Array(cellCount);
  let nonFiniteInputCount = 0;
  let sourceSum = 0;
  let sourceL1Norm = 0;
  for (let index = 0; index < cellCount; index += 1) {
    const raw = Number(extensiveRhsInput[index]);
    const value = Number.isFinite(raw) ? raw : 0;
    if (!Number.isFinite(raw)) nonFiniteInputCount += 1;
    source[index] = value;
    sourceSum += value;
    sourceL1Norm += Math.abs(value);
  }

  const redistributed = new Float64Array(cellCount);
  let membershipSlotsUsed = 0;
  for (let index = 0; index < cellCount; index += 1) {
    const base = csr.resolvedSmallMask[index] === 1 ? 0 : source[index];
    let gathered = 0;
    const begin = csr.offsets[index];
    const end = csr.offsets[index + 1];
    for (let slot = begin; slot < end; slot += 1) {
      gathered += source[csr.sources[slot]] * csr.weights[slot];
      membershipSlotsUsed += 1;
    }
    redistributed[index] = base + gathered;
  }

  const output = new Float64Array(cellCount);
  let redistributedSum = 0;
  let blendedSum = 0;
  let l1 = 0;
  let l2Squared = 0;
  let lInf = 0;
  let nonFiniteOutputCount = 0;
  for (let index = 0; index < cellCount; index += 1) {
    redistributedSum += redistributed[index];
    const value = source[index] + strength * (redistributed[index] - source[index]);
    output[index] = Number.isFinite(value) ? value : 0;
    if (!Number.isFinite(value)) nonFiniteOutputCount += 1;
    blendedSum += output[index];
    const delta = output[index] - source[index];
    l1 += Math.abs(delta);
    l2Squared += delta * delta;
    lInf = Math.max(lInf, Math.abs(delta));
  }

  return {
    extensiveRhs: output,
    metrics: {
      method: SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD,
      cellCount,
      smallCellCount: csr.smallCellCount,
      resolvedSmallCellCount: csr.resolvedSmallCellCount,
      unresolvedSmallCellCount: csr.unresolvedSmallCellCount,
      transferredSourceCount: csr.resolvedSmallCellCount,
      membershipSlotsUsed,
      sourceSum,
      sourceL1Norm,
      redistributedSum,
      blendedSum,
      absoluteConservationError: Math.abs(blendedSum - sourceSum),
      relativeConservationError: Math.abs(blendedSum - sourceSum) / Math.max(EPSILON, sourceL1Norm),
      l1Change: l1,
      l2Change: Math.sqrt(l2Squared),
      lInfChange: lInf,
      nonFiniteInputCount,
      nonFiniteOutputCount,
      strength,
    },
  };
}

/**
 * Scatter each small-cell extensive RHS across its CSR neighbourhood with
 * ownership-aware weights, then blend with the source field by strength.
 */
export function redistributeExtensiveRhsWithOwnershipPlan(
  plan: SmallCellNeighborhoodPlan,
  extensiveRhsInput: ArrayLike<number>,
  requestedOptions: SmallCellOwnershipRhsOptions = {},
): SmallCellOwnershipRhsResult {
  const cellCount = plan.fluidFractions.length;
  if (extensiveRhsInput.length !== cellCount) {
    throw new Error(
      `RHS ownership CSR incohérent : ${extensiveRhsInput.length} valeurs, ${cellCount} attendues.`,
    );
  }
  const strength = clamp01(finite(requestedOptions.strength, 1));
  const keepUnresolvedSource = requestedOptions.keepUnresolvedSource !== false;

  const source = new Float64Array(cellCount);
  let nonFiniteInputCount = 0;
  let sourceSum = 0;
  let sourceL1Norm = 0;
  for (let index = 0; index < cellCount; index += 1) {
    const raw = Number(extensiveRhsInput[index]);
    const value = Number.isFinite(raw) ? raw : 0;
    if (!Number.isFinite(raw)) nonFiniteInputCount += 1;
    source[index] = value;
    sourceSum += value;
    sourceL1Norm += Math.abs(value);
  }

  const redistributed = new Float64Array(cellCount);
  // Regular (non-small) cells keep their extensive RHS unless a small cell scatters onto them.
  const isSmall = new Uint8Array(cellCount);
  for (let ordinal = 0; ordinal < plan.smallCellIndices.length; ordinal += 1) {
    isSmall[plan.smallCellIndices[ordinal]] = 1;
  }
  for (let index = 0; index < cellCount; index += 1) {
    if (!isSmall[index] && plan.fluidFractions[index] > 0) {
      redistributed[index] += source[index];
    }
  }

  let resolvedSmallCellCount = 0;
  let unresolvedSmallCellCount = 0;
  let transferredSourceCount = 0;
  let membershipSlotsUsed = 0;

  for (let ordinal = 0; ordinal < plan.smallCellIndices.length; ordinal += 1) {
    const sourceIndex = plan.smallCellIndices[ordinal];
    const begin = plan.neighborhoodOffsets[ordinal];
    const end = plan.neighborhoodOffsets[ordinal + 1];
    const resolved = plan.resolved[ordinal] === 1;
    const B = source[sourceIndex];

    if (!resolved || end <= begin) {
      unresolvedSmallCellCount += 1;
      if (keepUnresolvedSource) redistributed[sourceIndex] += B;
      continue;
    }

    let weightSum = 0;
    for (let slot = begin; slot < end; slot += 1) {
      const member = plan.neighborhoodMembers[slot];
      const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
      const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
      weightSum += fluid / ownership;
    }
    if (weightSum <= EPSILON) {
      unresolvedSmallCellCount += 1;
      if (keepUnresolvedSource) redistributed[sourceIndex] += B;
      continue;
    }

    resolvedSmallCellCount += 1;
    if (Math.abs(B) > EPSILON) transferredSourceCount += 1;
    for (let slot = begin; slot < end; slot += 1) {
      const member = plan.neighborhoodMembers[slot];
      const fluid = Math.max(FLUID_EPSILON, plan.fluidFractions[member] ?? 0);
      const ownership = Math.max(1, plan.overlapCounts[member] ?? 1);
      const weight = (fluid / ownership) / weightSum;
      redistributed[member] += B * weight;
      membershipSlotsUsed += 1;
    }
  }

  const output = new Float64Array(cellCount);
  let redistributedSum = 0;
  let blendedSum = 0;
  let l1 = 0;
  let l2Squared = 0;
  let lInf = 0;
  let nonFiniteOutputCount = 0;
  for (let index = 0; index < cellCount; index += 1) {
    redistributedSum += redistributed[index];
    const value = source[index] + strength * (redistributed[index] - source[index]);
    output[index] = Number.isFinite(value) ? value : 0;
    if (!Number.isFinite(value)) nonFiniteOutputCount += 1;
    blendedSum += output[index];
    const delta = output[index] - source[index];
    l1 += Math.abs(delta);
    l2Squared += delta * delta;
    lInf = Math.max(lInf, Math.abs(delta));
  }

  return {
    extensiveRhs: output,
    metrics: {
      method: SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD,
      cellCount,
      smallCellCount: plan.smallCellIndices.length,
      resolvedSmallCellCount,
      unresolvedSmallCellCount,
      transferredSourceCount,
      membershipSlotsUsed,
      sourceSum,
      sourceL1Norm,
      redistributedSum,
      blendedSum,
      absoluteConservationError: Math.abs(blendedSum - sourceSum),
      relativeConservationError: Math.abs(blendedSum - sourceSum) / Math.max(EPSILON, sourceL1Norm),
      l1Change: l1,
      l2Change: Math.sqrt(l2Squared),
      lInfChange: lInf,
      nonFiniteInputCount,
      nonFiniteOutputCount,
      strength,
    },
  };
}

export function createOwnershipVsOneRingComparison(
  ownership: SmallCellOwnershipRhsResult,
  oneRing: { extensiveRhs: Float64Array; metrics: { relativeConservationError: number } },
  clampExtensive: Float64Array,
): {
  ownershipVsOneRingL1: number;
  ownershipVsClampL1: number;
  oneRingVsClampL1: number;
  ownershipConservation: number;
  oneRingConservation: number;
} {
  const n = ownership.extensiveRhs.length;
  let o1 = 0;
  let oc = 0;
  let r1 = 0;
  for (let i = 0; i < n; i += 1) {
    o1 += Math.abs(ownership.extensiveRhs[i] - oneRing.extensiveRhs[i]);
    oc += Math.abs(ownership.extensiveRhs[i] - clampExtensive[i]);
    r1 += Math.abs(oneRing.extensiveRhs[i] - clampExtensive[i]);
  }
  return {
    ownershipVsOneRingL1: o1 / Math.max(1, n),
    ownershipVsClampL1: oc / Math.max(1, n),
    oneRingVsClampL1: r1 / Math.max(1, n),
    ownershipConservation: ownership.metrics.relativeConservationError,
    oneRingConservation: oneRing.metrics.relativeConservationError,
  };
}
