/**
 * User-triggered three-way extensive-RHS comparison plus optional GPU finalize
 * divergence parity for ownership CSR:
 * clamp (identity) / one-ring gather / CSR ownership gather / GPU TSL finalize.
 */

import {
  redistributePressureRhsOneRingFromGeometry,
  type SmallCellGpuRhsGeometry,
} from './smallCellGpuRhsRedistribution.ts';
import {
  createOwnershipVsOneRingComparison,
  exportInvertedOwnershipGatherCsr,
  exportNeighborhoodPlanCsrBuffers,
  redistributeExtensiveRhsWithInvertedGatherCsr,
  redistributeExtensiveRhsWithOwnershipPlan,
  SMALL_CELL_CSR_GATHER_LAYOUT,
  SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD,
  type SmallCellCsrBuffers,
  type SmallCellInvertedOwnershipGatherCsr,
} from './smallCellOwnershipRhsGather.ts';
import {
  buildSmallCellNeighborhoodPlan,
  createNeighborhoodPlanGpuFeasibility,
  type SmallCellGpuPrebuildFeasibility,
  type SmallCellNeighborhoodPlan,
  type SmallCellStudyOptions,
} from './smallCellStateRedistribution.ts';

export const SMALL_CELL_OWNERSHIP_CSR_DIAGNOSTIC_METHOD =
  'clamp-one-ring-csr-ownership-gpu-divergence-parity-v2' as const;

export interface OwnershipScalarFieldSummary {
  sampleCount: number;
  nonFiniteCount: number;
  sum: number;
  l1: number;
  l2: number;
  lInf: number;
  minimum: number;
  maximum: number;
}

export interface OwnershipScalarFieldComparison {
  sampleCount: number;
  meanAbsoluteError: number;
  maximumAbsoluteError: number;
  relativeL1Error: number;
  changedSampleCount: number;
}

export interface OwnershipGpuFinalizeParity {
  executed: boolean;
  method: typeof SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD;
  gatherLayout: typeof SMALL_CELL_CSR_GATHER_LAYOUT;
  csrStatus: string;
  csrMembershipCount: number;
  csrResolvedSmallCellCount: number;
  csrTruncated: boolean;
  strength: number;
  minimumFluidFraction: number;
  ownershipActiveDuringReadback: boolean;
  readbackTextureCount: number;
  gpuDivergence: OwnershipScalarFieldSummary;
  cpuDivergenceMirror: OwnershipScalarFieldSummary;
  gpuVsCpuDivergence: OwnershipScalarFieldComparison;
  note: string;
}

export interface SmallCellOwnershipCsrDiagnosticReport {
  schemaVersion: 2;
  generatedAt: string;
  method: typeof SMALL_CELL_OWNERSHIP_CSR_DIAGNOSTIC_METHOD;
  ownershipMethod: typeof SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD;
  dimensions: readonly [number, number, number];
  collisionRevision: number | null;
  gridMode: 'fluid-resampled' | 'collision' | 'packed-same-resolution';
  neighborhoods: SmallCellNeighborhoodPlan['metrics'];
  gpuPrebuildFeasibility: SmallCellGpuPrebuildFeasibility;
  csr: {
    method: SmallCellCsrBuffers['method'];
    smallCellCount: number;
    membershipCount: number;
    storageBytes: number;
  };
  paths: {
    clamp: { relativeConservationError: number; note: string };
    oneRing: {
      method: string;
      relativeConservationError: number;
      smallCellCount: number;
      resolvedSmallCellCount: number;
      unresolvedSmallCellCount: number;
      l1Change: number;
    };
    ownershipCsr: {
      method: string;
      relativeConservationError: number;
      smallCellCount: number;
      resolvedSmallCellCount: number;
      unresolvedSmallCellCount: number;
      membershipSlotsUsed: number;
      l1Change: number;
    };
  };
  comparisons: {
    ownershipVsOneRingL1: number;
    ownershipVsClampL1: number;
    oneRingVsClampL1: number;
  };
  /** Present when the engine ran ownership finalize + divergence readback. */
  gpuParity: OwnershipGpuFinalizeParity | null;
  timings?: {
    totalCpuMilliseconds: number;
    seedCpuMilliseconds?: number;
    readbackCpuMilliseconds?: number;
    cpuCompareMilliseconds?: number;
    csrRebuildMilliseconds?: number;
    readbackCount?: number;
  };
  warnings: string[];
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    runtimeDefaultStillClamp: true;
    oneRingStillExperimentalOptIn: true;
    ownershipCsrOptInSolver: true;
    gpuFinalizeParityMeasured: boolean;
    /** True only when GPU vs CPU divergence relative L1 is below a soft heuristic. */
    provesTslParity: boolean;
  };
}

const EPSILON = 1e-12;
const FLUID_SOLID_THRESHOLD = 0.001;
/** Soft band for RGBA16F + plan resampling noise; not a certification threshold. */
const TSL_PARITY_RELATIVE_L1_HEURISTIC = 5e-3;

function l1Mean(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  const n = a.length;
  for (let i = 0; i < n; i += 1) s += Math.abs(Number(a[i]) - Number(b[i]));
  return s / Math.max(1, n);
}

function summarizeField(values: ArrayLike<number>): OwnershipScalarFieldSummary {
  let nonFiniteCount = 0;
  let sum = 0;
  let l1 = 0;
  let l2Squared = 0;
  let lInf = 0;
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  const n = values.length;
  for (let i = 0; i < n; i += 1) {
    const raw = Number(values[i]);
    const value = Number.isFinite(raw) ? raw : 0;
    if (!Number.isFinite(raw)) nonFiniteCount += 1;
    sum += value;
    l1 += Math.abs(value);
    l2Squared += value * value;
    lInf = Math.max(lInf, Math.abs(value));
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  if (!Number.isFinite(minimum)) minimum = 0;
  if (!Number.isFinite(maximum)) maximum = 0;
  return {
    sampleCount: n,
    nonFiniteCount,
    sum,
    l1,
    l2: Math.sqrt(l2Squared),
    lInf,
    minimum,
    maximum,
  };
}

function compareFields(
  gpu: ArrayLike<number>,
  cpu: ArrayLike<number>,
): OwnershipScalarFieldComparison {
  const n = Math.min(gpu.length, cpu.length);
  let absSum = 0;
  let maxAbs = 0;
  let cpuL1 = 0;
  let changed = 0;
  for (let i = 0; i < n; i += 1) {
    const g = Number.isFinite(Number(gpu[i])) ? Number(gpu[i]) : 0;
    const c = Number.isFinite(Number(cpu[i])) ? Number(cpu[i]) : 0;
    const d = Math.abs(g - c);
    absSum += d;
    maxAbs = Math.max(maxAbs, d);
    cpuL1 += Math.abs(c);
    if (d > 1e-12) changed += 1;
  }
  return {
    sampleCount: n,
    meanAbsoluteError: absSum / Math.max(1, n),
    maximumAbsoluteError: maxAbs,
    relativeL1Error: absSum / Math.max(EPSILON, cpuL1),
    changedSampleCount: changed,
  };
}

/**
 * Mirrors volume/divergence-finalize normalisation after extensive redistribution:
 * D = B / max(α, α_min) when α > solid threshold, else 0.
 */
export function normalizeExtensiveRhsToDivergence(
  extensiveRhs: ArrayLike<number>,
  fluidFractions: ArrayLike<number>,
  minimumFluidFraction: number,
): Float64Array {
  const n = extensiveRhs.length;
  if (fluidFractions.length !== n) {
    throw new Error(
      `Normalisation divergence incohérente : RHS ${n}, fractions ${fluidFractions.length}.`,
    );
  }
  const minFluid = Math.max(0.02, Math.min(0.5, minimumFluidFraction));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const fluid = Number(fluidFractions[i]);
    const alpha = Number.isFinite(fluid) ? fluid : 0;
    if (alpha <= FLUID_SOLID_THRESHOLD) {
      out[i] = 0;
      continue;
    }
    const extensive = Number(extensiveRhs[i]);
    const b = Number.isFinite(extensive) ? extensive : 0;
    out[i] = b / Math.max(alpha, minFluid);
  }
  return out;
}

export function createOwnershipGpuFinalizeParity(input: {
  gpuDivergence: ArrayLike<number>;
  extensiveRhs: ArrayLike<number>;
  fluidFractions: ArrayLike<number>;
  invertedCsr: SmallCellInvertedOwnershipGatherCsr;
  strength: number;
  minimumFluidFraction: number;
  csrStatus: string;
  ownershipActiveDuringReadback: boolean;
  readbackTextureCount?: number;
}): OwnershipGpuFinalizeParity {
  const gather = redistributeExtensiveRhsWithInvertedGatherCsr(
    input.invertedCsr,
    input.extensiveRhs,
    { strength: input.strength },
  );
  const cpuDivergence = normalizeExtensiveRhsToDivergence(
    gather.extensiveRhs,
    input.fluidFractions,
    input.minimumFluidFraction,
  );
  const gpuVsCpuDivergence = compareFields(input.gpuDivergence, cpuDivergence);
  return {
    executed: true,
    method: SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD,
    gatherLayout: SMALL_CELL_CSR_GATHER_LAYOUT,
    csrStatus: input.csrStatus,
    csrMembershipCount: input.invertedCsr.membershipCount,
    csrResolvedSmallCellCount: input.invertedCsr.resolvedSmallCellCount,
    csrTruncated: input.invertedCsr.truncated,
    strength: input.strength,
    minimumFluidFraction: input.minimumFluidFraction,
    ownershipActiveDuringReadback: input.ownershipActiveDuringReadback,
    readbackTextureCount: input.readbackTextureCount ?? 2,
    gpuDivergence: summarizeField(input.gpuDivergence),
    cpuDivergenceMirror: summarizeField(cpuDivergence),
    gpuVsCpuDivergence,
    note:
      'GPU divergence from ownership finalize vs CPU inverted-gather + α normalisation. '
      + 'RGBA16F quantization and linear aperture resampling limit exact bit parity.',
  };
}

export function createOwnershipCsrRhsDiagnosticReport(input: {
  packedApertures: Uint8Array;
  dimensions: readonly [number, number, number];
  extensiveRhs: ArrayLike<number>;
  geometry?: SmallCellGpuRhsGeometry;
  studyOptions?: SmallCellStudyOptions;
  strength?: number;
  collisionRevision?: number | null;
  gridMode?: SmallCellOwnershipCsrDiagnosticReport['gridMode'];
  gpuParity?: OwnershipGpuFinalizeParity | null;
  timings?: SmallCellOwnershipCsrDiagnosticReport['timings'];
}): SmallCellOwnershipCsrDiagnosticReport {
  const dimensions = [...input.dimensions] as [number, number, number];
  const plan = buildSmallCellNeighborhoodPlan(
    input.packedApertures,
    dimensions,
    input.studyOptions,
  );
  const feasibility = createNeighborhoodPlanGpuFeasibility(plan, input.packedApertures);
  const csr = exportNeighborhoodPlanCsrBuffers(plan, input.collisionRevision ?? null);
  const strength = input.strength ?? 1;

  const ownership = redistributeExtensiveRhsWithOwnershipPlan(plan, input.extensiveRhs, {
    strength,
  });

  const geometry = input.geometry ?? {
    dimensions,
    fluidFraction: plan.fluidFractions,
    faceOpenX: (() => {
      const [nx, ny, nz] = dimensions;
      const faces = new Float64Array((nx + 1) * ny * nz);
      faces.fill(1);
      return faces;
    })(),
    faceOpenY: (() => {
      const [nx, ny, nz] = dimensions;
      const faces = new Float64Array(nx * (ny + 1) * nz);
      faces.fill(1);
      return faces;
    })(),
    faceOpenZ: (() => {
      const [nx, ny, nz] = dimensions;
      const faces = new Float64Array(nx * ny * (nz + 1));
      faces.fill(1);
      return faces;
    })(),
  };

  const oneRing = redistributePressureRhsOneRingFromGeometry(geometry, input.extensiveRhs, {
    enabled: true,
    minimumFluidFraction: plan.metrics.minimumFluidFraction,
    minimumOpenFace: plan.metrics.minimumFaceAperture,
    strength,
  });

  const clampExtensive = Float64Array.from(
    { length: input.extensiveRhs.length },
    (_, i) => Number(input.extensiveRhs[i]) || 0,
  );

  const comparisons = createOwnershipVsOneRingComparison(ownership, oneRing, clampExtensive);
  comparisons.ownershipVsOneRingL1 = l1Mean(ownership.extensiveRhs, oneRing.extensiveRhs);
  comparisons.ownershipVsClampL1 = l1Mean(ownership.extensiveRhs, clampExtensive);
  comparisons.oneRingVsClampL1 = l1Mean(oneRing.extensiveRhs, clampExtensive);

  const gpuParity = input.gpuParity ?? null;
  const warnings: string[] = [];
  if (plan.metrics.smallCellCount === 0) {
    warnings.push('Aucune petite cellule : les trois chemins coïncident avec le RHS brut.');
  }
  if (ownership.metrics.relativeConservationError > 1e-9) {
    warnings.push(
      `Conservation ownership CSR ${ownership.metrics.relativeConservationError.toExponential(3)}.`,
    );
  }
  if (oneRing.metrics.relativeConservationError > 1e-9) {
    warnings.push(
      `Conservation one-ring ${oneRing.metrics.relativeConservationError.toExponential(3)}.`,
    );
  }
  if (feasibility.gpuBudgetHints.exceedsRecommendedMaxNeighborhoodSize) {
    warnings.push(
      `Voisinage max ${feasibility.maximumNeighborhoodSize} > clamp GPU recommandé ${feasibility.gpuBudgetHints.recommendedMaxNeighborhoodSize}.`,
    );
  }
  if (gpuParity?.executed) {
    if (gpuParity.gpuVsCpuDivergence.relativeL1Error > TSL_PARITY_RELATIVE_L1_HEURISTIC) {
      warnings.push(
        `Parité GPU/CPU divergence L1 rel. ${gpuParity.gpuVsCpuDivergence.relativeL1Error.toExponential(3)} `
        + `> heuristique ${TSL_PARITY_RELATIVE_L1_HEURISTIC}.`,
      );
    }
    if (gpuParity.csrTruncated) {
      warnings.push('CSR ownership tronqué sur le budget GPU pendant le diagnostic.');
    }
    if (!gpuParity.ownershipActiveDuringReadback) {
      warnings.push('Ownership n’était pas actif pendant le readback finalize (fallback clamp).');
    }
  } else {
    warnings.push('Parité GPU finalize non exécutée (CPU three-way seulement).');
  }

  const provesTslParity = Boolean(
    gpuParity?.executed
    && gpuParity.ownershipActiveDuringReadback
    && gpuParity.gpuVsCpuDivergence.relativeL1Error <= TSL_PARITY_RELATIVE_L1_HEURISTIC,
  );

  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    method: SMALL_CELL_OWNERSHIP_CSR_DIAGNOSTIC_METHOD,
    ownershipMethod: SMALL_CELL_CSR_OWNERSHIP_RHS_METHOD,
    dimensions,
    collisionRevision: input.collisionRevision ?? null,
    gridMode: input.gridMode ?? 'packed-same-resolution',
    neighborhoods: plan.metrics,
    gpuPrebuildFeasibility: feasibility,
    csr: {
      method: csr.method,
      smallCellCount: csr.smallCellIndices.length,
      membershipCount: csr.members.length,
      storageBytes: (csr.smallCellIndices.length + 1) * 4
        + csr.members.length * 4
        + csr.ownershipWeights.length * 4
        + csr.resolved.length,
    },
    paths: {
      clamp: {
        relativeConservationError: 0,
        note: 'Extensive identity before local alpha normalisation (finalize).',
      },
      oneRing: {
        method: oneRing.metrics.method,
        relativeConservationError: oneRing.metrics.relativeConservationError,
        smallCellCount: oneRing.metrics.smallCellCount,
        resolvedSmallCellCount: oneRing.metrics.resolvedSmallCellCount,
        unresolvedSmallCellCount: oneRing.metrics.unresolvedSmallCellCount,
        l1Change: oneRing.metrics.l1Change,
      },
      ownershipCsr: {
        method: ownership.metrics.method,
        relativeConservationError: ownership.metrics.relativeConservationError,
        smallCellCount: ownership.metrics.smallCellCount,
        resolvedSmallCellCount: ownership.metrics.resolvedSmallCellCount,
        unresolvedSmallCellCount: ownership.metrics.unresolvedSmallCellCount,
        membershipSlotsUsed: ownership.metrics.membershipSlotsUsed,
        l1Change: ownership.metrics.l1Change,
      },
    },
    comparisons,
    gpuParity,
    timings: input.timings,
    warnings,
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      runtimeDefaultStillClamp: true,
      oneRingStillExperimentalOptIn: true,
      ownershipCsrOptInSolver: true,
      gpuFinalizeParityMeasured: Boolean(gpuParity?.executed),
      provesTslParity,
    },
  };
}

/** Re-export for engine callers that need the same inverted plan as GPU upload. */
export function buildInvertedOwnershipPlanForDiagnostic(
  packedApertures: Uint8Array,
  dimensions: readonly [number, number, number],
  studyOptions?: SmallCellStudyOptions,
  options?: { maximumMemberships?: number; collisionRevisionHint?: number | null },
): {
  plan: SmallCellNeighborhoodPlan;
  inverted: SmallCellInvertedOwnershipGatherCsr;
} {
  const plan = buildSmallCellNeighborhoodPlan(packedApertures, dimensions, studyOptions);
  const inverted = exportInvertedOwnershipGatherCsr(plan, options);
  return { plan, inverted };
}
