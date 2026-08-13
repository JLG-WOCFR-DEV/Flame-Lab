/**
 * CPU mirror for the experimental Volume3D pressure-RHS redistribution pass.
 *
 * The active TSL implementation is intentionally limited to a one-ring gather:
 * each small-cell extensive pressure RHS is distributed between the source cell
 * and its six face-neighbours, with weights derived from shared face apertures
 * and recipient fluid fractions. The source weights are normalized, so the
 * extensive global sum is conserved up to floating-point rounding.
 *
 * This is not full State Redistribution (SRD): it has no overlapping multi-cell
 * neighbourhood plan, no ownership pass and no conservative scalar advection.
 */

export const SMALL_CELL_GPU_RHS_METHOD = 'open-face-weighted-pressure-rhs-gather-v1' as const;

export interface SmallCellGpuRhsOptions {
  enabled?: boolean;
  minimumFluidFraction?: number;
  minimumOpenFace?: number;
  strength?: number;
}

export interface SmallCellGpuRhsGeometry {
  dimensions: readonly [number, number, number];
  fluidFraction: ArrayLike<number>;
  faceOpenX: ArrayLike<number>;
  faceOpenY: ArrayLike<number>;
  faceOpenZ: ArrayLike<number>;
}

export interface SmallCellGpuRhsMetrics {
  method: typeof SMALL_CELL_GPU_RHS_METHOD;
  enabled: boolean;
  cellCount: number;
  smallCellCount: number;
  resolvedSmallCellCount: number;
  unresolvedSmallCellCount: number;
  transferredSourceCount: number;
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
  minimumFluidFraction: number;
  minimumOpenFace: number;
  strength: number;
}

export interface SmallCellGpuRhsResult {
  extensiveRhs: Float64Array;
  metrics: SmallCellGpuRhsMetrics;
}

const EPSILON = 1e-12;
const FLUID_EPSILON = 1 / 255;

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

export function sanitizeSmallCellGpuRhsOptions(
  input: SmallCellGpuRhsOptions = {},
): Required<SmallCellGpuRhsOptions> {
  return {
    enabled: input.enabled !== false,
    minimumFluidFraction: clamp(finite(input.minimumFluidFraction, 0.1), 0.02, 0.5),
    minimumOpenFace: clamp(finite(input.minimumOpenFace, 0.01), 0, 1),
    strength: clamp(finite(input.strength, 1), 0, 1),
  };
}

function assertDimensions(
  dimensions: readonly [number, number, number],
): readonly [number, number, number] {
  if (
    dimensions.length !== 3
    || dimensions.some((value) => !Number.isInteger(value) || value <= 0 || value > 4096)
  ) {
    throw new Error('Grille de redistribution invalide.');
  }
  const cellCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (!Number.isSafeInteger(cellCount) || cellCount <= 0) {
    throw new Error('La grille de redistribution produit un nombre de cellules invalide.');
  }
  return dimensions;
}

function cellIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + dimensions[0] * (y + dimensions[1] * z);
}

function faceXIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + (dimensions[0] + 1) * (y + dimensions[1] * z);
}

function faceYIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + dimensions[0] * (y + (dimensions[1] + 1) * z);
}

function faceZIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + dimensions[0] * (y + dimensions[1] * z);
}

function decodeCoordinate(
  index: number,
  dimensions: readonly [number, number, number],
): readonly [number, number, number] {
  const [width, height] = dimensions;
  const layer = width * height;
  const z = Math.floor(index / layer);
  const local = index - z * layer;
  const y = Math.floor(local / width);
  return [local - y * width, y, z];
}

function assertGeometry(
  geometry: SmallCellGpuRhsGeometry,
): readonly [number, number, number] {
  const dimensions = assertDimensions(geometry.dimensions);
  const [width, height, depth] = dimensions;
  const cellCount = width * height * depth;
  if (geometry.fluidFraction.length !== cellCount) {
    throw new Error('La fraction fluide ne correspond pas aux dimensions de redistribution.');
  }
  if (geometry.faceOpenX.length !== (width + 1) * height * depth) {
    throw new Error('Le champ de faces X ne correspond pas aux dimensions de redistribution.');
  }
  if (geometry.faceOpenY.length !== width * (height + 1) * depth) {
    throw new Error('Le champ de faces Y ne correspond pas aux dimensions de redistribution.');
  }
  if (geometry.faceOpenZ.length !== width * height * (depth + 1)) {
    throw new Error('Le champ de faces Z ne correspond pas aux dimensions de redistribution.');
  }
  return dimensions;
}

function fluidFraction(geometry: SmallCellGpuRhsGeometry, index: number): number {
  return clamp(finite(geometry.fluidFraction[index]), 0, 1);
}

interface Neighbour {
  index: number;
  aperture: number;
}

function neighbours(
  geometry: SmallCellGpuRhsGeometry,
  source: number,
  dimensions: readonly [number, number, number],
): Neighbour[] {
  const [width, height, depth] = dimensions;
  const [x, y, z] = decodeCoordinate(source, dimensions);
  const result: Neighbour[] = [];
  if (x + 1 < width) {
    result.push({
      index: cellIndex(x + 1, y, z, dimensions),
      aperture: clamp(finite(geometry.faceOpenX[faceXIndex(x + 1, y, z, dimensions)]), 0, 1),
    });
  }
  if (x > 0) {
    result.push({
      index: cellIndex(x - 1, y, z, dimensions),
      aperture: clamp(finite(geometry.faceOpenX[faceXIndex(x, y, z, dimensions)]), 0, 1),
    });
  }
  if (y + 1 < height) {
    result.push({
      index: cellIndex(x, y + 1, z, dimensions),
      aperture: clamp(finite(geometry.faceOpenY[faceYIndex(x, y + 1, z, dimensions)]), 0, 1),
    });
  }
  if (y > 0) {
    result.push({
      index: cellIndex(x, y - 1, z, dimensions),
      aperture: clamp(finite(geometry.faceOpenY[faceYIndex(x, y, z, dimensions)]), 0, 1),
    });
  }
  if (z + 1 < depth) {
    result.push({
      index: cellIndex(x, y, z + 1, dimensions),
      aperture: clamp(finite(geometry.faceOpenZ[faceZIndex(x, y, z + 1, dimensions)]), 0, 1),
    });
  }
  if (z > 0) {
    result.push({
      index: cellIndex(x, y, z - 1, dimensions),
      aperture: clamp(finite(geometry.faceOpenZ[faceZIndex(x, y, z, dimensions)]), 0, 1),
    });
  }
  return result;
}

function normalizedConservationError(
  reference: number,
  value: number,
  sourceL1Norm: number,
): number {
  return Math.abs(value - reference) / Math.max(EPSILON, sourceL1Norm);
}

export function decodePackedSmallCellGpuRhsGeometry(
  packedApertures: Uint8Array,
  dimensionsInput: readonly [number, number, number],
): SmallCellGpuRhsGeometry {
  const dimensions = assertDimensions(dimensionsInput);
  const [width, height, depth] = dimensions;
  const cellCount = width * height * depth;
  if (packedApertures.length !== cellCount * 4) {
    throw new Error(`Champ d’apertures incohérent : ${packedApertures.length} octets, ${cellCount * 4} attendus.`);
  }
  const fluid = new Float64Array(cellCount);
  const faceOpenX = new Float64Array((width + 1) * height * depth);
  const faceOpenY = new Float64Array(width * (height + 1) * depth);
  const faceOpenZ = new Float64Array(width * height * (depth + 1));

  for (let z = 0; z < depth; z += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = cellIndex(x, y, z, dimensions);
        const offset = index * 4;
        fluid[index] = packedApertures[offset + 3] / 255;
        faceOpenX[faceXIndex(x + 1, y, z, dimensions)] = packedApertures[offset] / 255;
        faceOpenY[faceYIndex(x, y + 1, z, dimensions)] = packedApertures[offset + 1] / 255;
        faceOpenZ[faceZIndex(x, y, z + 1, dimensions)] = packedApertures[offset + 2] / 255;
      }
    }
  }
  // Outer faces are open in the Volume3D solver.
  for (let z = 0; z < depth; z += 1) {
    for (let y = 0; y < height; y += 1) {
      faceOpenX[faceXIndex(0, y, z, dimensions)] = 1;
    }
  }
  for (let z = 0; z < depth; z += 1) {
    for (let x = 0; x < width; x += 1) {
      faceOpenY[faceYIndex(x, 0, z, dimensions)] = 1;
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      faceOpenZ[faceZIndex(x, y, 0, dimensions)] = 1;
    }
  }

  return {
    dimensions,
    fluidFraction: fluid,
    faceOpenX,
    faceOpenY,
    faceOpenZ,
  };
}

/**
 * Redistributes an extensive pressure RHS using already sampled fluid and face
 * fields. This is the exact CPU entry point used by runtime readback diagnostics
 * where the collision grid and fluid grid have different resolutions.
 */
export function redistributePressureRhsOneRingFromGeometry(
  geometry: SmallCellGpuRhsGeometry,
  extensiveRhsInput: ArrayLike<number>,
  requestedOptions: SmallCellGpuRhsOptions = {},
): SmallCellGpuRhsResult {
  const dimensions = assertGeometry(geometry);
  const options = sanitizeSmallCellGpuRhsOptions(requestedOptions);
  const cellCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (extensiveRhsInput.length !== cellCount) {
    throw new Error(`RHS incohérent : ${extensiveRhsInput.length} valeurs, ${cellCount} attendues.`);
  }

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
  let smallCellCount = 0;
  let resolvedSmallCellCount = 0;
  let unresolvedSmallCellCount = 0;
  let transferredSourceCount = 0;

  for (let sourceIndex = 0; sourceIndex < cellCount; sourceIndex += 1) {
    const alpha = fluidFraction(geometry, sourceIndex);
    const isSmall = options.enabled
      && alpha > FLUID_EPSILON
      && alpha < options.minimumFluidFraction;
    if (!isSmall) {
      redistributed[sourceIndex] += source[sourceIndex];
      continue;
    }

    smallCellCount += 1;
    const candidates = neighbours(geometry, sourceIndex, dimensions)
      .filter((candidate) => (
        candidate.aperture >= options.minimumOpenFace
        && fluidFraction(geometry, candidate.index) > FLUID_EPSILON
      ));
    let denominator = Math.max(alpha, FLUID_EPSILON);
    for (const candidate of candidates) {
      denominator += candidate.aperture * fluidFraction(geometry, candidate.index);
    }
    if (candidates.length === 0 || denominator <= EPSILON) {
      redistributed[sourceIndex] += source[sourceIndex];
      unresolvedSmallCellCount += 1;
      continue;
    }

    resolvedSmallCellCount += 1;
    transferredSourceCount += Math.abs(source[sourceIndex]) > EPSILON ? 1 : 0;
    redistributed[sourceIndex] += source[sourceIndex] * Math.max(alpha, FLUID_EPSILON) / denominator;
    for (const candidate of candidates) {
      const weight = candidate.aperture * fluidFraction(geometry, candidate.index);
      redistributed[candidate.index] += source[sourceIndex] * weight / denominator;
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
    const value = source[index] + options.strength * (redistributed[index] - source[index]);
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
      method: SMALL_CELL_GPU_RHS_METHOD,
      enabled: options.enabled,
      cellCount,
      smallCellCount,
      resolvedSmallCellCount,
      unresolvedSmallCellCount,
      transferredSourceCount,
      sourceSum,
      sourceL1Norm,
      redistributedSum,
      blendedSum,
      absoluteConservationError: Math.abs(blendedSum - sourceSum),
      relativeConservationError: normalizedConservationError(
        sourceSum,
        blendedSum,
        sourceL1Norm,
      ),
      l1Change: l1,
      l2Change: Math.sqrt(l2Squared),
      lInfChange: lInf,
      nonFiniteInputCount,
      nonFiniteOutputCount,
      minimumFluidFraction: options.minimumFluidFraction,
      minimumOpenFace: options.minimumOpenFace,
      strength: options.strength,
    },
  };
}

/**
 * Backward-compatible wrapper for same-resolution packed RGBA8 fields.
 */
export function redistributePressureRhsOneRing(
  packedApertures: Uint8Array,
  dimensionsInput: readonly [number, number, number],
  extensiveRhsInput: ArrayLike<number>,
  requestedOptions: SmallCellGpuRhsOptions = {},
): SmallCellGpuRhsResult {
  return redistributePressureRhsOneRingFromGeometry(
    decodePackedSmallCellGpuRhsGeometry(packedApertures, dimensionsInput),
    extensiveRhsInput,
    requestedOptions,
  );
}
