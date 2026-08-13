import {
  computeAperturePressureResidual,
  createPressureField,
  manufactureDivergenceFromPressure,
  summarizePressureResidual,
  type AperturePressureGeometry,
  type PressureResidualNorms,
} from './aperturePressureOracle.ts';
import {
  buildSharedFaceFractionFieldFromPackedApertures,
} from './geometricFaceFractions.ts';
import {
  buildGeometricCutCellSharedFaceApertureField,
} from './sharedFaceApertures.ts';

export const CUT_CELL_PACKED_CONSISTENCY_METHOD =
  'rgba8-shared-face-cell-volume-operator-consistency-v1' as const;

export interface CutCellPackedConsistencyRequest {
  dimensions: readonly [number, number, number];
  cellSize: readonly [number, number, number];
  openX: Float32Array;
  openY: Float32Array;
  openZ: Float32Array;
  fluidFractions: Float32Array;
  minimumFluidFraction?: number;
  maximumPressureOracleCells?: number;
}

export interface CutCellQuantizationErrorMetrics {
  sampleCount: number;
  meanAbsoluteError: number;
  rootMeanSquareError: number;
  maximumAbsoluteError: number;
  meanSignedError: number;
  withinHalfStepBound: boolean;
}

export interface CutCellPackedConsistencyMetrics {
  method: typeof CUT_CELL_PACKED_CONSISTENCY_METHOD;
  dimensions: readonly [number, number, number];
  cellSize: readonly [number, number, number];
  rgba8QuantizationStep: number;
  halfStepErrorBound: number;
  faceQuantization: CutCellQuantizationErrorMetrics;
  fluidFractionQuantization: CutCellQuantizationErrorMetrics;
  negativeDomainBoundaryFaceMismatchCount: number;
  pressureOracleExecuted: boolean;
  pressureOracleCellCount: number;
  maximumPressureOracleCells: number;
  sourceManufacturedResidual: PressureResidualNorms;
  packedOperatorResidual: PressureResidualNorms;
  packedOperatorResidualAmplification: number;
  finite: boolean;
  reliable: boolean;
  warnings: string[];
}

export interface CutCellPackedConsistencyResult {
  packed: Uint8Array;
  metrics: CutCellPackedConsistencyMetrics;
}

const QUANTIZATION_STEP = 1 / 255;
const HALF_STEP_ERROR_BOUND = 0.5 / 255 + 2e-7;
const DEFAULT_MAXIMUM_PRESSURE_ORACLE_CELLS = 131_072;

function finite(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, finite(value)));
}

function sanitizeDimensions(
  dimensions: readonly [number, number, number],
): [number, number, number] {
  const result = dimensions.map((value) => Math.max(1, Math.round(finite(value, 1)))) as [
    number,
    number,
    number,
  ];
  const cellCount = result[0] * result[1] * result[2];
  if (!Number.isSafeInteger(cellCount) || cellCount <= 0 || cellCount > 6_000_000) {
    throw new Error('Dimensions invalides pour le contrôle de cohérence RGBA8 cut-cell.');
  }
  return result;
}

function sanitizeCellSize(
  cellSize: readonly [number, number, number],
): [number, number, number] {
  return cellSize.map((value) => Math.max(1e-9, Math.abs(finite(value, 1)))) as [
    number,
    number,
    number,
  ];
}

function compareFields(
  sourceFields: readonly Float32Array[],
  decodedFields: readonly Float32Array[],
): CutCellQuantizationErrorMetrics {
  if (sourceFields.length !== decodedFields.length) {
    throw new Error('Nombre de champs incohérent pour le contrôle de quantification.');
  }
  let sampleCount = 0;
  let absoluteErrorSum = 0;
  let squaredErrorSum = 0;
  let signedErrorSum = 0;
  let maximumAbsoluteError = 0;
  for (let fieldIndex = 0; fieldIndex < sourceFields.length; fieldIndex += 1) {
    const source = sourceFields[fieldIndex];
    const decoded = decodedFields[fieldIndex];
    if (source.length !== decoded.length) {
      throw new Error('Taille de champ incohérente pour le contrôle de quantification.');
    }
    for (let index = 0; index < source.length; index += 1) {
      const error = clampUnit(decoded[index]) - clampUnit(source[index]);
      const absolute = Math.abs(error);
      sampleCount += 1;
      absoluteErrorSum += absolute;
      squaredErrorSum += error * error;
      signedErrorSum += error;
      maximumAbsoluteError = Math.max(maximumAbsoluteError, absolute);
    }
  }
  const denominator = Math.max(1, sampleCount);
  return {
    sampleCount,
    meanAbsoluteError: absoluteErrorSum / denominator,
    rootMeanSquareError: Math.sqrt(squaredErrorSum / denominator),
    maximumAbsoluteError,
    meanSignedError: signedErrorSum / denominator,
    withinHalfStepBound: maximumAbsoluteError <= HALF_STEP_ERROR_BOUND,
  };
}

function toFloat64(field: Float32Array): Float64Array {
  return Float64Array.from(field, clampUnit);
}

function createGeometry(
  dimensions: readonly [number, number, number],
  cellSize: readonly [number, number, number],
  openX: Float32Array,
  openY: Float32Array,
  openZ: Float32Array,
  fluidFractions: Float32Array,
): AperturePressureGeometry {
  return {
    dimensions,
    cellSize,
    faceOpenX: toFloat64(openX),
    faceOpenY: toFloat64(openY),
    faceOpenZ: toFloat64(openZ),
    fluidFraction: toFloat64(fluidFractions),
  };
}

function decodeFluidFractions(
  packed: Uint8Array,
  dimensions: readonly [number, number, number],
): Float32Array {
  const cellCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (packed.length !== cellCount * 4) {
    throw new Error('Le champ RGBA8 cut-cell ne correspond pas à la grille.');
  }
  const result = new Float32Array(cellCount);
  for (let index = 0; index < cellCount; index += 1) {
    result[index] = packed[index * 4 + 3] / 255;
  }
  return result;
}

function countNegativeBoundaryMismatches(
  dimensions: readonly [number, number, number],
  openX: Float32Array,
  openY: Float32Array,
  openZ: Float32Array,
): number {
  const [nx, ny, nz] = dimensions;
  let mismatchCount = 0;
  const tolerance = HALF_STEP_ERROR_BOUND;
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      const index = 0 + y * (nx + 1) + z * (nx + 1) * ny;
      if (Math.abs(clampUnit(openX[index]) - 1) > tolerance) mismatchCount += 1;
    }
  }
  for (let z = 0; z < nz; z += 1) {
    for (let x = 0; x < nx; x += 1) {
      const index = x + 0 * nx + z * nx * (ny + 1);
      if (Math.abs(clampUnit(openY[index]) - 1) > tolerance) mismatchCount += 1;
    }
  }
  for (let y = 0; y < ny; y += 1) {
    for (let x = 0; x < nx; x += 1) {
      const index = x + y * nx;
      if (Math.abs(clampUnit(openZ[index]) - 1) > tolerance) mismatchCount += 1;
    }
  }
  return mismatchCount;
}

function allFinite(norms: PressureResidualNorms): boolean {
  return Object.values(norms).every((value) => Number.isFinite(value));
}

/**
 * Quantizes the coherent cut-cell geometry through the exact RGBA8 packer used
 * by the runtime, decodes it again, then evaluates both scalar error and the
 * perturbation introduced into the variable-aperture pressure operator.
 */
export function analyzeCutCellPackedConsistency(
  request: CutCellPackedConsistencyRequest,
): CutCellPackedConsistencyResult {
  const dimensions = sanitizeDimensions(request.dimensions);
  const cellSize = sanitizeCellSize(request.cellSize);
  const [nx, ny, nz] = dimensions;
  const cellCount = nx * ny * nz;
  const expectedX = (nx + 1) * ny * nz;
  const expectedY = nx * (ny + 1) * nz;
  const expectedZ = nx * ny * (nz + 1);
  if (
    request.openX.length !== expectedX
    || request.openY.length !== expectedY
    || request.openZ.length !== expectedZ
    || request.fluidFractions.length !== cellCount
  ) {
    throw new Error('Les champs cut-cell ne correspondent pas aux dimensions annoncées.');
  }
  const minimumFluidFraction = clampUnit(request.minimumFluidFraction ?? 0.1);
  const packedField = buildGeometricCutCellSharedFaceApertureField({
    openX: request.openX,
    openY: request.openY,
    openZ: request.openZ,
    fluidFractions: request.fluidFractions,
    dimensions,
    minimumFluidFraction,
  });
  const decodedFaces = buildSharedFaceFractionFieldFromPackedApertures(
    packedField.packed,
    dimensions,
  );
  const decodedFluidFractions = decodeFluidFractions(packedField.packed, dimensions);

  const faceQuantization = compareFields(
    [request.openX, request.openY, request.openZ],
    [decodedFaces.openX, decodedFaces.openY, decodedFaces.openZ],
  );
  const fluidFractionQuantization = compareFields(
    [request.fluidFractions],
    [decodedFluidFractions],
  );
  const negativeDomainBoundaryFaceMismatchCount = countNegativeBoundaryMismatches(
    dimensions,
    request.openX,
    request.openY,
    request.openZ,
  );

  const maximumPressureOracleCells = Math.max(
    0,
    Math.round(finite(
      request.maximumPressureOracleCells,
      DEFAULT_MAXIMUM_PRESSURE_ORACLE_CELLS,
    )),
  );
  const pressureOracleExecuted = cellCount <= maximumPressureOracleCells;
  const emptyResidual = (): PressureResidualNorms => ({
    sampleCount: 0,
    l1: 0,
    l2: 0,
    lInf: 0,
    mean: 0,
  });
  let sourceManufacturedResidual = emptyResidual();
  let packedOperatorResidual = emptyResidual();
  let packedOperatorResidualAmplification = 0;
  if (pressureOracleExecuted) {
    const sourceGeometry = createGeometry(
      dimensions,
      cellSize,
      request.openX,
      request.openY,
      request.openZ,
      request.fluidFractions,
    );
    const packedGeometry = createGeometry(
      dimensions,
      cellSize,
      decodedFaces.openX,
      decodedFaces.openY,
      decodedFaces.openZ,
      decodedFluidFractions,
    );
    const manufacturedPressure = createPressureField(dimensions, (x, y, z) => {
      const normalizedX = nx > 1 ? x / (nx - 1) : 0;
      const normalizedY = ny > 1 ? y / (ny - 1) : 0;
      const normalizedZ = nz > 1 ? z / (nz - 1) : 0;
      return 0.37 * normalizedX * normalizedX
        - 0.23 * normalizedY * normalizedY
        + 0.19 * normalizedZ * normalizedZ
        + 0.31 * normalizedX * normalizedY
        - 0.17 * normalizedY * normalizedZ
        + 0.11 * normalizedX;
    });
    const divergence = manufactureDivergenceFromPressure(
      sourceGeometry,
      manufacturedPressure,
      minimumFluidFraction,
    );
    sourceManufacturedResidual = summarizePressureResidual(
      computeAperturePressureResidual({
        ...sourceGeometry,
        divergence,
        minimumFluidFraction,
      }, manufacturedPressure),
    );
    packedOperatorResidual = summarizePressureResidual(
      computeAperturePressureResidual({
        ...packedGeometry,
        divergence,
        minimumFluidFraction,
      }, manufacturedPressure),
    );
    packedOperatorResidualAmplification = packedOperatorResidual.l2
      / Math.max(sourceManufacturedResidual.l2, 1e-15);
  }
  const finiteResult = faceQuantization.sampleCount > 0
    && fluidFractionQuantization.sampleCount > 0
    && allFinite(sourceManufacturedResidual)
    && allFinite(packedOperatorResidual)
    && Number.isFinite(packedOperatorResidualAmplification);
  const warnings: string[] = [];
  if (!faceQuantization.withinHalfStepBound) {
    warnings.push(
      `L’erreur maximale des faces (${faceQuantization.maximumAbsoluteError.toExponential(3)}) dépasse la demi-marche RGBA8.`,
    );
  }
  if (!fluidFractionQuantization.withinHalfStepBound) {
    warnings.push(
      `L’erreur maximale de fraction fluide (${fluidFractionQuantization.maximumAbsoluteError.toExponential(3)}) dépasse la demi-marche RGBA8.`,
    );
  }
  if (negativeDomainBoundaryFaceMismatchCount > 0) {
    warnings.push(
      `${negativeDomainBoundaryFaceMismatchCount.toLocaleString('fr-FR')} face(s) de frontière négative ne sont pas représentables dans le packing positif RGBA8.`,
    );
  }
  if (!pressureOracleExecuted) {
    warnings.push(
      `Oracle de pression non exécuté : ${cellCount.toLocaleString('fr-FR')} cellules dépassent le budget de ${maximumPressureOracleCells.toLocaleString('fr-FR')}.`,
    );
  }
  if (!finiteResult) warnings.push('Le diagnostic RGBA8 contient une valeur non finie.');

  return {
    packed: packedField.packed,
    metrics: {
      method: CUT_CELL_PACKED_CONSISTENCY_METHOD,
      dimensions,
      cellSize,
      rgba8QuantizationStep: QUANTIZATION_STEP,
      halfStepErrorBound: HALF_STEP_ERROR_BOUND,
      faceQuantization,
      fluidFractionQuantization,
      negativeDomainBoundaryFaceMismatchCount,
      pressureOracleExecuted,
      pressureOracleCellCount: pressureOracleExecuted ? cellCount : 0,
      maximumPressureOracleCells,
      sourceManufacturedResidual,
      packedOperatorResidual,
      packedOperatorResidualAmplification,
      finite: finiteResult,
      reliable: finiteResult
        && faceQuantization.withinHalfStepBound
        && fluidFractionQuantization.withinHalfStepBound
        && negativeDomainBoundaryFaceMismatchCount === 0,
      warnings,
    },
  };
}
