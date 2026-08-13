import type { VolumeFieldTextureSnapshot } from '../types';
import {
  computeAperturePressureResidual,
  summarizePressureResidual,
  type PressureResidualNorms,
} from './aperturePressureOracle.ts';
import {
  compareScalarFields,
  decodeRgba16fRedChannel,
  summarizeScalarField,
  type ScalarFieldComparison,
  type ScalarFieldSummary,
} from './smallCellGpuRhsDiagnostics.ts';
import {
  buildRuntimeApertureGeometry,
  type RuntimeApertureGeometry,
} from './runtimeApertureSampling.ts';

export const PRESSURE_CONVERGENCE_DIAGNOSTIC_METHOD =
  'same-rhs-same-warm-start-jacobi-iteration-sweep-v1' as const;
export const PRESSURE_CONVERGENCE_RECOMMENDATION_METHOD =
  'lowest-iteration-within-residual-floor-tolerance-v1' as const;
export const PRESSURE_CONVERGENCE_DIAGNOSTIC_SCHEMA_VERSION = 1 as const;

const FLUID_EPSILON = 1 / 255;
const EPSILON = 1e-12;
const DEFAULT_ITERATION_COUNTS = [2, 4, 6, 8, 12, 16] as const;

export interface PressureConvergencePressureSampleInput {
  iterations: number;
  pressure: VolumeFieldTextureSnapshot;
  cpuMilliseconds?: number;
}

export interface PressureConvergenceDiagnosticInput {
  applicationVersion: string;
  quality: string;
  generatedAt?: string;
  collisionRevision: number;
  faceApertureRequestedMode: string;
  faceApertureActiveMode: string;
  faceApertureMethod: string;
  smallCellStabilizationMode: string;
  simulationTime: number;
  simulationDimensions: readonly [number, number, number];
  collisionDimensions: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  packedApertures: Uint8Array;
  minimumFluidFraction: number;
  requestedIterationCounts?: readonly number[];
  rawRhs: VolumeFieldTextureSnapshot;
  divergence: VolumeFieldTextureSnapshot;
  pressureSamples: PressureConvergencePressureSampleInput[];
  timings?: {
    totalCpuMilliseconds?: number;
    setupCpuMilliseconds?: number;
    seedCpuMilliseconds?: number;
    saveRestoreCpuMilliseconds?: number;
    readbackCpuMilliseconds?: number;
    computeDispatchCount?: number;
    jacobiDispatchCount?: number;
    readbackCount?: number;
    /** Production-like cost of one raw+finalize split (always present). */
    divergenceSplitDispatchCount?: number;
  };
}

export interface PressureResidualMaskedSummary extends PressureResidualNorms {
  mask: 'all-fluid-cells' | 'small-fluid-cells';
}

export interface PressureConvergenceSampleReport {
  iterations: number;
  incrementalIterations: number;
  pressure: ScalarFieldSummary;
  pressureDeltaFromPrevious: ScalarFieldComparison | null;
  residual: {
    allFluidCells: PressureResidualMaskedSummary;
    smallFluidCells: PressureResidualMaskedSummary;
  };
  residualL2RatioFromPrevious: number | null;
  residualLInfRatioFromPrevious: number | null;
  residualL2RatioFromFirst: number;
  residualLInfRatioFromFirst: number;
  cpuMilliseconds: number;
}

export interface VolumePressureConvergenceDiagnosticReport {
  schemaVersion: typeof PRESSURE_CONVERGENCE_DIAGNOSTIC_SCHEMA_VERSION;
  generatedAt: string;
  applicationVersion: string;
  method: typeof PRESSURE_CONVERGENCE_DIAGNOSTIC_METHOD;
  recommendationMethod: typeof PRESSURE_CONVERGENCE_RECOMMENDATION_METHOD;
  quality: string;
  collisionRevision: number;
  faceApertureRequestedMode: string;
  faceApertureActiveMode: string;
  faceApertureMethod: string;
  smallCellStabilizationMode: string;
  simulationTime: number;
  simulationDimensions: readonly [number, number, number];
  collisionDimensions: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  cellWorldSize: readonly [number, number, number];
  parameters: {
    minimumFluidFraction: number;
    requestedIterationCounts: number[];
    effectiveIterationCounts: number[];
    residualL2FloorTolerance: number;
    residualLInfFloorTolerance: number;
  };
  runtimeSampling: {
    method: 'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1';
    collisionFieldResampledToFluidGrid: true;
    outerDomainFacesAreOpen: true;
  };
  readback: {
    textureCount: number;
    byteLength: number;
    format: 'rgba16float';
    explicitUserTriggeredReadback: true;
  };
  timings: {
    totalCpuMilliseconds: number;
    setupCpuMilliseconds: number;
    pressurePathCpuMilliseconds: number;
    seedCpuMilliseconds: number;
    saveRestoreCpuMilliseconds: number;
    readbackCpuMilliseconds: number;
    computeDispatchCount: number;
    jacobiDispatchCount: number;
    readbackCount: number;
    divergenceSplitDispatchCount: number;
  };
  rawRhs: ScalarFieldSummary;
  divergence: ScalarFieldSummary;
  smallCellCount: number;
  samples: PressureConvergenceSampleReport[];
  residualFloor: {
    l2: number;
    lInf: number;
    achievedAtIterations: number;
  };
  recommendedIterations: number;
  recommendationReason: string;
  monotonicityViolationCount: number;
  diminishingReturnIteration: number | null;
  warnings: string[];
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    sourceVelocityField: 'velocityB-preprojection-from-last-completed-substep';
    sameDivergenceForEveryIterationCount: true;
    samePressureWarmStartForEveryIterationCount: true;
    pressureStateRestoredAfterDiagnostic: true;
    rgba16floatReadbackQuantized: true;
    recommendationIsHeuristic: true;
    provesGeneratedTslConvergence: false;
    provesScientificAccuracy: false;
  };
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function evenIterationCount(value: unknown): number {
  const rounded = Math.round(clamp(finite(value, 2), 2, 64));
  return rounded % 2 === 0 ? rounded : Math.min(64, rounded + 1);
}

export function normalizePressureIterationCounts(
  requested: readonly number[] | undefined,
): number[] {
  const source = requested && requested.length > 0
    ? requested
    : DEFAULT_ITERATION_COUNTS;
  return Array.from(new Set(source.map(evenIterationCount))).sort((left, right) => left - right);
}

function assertSnapshot(
  snapshot: VolumeFieldTextureSnapshot,
  dimensions: readonly [number, number, number],
  label: string,
): void {
  if (
    snapshot.grid[0] !== dimensions[0]
    || snapshot.grid[1] !== dimensions[1]
    || snapshot.grid[2] !== dimensions[2]
  ) {
    throw new Error(`${label} ne correspond pas à la grille de simulation.`);
  }
  const minimumBytesPerRow = dimensions[0] * 8;
  if (!Number.isInteger(snapshot.bytesPerRow) || snapshot.bytesPerRow < minimumBytesPerRow) {
    throw new Error(`${label} possède un bytesPerRow invalide.`);
  }
  const minimumByteLength = snapshot.bytesPerRow * dimensions[1] * dimensions[2];
  if (!(snapshot.data instanceof ArrayBuffer) || snapshot.data.byteLength < minimumByteLength) {
    throw new Error(`${label} est tronqué.`);
  }
}

function removeFluidWeightedPressureGauge(
  pressure: Float64Array,
  geometry: RuntimeApertureGeometry,
): Float64Array {
  let weightedSum = 0;
  let weightTotal = 0;
  for (let index = 0; index < pressure.length; index += 1) {
    const fluid = clamp(finite(geometry.fluidFraction[index]), 0, 1);
    if (fluid <= FLUID_EPSILON) continue;
    weightedSum += finite(pressure[index]) * fluid;
    weightTotal += fluid;
  }
  const mean = weightTotal > EPSILON ? weightedSum / weightTotal : 0;
  const normalized = new Float64Array(pressure.length);
  for (let index = 0; index < pressure.length; index += 1) {
    normalized[index] = finite(pressure[index]) - mean;
  }
  return normalized;
}

function summarizeMaskedResidual(
  residual: Float64Array,
  geometry: RuntimeApertureGeometry,
  minimumFluidFraction: number,
  mask: PressureResidualMaskedSummary['mask'],
): PressureResidualMaskedSummary {
  const selected: number[] = [];
  for (let index = 0; index < residual.length; index += 1) {
    const fluid = clamp(finite(geometry.fluidFraction[index]), 0, 1);
    const include = mask === 'all-fluid-cells'
      ? fluid > FLUID_EPSILON
      : fluid > FLUID_EPSILON && fluid < minimumFluidFraction;
    if (include) selected.push(finite(residual[index]));
  }
  return {
    ...summarizePressureResidual(Float64Array.from(selected)),
    mask,
  };
}

function createResidualSummary(
  pressure: Float64Array,
  divergence: Float64Array,
  geometry: RuntimeApertureGeometry,
  cellWorldSize: readonly [number, number, number],
  minimumFluidFraction: number,
): PressureConvergenceSampleReport['residual'] {
  const residual = computeAperturePressureResidual({
    dimensions: geometry.dimensions,
    cellSize: cellWorldSize,
    fluidFraction: geometry.fluidFraction,
    faceOpenX: geometry.faceOpenX,
    faceOpenY: geometry.faceOpenY,
    faceOpenZ: geometry.faceOpenZ,
    divergence,
    minimumFluidFraction,
  }, pressure);
  return {
    allFluidCells: summarizeMaskedResidual(
      residual,
      geometry,
      minimumFluidFraction,
      'all-fluid-cells',
    ),
    smallFluidCells: summarizeMaskedResidual(
      residual,
      geometry,
      minimumFluidFraction,
      'small-fluid-cells',
    ),
  };
}

function ratio(candidate: number, reference: number): number | null {
  return Math.abs(reference) > EPSILON ? candidate / reference : null;
}

function recommendation(
  samples: PressureConvergenceSampleReport[],
): {
  recommendedIterations: number;
  reason: string;
  floorL2: number;
  floorLInf: number;
  floorIterations: number;
} {
  if (samples.length === 0) {
    throw new Error('Le diagnostic de convergence ne contient aucun échantillon.');
  }
  let floorSample = samples[0];
  for (const sample of samples) {
    const current = sample.residual.allFluidCells;
    const floor = floorSample.residual.allFluidCells;
    if (
      current.l2 < floor.l2 - EPSILON
      || (Math.abs(current.l2 - floor.l2) <= EPSILON && current.lInf < floor.lInf)
    ) {
      floorSample = sample;
    }
  }
  const floorL2 = floorSample.residual.allFluidCells.l2;
  const floorLInf = floorSample.residual.allFluidCells.lInf;
  const l2Limit = Math.max(1e-9, floorL2 * 1.15);
  const lInfLimit = Math.max(1e-9, floorLInf * 1.25);
  const chosen = samples.find((sample) => (
    sample.residual.allFluidCells.l2 <= l2Limit
    && sample.residual.allFluidCells.lInf <= lInfLimit
  )) ?? samples[samples.length - 1];
  const reason = chosen.iterations === floorSample.iterations
    ? `Le minimum mesuré est atteint à ${chosen.iterations} itérations.`
    : `${chosen.iterations} itérations est le premier point dans 15 % du plancher L2 et 25 % du plancher L∞ mesurés à ${floorSample.iterations} itérations.`;
  return {
    recommendedIterations: chosen.iterations,
    reason,
    floorL2,
    floorLInf,
    floorIterations: floorSample.iterations,
  };
}

export function createPressureConvergenceDiagnosticReport(
  input: PressureConvergenceDiagnosticInput,
): VolumePressureConvergenceDiagnosticReport {
  const dimensions = [...input.simulationDimensions] as [number, number, number];
  const collisionDimensions = [...input.collisionDimensions] as [number, number, number];
  const counts = normalizePressureIterationCounts(
    input.pressureSamples.map((sample) => sample.iterations),
  );
  if (counts.length !== input.pressureSamples.length) {
    throw new Error('Les échantillons de pression contiennent des itérations dupliquées ou invalides.');
  }
  assertSnapshot(input.rawRhs, dimensions, 'RHS brut');
  assertSnapshot(input.divergence, dimensions, 'Divergence');
  for (const sample of input.pressureSamples) {
    assertSnapshot(sample.pressure, dimensions, `Pression ${sample.iterations} itérations`);
  }

  const minimumFluidFraction = clamp(finite(input.minimumFluidFraction, 0.1), 0.02, 0.5);
  const geometry = buildRuntimeApertureGeometry(
    input.packedApertures,
    collisionDimensions,
    dimensions,
  );
  const cellWorldSize = [
    input.domainWorldSize[0] / dimensions[0],
    input.domainWorldSize[1] / dimensions[1],
    input.domainWorldSize[2] / dimensions[2],
  ] as const;
  const rawRhs = decodeRgba16fRedChannel(input.rawRhs);
  const divergence = decodeRgba16fRedChannel(input.divergence);
  const rawRhsSummary = summarizeScalarField(rawRhs);
  const divergenceSummary = summarizeScalarField(divergence);

  const orderedInputs = [...input.pressureSamples]
    .map((sample) => ({ ...sample, iterations: evenIterationCount(sample.iterations) }))
    .sort((left, right) => left.iterations - right.iterations);
  const samples: PressureConvergenceSampleReport[] = [];
  let previousPressure: Float64Array | null = null;
  let previousIterations = 0;
  let firstResidualL2 = 0;
  let firstResidualLInf = 0;
  let smallCellCount = 0;
  for (const fluid of geometry.fluidFraction) {
    if (fluid > FLUID_EPSILON && fluid < minimumFluidFraction) smallCellCount += 1;
  }

  for (const inputSample of orderedInputs) {
    const pressure = decodeRgba16fRedChannel(inputSample.pressure);
    const normalizedPressure = removeFluidWeightedPressureGauge(pressure, geometry);
    const residual = createResidualSummary(
      pressure,
      divergence,
      geometry,
      cellWorldSize,
      minimumFluidFraction,
    );
    const residualL2 = residual.allFluidCells.l2;
    const residualLInf = residual.allFluidCells.lInf;
    if (samples.length === 0) {
      firstResidualL2 = residualL2;
      firstResidualLInf = residualLInf;
    }
    const previousSample = samples.at(-1) ?? null;
    samples.push({
      iterations: inputSample.iterations,
      incrementalIterations: inputSample.iterations - previousIterations,
      pressure: summarizeScalarField(pressure),
      pressureDeltaFromPrevious: previousPressure
        ? compareScalarFields(normalizedPressure, previousPressure)
        : null,
      residual,
      residualL2RatioFromPrevious: previousSample
        ? ratio(residualL2, previousSample.residual.allFluidCells.l2)
        : null,
      residualLInfRatioFromPrevious: previousSample
        ? ratio(residualLInf, previousSample.residual.allFluidCells.lInf)
        : null,
      residualL2RatioFromFirst: Math.abs(firstResidualL2) > EPSILON
        ? residualL2 / firstResidualL2
        : 0,
      residualLInfRatioFromFirst: Math.abs(firstResidualLInf) > EPSILON
        ? residualLInf / firstResidualLInf
        : 0,
      cpuMilliseconds: Math.max(0, finite(inputSample.cpuMilliseconds)),
    });
    previousPressure = normalizedPressure;
    previousIterations = inputSample.iterations;
  }

  const recommended = recommendation(samples);
  let monotonicityViolationCount = 0;
  let diminishingReturnIteration: number | null = null;
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1].residual.allFluidCells.l2;
    const current = samples[index].residual.allFluidCells.l2;
    if (current > previous * 1.02 + EPSILON) monotonicityViolationCount += 1;
    const improvement = previous > EPSILON ? (previous - current) / previous : 0;
    if (diminishingReturnIteration === null && improvement >= 0 && improvement < 0.05) {
      diminishingReturnIteration = samples[index].iterations;
    }
  }

  const warnings: string[] = [];
  if (rawRhsSummary.l1 <= 1e-9) {
    warnings.push('Le RHS brut est presque nul : le sweep ne sollicite pas réellement le solveur de pression.');
  }
  if (smallCellCount === 0) {
    warnings.push('Aucune petite cellule n’est présente au seuil courant sur la grille fluide échantillonnée.');
  }
  if (monotonicityViolationCount > 0) {
    warnings.push(`${monotonicityViolationCount} hausse(s) du résidu L2 supérieure(s) à 2 % ont été observées.`);
  }
  if (recommended.recommendedIterations === samples.at(-1)?.iterations) {
    warnings.push('La recommandation atteint le maximum testé : étendre le sweep avant de conclure.');
  }
  if (samples.some((sample) => (
    sample.pressure.nonFiniteCount > 0
    || sample.residual.allFluidCells.l1 === Number.POSITIVE_INFINITY
  ))) {
    warnings.push('Des valeurs non finies ont été observées dans les champs de pression ou leurs résidus.');
  }

  const readbackByteLength = input.rawRhs.data.byteLength
    + input.divergence.data.byteLength
    + input.pressureSamples.reduce((sum, sample) => sum + sample.pressure.data.byteLength, 0);
  const pressurePathCpuMilliseconds = input.pressureSamples.reduce(
    (sum, sample) => sum + Math.max(0, finite(sample.cpuMilliseconds)),
    0,
  );

  return {
    schemaVersion: PRESSURE_CONVERGENCE_DIAGNOSTIC_SCHEMA_VERSION,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    applicationVersion: input.applicationVersion,
    method: PRESSURE_CONVERGENCE_DIAGNOSTIC_METHOD,
    recommendationMethod: PRESSURE_CONVERGENCE_RECOMMENDATION_METHOD,
    quality: input.quality,
    collisionRevision: input.collisionRevision,
    faceApertureRequestedMode: input.faceApertureRequestedMode,
    faceApertureActiveMode: input.faceApertureActiveMode,
    faceApertureMethod: input.faceApertureMethod,
    smallCellStabilizationMode: input.smallCellStabilizationMode,
    simulationTime: finite(input.simulationTime),
    simulationDimensions: dimensions,
    collisionDimensions,
    domainWorldSize: [...input.domainWorldSize] as [number, number, number],
    cellWorldSize,
    parameters: {
      minimumFluidFraction,
      requestedIterationCounts: normalizePressureIterationCounts(input.requestedIterationCounts),
      effectiveIterationCounts: samples.map((sample) => sample.iterations),
      residualL2FloorTolerance: 0.15,
      residualLInfFloorTolerance: 0.25,
    },
    runtimeSampling: {
      method: 'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1',
      collisionFieldResampledToFluidGrid: true,
      outerDomainFacesAreOpen: true,
    },
    readback: {
      textureCount: 2 + input.pressureSamples.length,
      byteLength: readbackByteLength,
      format: 'rgba16float',
      explicitUserTriggeredReadback: true,
    },
    timings: {
      totalCpuMilliseconds: Math.max(0, finite(input.timings?.totalCpuMilliseconds)),
      setupCpuMilliseconds: Math.max(0, finite(input.timings?.setupCpuMilliseconds)),
      pressurePathCpuMilliseconds,
      seedCpuMilliseconds: Math.max(0, finite(input.timings?.seedCpuMilliseconds)),
      saveRestoreCpuMilliseconds: Math.max(0, finite(input.timings?.saveRestoreCpuMilliseconds)),
      readbackCpuMilliseconds: Math.max(0, finite(input.timings?.readbackCpuMilliseconds)),
      computeDispatchCount: Math.max(0, Math.round(finite(input.timings?.computeDispatchCount))),
      jacobiDispatchCount: Math.max(0, Math.round(finite(input.timings?.jacobiDispatchCount))),
      readbackCount: Math.max(0, Math.round(finite(input.timings?.readbackCount))),
      divergenceSplitDispatchCount: Math.max(
        0,
        Math.round(finite(input.timings?.divergenceSplitDispatchCount ?? 2)),
      ),
    },
    rawRhs: rawRhsSummary,
    divergence: divergenceSummary,
    smallCellCount,
    samples,
    residualFloor: {
      l2: recommended.floorL2,
      lInf: recommended.floorLInf,
      achievedAtIterations: recommended.floorIterations,
    },
    recommendedIterations: recommended.recommendedIterations,
    recommendationReason: recommended.reason,
    monotonicityViolationCount,
    diminishingReturnIteration,
    warnings,
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      sourceVelocityField: 'velocityB-preprojection-from-last-completed-substep',
      sameDivergenceForEveryIterationCount: true,
      samePressureWarmStartForEveryIterationCount: true,
      pressureStateRestoredAfterDiagnostic: true,
      rgba16floatReadbackQuantized: true,
      recommendationIsHeuristic: true,
      provesGeneratedTslConvergence: false,
      provesScientificAccuracy: false,
    },
  };
}
