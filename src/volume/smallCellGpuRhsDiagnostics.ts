import type { VolumeFieldTextureSnapshot } from '../types';
import {
  computeAperturePressureResidual,
  summarizePressureResidual,
  type PressureResidualNorms,
} from './aperturePressureOracle.ts';
import { float16BitsToFloat32 } from './fieldMigration.ts';
import {
  redistributePressureRhsOneRingFromGeometry,
  SMALL_CELL_GPU_RHS_METHOD,
  type SmallCellGpuRhsGeometry,
  type SmallCellGpuRhsMetrics,
} from './smallCellGpuRhsRedistribution.ts';
import {
  buildRuntimeApertureGeometry,
  type RuntimeApertureGeometry,
} from './runtimeApertureSampling.ts';

export const SMALL_CELL_GPU_RHS_DIAGNOSTIC_METHOD =
  'dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1' as const;

export interface SmallCellGpuRhsDiagnosticInput {
  applicationVersion: string;
  quality: string;
  generatedAt?: string;
  collisionRevision: number;
  faceApertureRequestedMode: string;
  faceApertureActiveMode: string;
  faceApertureMethod: string;
  simulationTime: number;
  simulationDimensions: readonly [number, number, number];
  collisionDimensions: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  packedApertures: Uint8Array;
  minimumFluidFraction: number;
  minimumOpenFace: number;
  redistributionStrength: number;
  pressureIterations: number;
  rawRhs: VolumeFieldTextureSnapshot;
  clampDivergence: VolumeFieldTextureSnapshot;
  clampPressure: VolumeFieldTextureSnapshot;
  redistributedDivergence: VolumeFieldTextureSnapshot;
  redistributedPressure: VolumeFieldTextureSnapshot;
  timings?: {
    totalCpuMilliseconds: number;
    clampPathCpuMilliseconds: number;
    redistributedPathCpuMilliseconds: number;
    seedCpuMilliseconds?: number;
    saveRestoreCpuMilliseconds?: number;
    readbackCpuMilliseconds?: number;
    clampComputeDispatchCount?: number;
    redistributedComputeDispatchCount?: number;
    readbackCount?: number;
    /**
     * Extra wall-clock of the redistribute path vs clamp path (diagnostic dual-run).
     * Not the same as a production single-mode substep delta.
     */
    redistributeVsClampExtraPathCpuMilliseconds?: number;
    /**
     * Production substep always runs raw+finalize (2 dispatches). Redistribute
     * does not add a third dispatch — it changes finalize work.
     */
    productionDivergenceDispatchCount?: number;
  };
}

export interface ScalarFieldSummary {
  sampleCount: number;
  nonFiniteCount: number;
  sum: number;
  mean: number;
  l1: number;
  l2: number;
  lInf: number;
  minimum: number;
  maximum: number;
}

export interface ScalarFieldComparison {
  sampleCount: number;
  meanAbsoluteError: number;
  rootMeanSquareError: number;
  maximumAbsoluteError: number;
  meanSignedError: number;
  relativeL1Error: number;
  changedSampleCount: number;
}

export interface MaskedPressureResidualSummary extends PressureResidualNorms {
  mask: 'all-fluid-cells' | 'small-fluid-cells';
}

export interface SmallCellGpuRhsPathReport {
  mode: 'clamp' | 'redistribute-rhs';
  gpuExtensiveRhs: ScalarFieldSummary;
  gpuAbsoluteConservationError: number;
  gpuRelativeConservationError: number;
  cpuMirror: SmallCellGpuRhsMetrics;
  gpuVsCpuMirror: ScalarFieldComparison;
  pressureResidual: {
    allFluidCells: MaskedPressureResidualSummary;
    smallFluidCells: MaskedPressureResidualSummary;
  };
}

export interface VolumeSmallCellGpuRhsDiagnosticReport {
  schemaVersion: 1;
  generatedAt: string;
  applicationVersion: string;
  method: typeof SMALL_CELL_GPU_RHS_DIAGNOSTIC_METHOD;
  redistributionMethod: typeof SMALL_CELL_GPU_RHS_METHOD;
  quality: string;
  collisionRevision: number;
  faceApertureRequestedMode: string;
  faceApertureActiveMode: string;
  faceApertureMethod: string;
  simulationTime: number;
  simulationDimensions: readonly [number, number, number];
  collisionDimensions: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  cellWorldSize: readonly [number, number, number];
  parameters: {
    minimumFluidFraction: number;
    minimumOpenFace: number;
    redistributionStrength: number;
    pressureIterations: number;
  };
  runtimeSampling: {
    method: 'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1';
    collisionFieldResampledToFluidGrid: true;
    outerDomainFacesAreOpen: true;
  };
  readback: {
    textureCount: 5;
    byteLength: number;
    format: 'rgba16float';
    explicitUserTriggeredReadback: true;
  };
  timings: {
    totalCpuMilliseconds: number;
    clampPathCpuMilliseconds: number;
    redistributedPathCpuMilliseconds: number;
    seedCpuMilliseconds: number;
    saveRestoreCpuMilliseconds: number;
    readbackCpuMilliseconds: number;
    clampComputeDispatchCount: number;
    redistributedComputeDispatchCount: number;
    readbackCount: number;
    redistributeVsClampExtraPathCpuMilliseconds: number;
    productionDivergenceDispatchCount: number;
  };
  rawRhs: ScalarFieldSummary;
  smallCellCount: number;
  clamp: SmallCellGpuRhsPathReport;
  redistributed: SmallCellGpuRhsPathReport;
  redistributedVsClamp: {
    extensiveRhsDifference: ScalarFieldComparison;
    pressureResidualL2Ratio: number | null;
    pressureResidualLInfRatio: number | null;
  };
  warnings: string[];
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    sourceVelocityField: 'velocityB-preprojection-from-last-completed-substep';
    pressureStateRestoredAfterDiagnostic: true;
    rgba16floatReadbackQuantized: true;
    cpuMirrorUsesQuantizedRawRhsReadback: true;
    provesGeneratedTslMatchesCpuMirror: false;
    provesLocalCutCellConservation: false;
    fullWeightedStateRedistribution: false;
  };
}

const FLUID_EPSILON = 1 / 255;
const EPSILON = 1e-12;

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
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
  const expectedMinimum = snapshot.bytesPerRow * dimensions[1] * dimensions[2];
  if (!(snapshot.data instanceof ArrayBuffer) || snapshot.data.byteLength < expectedMinimum) {
    throw new Error(`${label} est tronqué.`);
  }
}

/** Decodes the R component of a padded RGBA16F 3D texture snapshot. */
export function decodeRgba16fRedChannel(
  snapshot: VolumeFieldTextureSnapshot,
): Float64Array {
  const [width, height, depth] = snapshot.grid;
  assertSnapshot(snapshot, snapshot.grid, 'Snapshot RGBA16F');
  const result = new Float64Array(width * height * depth);
  const view = new DataView(snapshot.data);
  let outputIndex = 0;
  for (let z = 0; z < depth; z += 1) {
    const layerOffset = z * snapshot.bytesPerRow * height;
    for (let y = 0; y < height; y += 1) {
      const rowOffset = layerOffset + y * snapshot.bytesPerRow;
      for (let x = 0; x < width; x += 1) {
        result[outputIndex] = float16BitsToFloat32(
          view.getUint16(rowOffset + x * 8, true),
        );
        outputIndex += 1;
      }
    }
  }
  return result;
}

export function summarizeScalarField(values: ArrayLike<number>): ScalarFieldSummary {
  let nonFiniteCount = 0;
  let sum = 0;
  let l1Sum = 0;
  let squaredSum = 0;
  let lInf = 0;
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < values.length; index += 1) {
    const raw = Number(values[index]);
    const value = Number.isFinite(raw) ? raw : 0;
    if (!Number.isFinite(raw)) nonFiniteCount += 1;
    sum += value;
    l1Sum += Math.abs(value);
    squaredSum += value * value;
    lInf = Math.max(lInf, Math.abs(value));
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  const count = values.length;
  return {
    sampleCount: count,
    nonFiniteCount,
    sum,
    mean: count > 0 ? sum / count : 0,
    l1: l1Sum,
    l2: count > 0 ? Math.sqrt(squaredSum / count) : 0,
    lInf,
    minimum: count > 0 ? minimum : 0,
    maximum: count > 0 ? maximum : 0,
  };
}

export function compareScalarFields(
  candidate: ArrayLike<number>,
  reference: ArrayLike<number>,
): ScalarFieldComparison {
  if (candidate.length !== reference.length) {
    throw new Error('Les champs comparés n’ont pas la même taille.');
  }
  let absoluteSum = 0;
  let squaredSum = 0;
  let maximum = 0;
  let signedSum = 0;
  let referenceL1 = 0;
  let changed = 0;
  for (let index = 0; index < candidate.length; index += 1) {
    const a = finite(Number(candidate[index]));
    const b = finite(Number(reference[index]));
    const delta = a - b;
    const absolute = Math.abs(delta);
    absoluteSum += absolute;
    squaredSum += delta * delta;
    maximum = Math.max(maximum, absolute);
    signedSum += delta;
    referenceL1 += Math.abs(b);
    if (absolute > 1e-9) changed += 1;
  }
  const count = candidate.length;
  return {
    sampleCount: count,
    meanAbsoluteError: count > 0 ? absoluteSum / count : 0,
    rootMeanSquareError: count > 0 ? Math.sqrt(squaredSum / count) : 0,
    maximumAbsoluteError: maximum,
    meanSignedError: count > 0 ? signedSum / count : 0,
    relativeL1Error: absoluteSum / Math.max(EPSILON, referenceL1),
    changedSampleCount: changed,
  };
}

function reconstructExtensiveRhs(
  divergence: Float64Array,
  geometry: RuntimeApertureGeometry,
  minimumFluidFraction: number,
): Float64Array {
  const result = new Float64Array(divergence.length);
  for (let index = 0; index < divergence.length; index += 1) {
    const fluid = clamp(finite(geometry.fluidFraction[index]), 0, 1);
    result[index] = fluid > 0.001
      ? finite(divergence[index]) * Math.max(fluid, minimumFluidFraction)
      : 0;
  }
  return result;
}

function summarizeMaskedResidual(
  residual: Float64Array,
  geometry: RuntimeApertureGeometry,
  minimumFluidFraction: number,
  mask: 'all-fluid-cells' | 'small-fluid-cells',
): MaskedPressureResidualSummary {
  const selected: number[] = [];
  for (let index = 0; index < residual.length; index += 1) {
    const fluid = clamp(finite(geometry.fluidFraction[index]), 0, 1);
    const include = mask === 'all-fluid-cells'
      ? fluid > 0.001
      : fluid > FLUID_EPSILON && fluid < minimumFluidFraction;
    if (include) selected.push(finite(residual[index]));
  }
  const summary = summarizePressureResidual(Float64Array.from(selected));
  return { ...summary, mask };
}

function createPressureResidualReport(
  pressure: Float64Array,
  divergence: Float64Array,
  geometry: RuntimeApertureGeometry,
  cellWorldSize: readonly [number, number, number],
  minimumFluidFraction: number,
): SmallCellGpuRhsPathReport['pressureResidual'] {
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

function createPathReport(
  mode: 'clamp' | 'redistribute-rhs',
  rawRhs: Float64Array,
  divergence: Float64Array,
  pressure: Float64Array,
  geometry: RuntimeApertureGeometry,
  cellWorldSize: readonly [number, number, number],
  options: {
    minimumFluidFraction: number;
    minimumOpenFace: number;
    redistributionStrength: number;
  },
): SmallCellGpuRhsPathReport {
  const enabled = mode === 'redistribute-rhs';
  const cpu = redistributePressureRhsOneRingFromGeometry(
    geometry as SmallCellGpuRhsGeometry,
    rawRhs,
    {
      enabled,
      minimumFluidFraction: options.minimumFluidFraction,
      minimumOpenFace: options.minimumOpenFace,
      strength: enabled ? options.redistributionStrength : 0,
    },
  );
  const gpuExtensive = reconstructExtensiveRhs(
    divergence,
    geometry,
    options.minimumFluidFraction,
  );
  const rawSummary = summarizeScalarField(rawRhs);
  const gpuSummary = summarizeScalarField(gpuExtensive);
  return {
    mode,
    gpuExtensiveRhs: gpuSummary,
    gpuAbsoluteConservationError: Math.abs(gpuSummary.sum - rawSummary.sum),
    gpuRelativeConservationError: Math.abs(gpuSummary.sum - rawSummary.sum)
      / Math.max(EPSILON, rawSummary.l1),
    cpuMirror: cpu.metrics,
    gpuVsCpuMirror: compareScalarFields(gpuExtensive, cpu.extensiveRhs),
    pressureResidual: createPressureResidualReport(
      pressure,
      divergence,
      geometry,
      cellWorldSize,
      options.minimumFluidFraction,
    ),
  };
}

export function createSmallCellGpuRhsDiagnosticReport(
  input: SmallCellGpuRhsDiagnosticInput,
): VolumeSmallCellGpuRhsDiagnosticReport {
  const simulationDimensions = [...input.simulationDimensions] as [number, number, number];
  const expectedCellCount = simulationDimensions[0]
    * simulationDimensions[1]
    * simulationDimensions[2];
  for (const [snapshot, label] of [
    [input.rawRhs, 'RHS brut'],
    [input.clampDivergence, 'divergence clamp'],
    [input.clampPressure, 'pression clamp'],
    [input.redistributedDivergence, 'divergence redistribuée'],
    [input.redistributedPressure, 'pression redistribuée'],
  ] as const) {
    assertSnapshot(snapshot, simulationDimensions, label);
  }

  const minimumFluidFraction = clamp(finite(input.minimumFluidFraction, 0.1), 0.02, 0.5);
  const minimumOpenFace = clamp(finite(input.minimumOpenFace, 0.01), 0, 1);
  const redistributionStrength = clamp(finite(input.redistributionStrength, 1), 0, 1);
  const pressureIterations = Math.max(0, Math.round(finite(input.pressureIterations)));
  const geometry = buildRuntimeApertureGeometry(
    input.packedApertures,
    input.collisionDimensions,
    simulationDimensions,
  );
  if (geometry.fluidFraction.length !== expectedCellCount) {
    throw new Error('La géométrie runtime ne correspond pas au nombre de cellules fluides.');
  }

  const rawRhs = decodeRgba16fRedChannel(input.rawRhs);
  const clampDivergence = decodeRgba16fRedChannel(input.clampDivergence);
  const clampPressure = decodeRgba16fRedChannel(input.clampPressure);
  const redistributedDivergence = decodeRgba16fRedChannel(input.redistributedDivergence);
  const redistributedPressure = decodeRgba16fRedChannel(input.redistributedPressure);
  const cellWorldSize = [
    input.domainWorldSize[0] / simulationDimensions[0],
    input.domainWorldSize[1] / simulationDimensions[1],
    input.domainWorldSize[2] / simulationDimensions[2],
  ] as const;
  const options = {
    minimumFluidFraction,
    minimumOpenFace,
    redistributionStrength,
  };
  const clampReport = createPathReport(
    'clamp',
    rawRhs,
    clampDivergence,
    clampPressure,
    geometry,
    cellWorldSize,
    options,
  );
  const redistributedReport = createPathReport(
    'redistribute-rhs',
    rawRhs,
    redistributedDivergence,
    redistributedPressure,
    geometry,
    cellWorldSize,
    options,
  );
  const clampExtensive = reconstructExtensiveRhs(
    clampDivergence,
    geometry,
    minimumFluidFraction,
  );
  const redistributedExtensive = reconstructExtensiveRhs(
    redistributedDivergence,
    geometry,
    minimumFluidFraction,
  );
  let smallCellCount = 0;
  for (const fluid of geometry.fluidFraction) {
    if (fluid > FLUID_EPSILON && fluid < minimumFluidFraction) smallCellCount += 1;
  }

  const warnings: string[] = [];
  const rawSummary = summarizeScalarField(rawRhs);
  if (rawSummary.l1 <= 1e-9) {
    warnings.push('Le RHS brut est presque nul : la comparaison ne sollicite pas réellement la redistribution.');
  }
  if (smallCellCount === 0) {
    warnings.push('Aucune petite cellule n’est présente au seuil courant sur la grille fluide échantillonnée.');
  }
  if (
    rawSummary.nonFiniteCount > 0
    || clampReport.gpuExtensiveRhs.nonFiniteCount > 0
    || redistributedReport.gpuExtensiveRhs.nonFiniteCount > 0
  ) {
    warnings.push('Des valeurs non finies ont été observées dans les readbacks GPU.');
  }
  if (redistributedReport.gpuRelativeConservationError > 5e-3) {
    warnings.push(
      `L’erreur de conservation GPU normalisée atteint ${redistributedReport.gpuRelativeConservationError.toExponential(3)}.`,
    );
  }
  if (redistributedReport.gpuVsCpuMirror.relativeL1Error > 1e-2) {
    warnings.push(
      `L’écart GPU / miroir CPU atteint ${redistributedReport.gpuVsCpuMirror.relativeL1Error.toExponential(3)} en L1 relative.`,
    );
  }

  const clampPathMs = Math.max(0, finite(input.timings?.clampPathCpuMilliseconds));
  const redisPathMs = Math.max(0, finite(input.timings?.redistributedPathCpuMilliseconds));
  const timings = {
    totalCpuMilliseconds: Math.max(0, finite(input.timings?.totalCpuMilliseconds)),
    clampPathCpuMilliseconds: clampPathMs,
    redistributedPathCpuMilliseconds: redisPathMs,
    seedCpuMilliseconds: Math.max(0, finite(input.timings?.seedCpuMilliseconds)),
    saveRestoreCpuMilliseconds: Math.max(0, finite(input.timings?.saveRestoreCpuMilliseconds)),
    readbackCpuMilliseconds: Math.max(0, finite(input.timings?.readbackCpuMilliseconds)),
    clampComputeDispatchCount: Math.max(
      0,
      Math.round(finite(input.timings?.clampComputeDispatchCount)),
    ),
    redistributedComputeDispatchCount: Math.max(
      0,
      Math.round(finite(input.timings?.redistributedComputeDispatchCount)),
    ),
    readbackCount: Math.max(0, Math.round(finite(input.timings?.readbackCount))),
    redistributeVsClampExtraPathCpuMilliseconds: Math.max(
      0,
      finite(
        input.timings?.redistributeVsClampExtraPathCpuMilliseconds
          ?? (redisPathMs - clampPathMs),
      ),
    ),
    productionDivergenceDispatchCount: Math.max(
      0,
      Math.round(finite(input.timings?.productionDivergenceDispatchCount ?? 2)),
    ),
  };
  const readbackByteLength = input.rawRhs.data.byteLength
    + input.clampDivergence.data.byteLength
    + input.clampPressure.data.byteLength
    + input.redistributedDivergence.data.byteLength
    + input.redistributedPressure.data.byteLength;

  const clampResidualL2 = clampReport.pressureResidual.allFluidCells.l2;
  const redistributedResidualL2 = redistributedReport.pressureResidual.allFluidCells.l2;
  const clampResidualLInf = clampReport.pressureResidual.allFluidCells.lInf;
  const redistributedResidualLInf = redistributedReport.pressureResidual.allFluidCells.lInf;

  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    applicationVersion: input.applicationVersion,
    method: SMALL_CELL_GPU_RHS_DIAGNOSTIC_METHOD,
    redistributionMethod: SMALL_CELL_GPU_RHS_METHOD,
    quality: input.quality,
    collisionRevision: input.collisionRevision,
    faceApertureRequestedMode: input.faceApertureRequestedMode,
    faceApertureActiveMode: input.faceApertureActiveMode,
    faceApertureMethod: input.faceApertureMethod,
    simulationTime: finite(input.simulationTime),
    simulationDimensions,
    collisionDimensions: [...input.collisionDimensions] as [number, number, number],
    domainWorldSize: [...input.domainWorldSize] as [number, number, number],
    cellWorldSize,
    parameters: {
      minimumFluidFraction,
      minimumOpenFace,
      redistributionStrength,
      pressureIterations,
    },
    runtimeSampling: {
      method: 'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1',
      collisionFieldResampledToFluidGrid: true,
      outerDomainFacesAreOpen: true,
    },
    readback: {
      textureCount: 5,
      byteLength: readbackByteLength,
      format: 'rgba16float',
      explicitUserTriggeredReadback: true,
    },
    timings,
    rawRhs: rawSummary,
    smallCellCount,
    clamp: clampReport,
    redistributed: redistributedReport,
    redistributedVsClamp: {
      extensiveRhsDifference: compareScalarFields(
        redistributedExtensive,
        clampExtensive,
      ),
      pressureResidualL2Ratio: clampResidualL2 > EPSILON
        ? redistributedResidualL2 / clampResidualL2
        : null,
      pressureResidualLInfRatio: clampResidualLInf > EPSILON
        ? redistributedResidualLInf / clampResidualLInf
        : null,
    },
    warnings,
    interpretation: {
      userTriggered: true,
      perFrameReadback: false,
      sourceVelocityField: 'velocityB-preprojection-from-last-completed-substep',
      pressureStateRestoredAfterDiagnostic: true,
      rgba16floatReadbackQuantized: true,
      cpuMirrorUsesQuantizedRawRhsReadback: true,
      provesGeneratedTslMatchesCpuMirror: false,
      provesLocalCutCellConservation: false,
      fullWeightedStateRedistribution: false,
    },
  };
}
