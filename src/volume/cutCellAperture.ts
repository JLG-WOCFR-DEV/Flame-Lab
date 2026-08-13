export const SDF_FACE_APERTURE_METHOD = 'sdf-face-center-linear-clamped' as const;

export type SdfFaceApertureMethod = typeof SDF_FACE_APERTURE_METHOD;

export interface SdfFaceApertureSummary {
  method: SdfFaceApertureMethod;
  faceSampleCount: number;
  fullyOpenFaceCount: number;
  partiallyOpenFaceCount: number;
  fullyClosedFaceCount: number;
  meanOpenFraction: number;
  minimumNonZeroOpenFraction: number;
  maximumPartialOpenFraction: number;
  smallFluidCellCount: number;
  minimumFluidFraction: number;
}

export interface ApertureWeightedJacobiInput {
  neighborPressure: readonly [number, number, number, number, number, number];
  faceOpenFraction: readonly [number, number, number, number, number, number];
  inverseCellSizeSquared: readonly [number, number, number];
  divergence: number;
  fluidFraction: number;
  minimumFluidFraction: number;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, finite(value)));
}

export function fluidFractionFromSignedDistance(
  signedDistance: number,
  interfaceHalfDiagonal: number,
): number {
  const halfDiagonal = Math.max(1e-9, Math.abs(finite(interfaceHalfDiagonal, 1)));
  return clampUnit(0.5 + finite(signedDistance) / (2 * halfDiagonal));
}

export function faceHalfDiagonal(
  axis: 0 | 1 | 2,
  cellSize: readonly [number, number, number],
): number {
  const dx = Math.max(1e-9, Math.abs(finite(cellSize[0], 1)));
  const dy = Math.max(1e-9, Math.abs(finite(cellSize[1], 1)));
  const dz = Math.max(1e-9, Math.abs(finite(cellSize[2], 1)));
  if (axis === 0) return 0.5 * Math.hypot(dy, dz);
  if (axis === 1) return 0.5 * Math.hypot(dx, dz);
  return 0.5 * Math.hypot(dx, dy);
}

/**
 * Reconstructs an open-face fraction from the signed distances sampled at the
 * two adjacent cell centres. The face-centre distance is linearly interpolated
 * and mapped over the physical half-diagonal of the face. This is a bounded SDF
 * aperture heuristic, not exact triangle/face clipping.
 */
export function faceOpenFractionFromSignedDistance(
  signedDistanceA: number,
  signedDistanceB: number,
  physicalFaceHalfDiagonal: number,
): number {
  const halfDiagonal = Math.max(1e-9, Math.abs(finite(physicalFaceHalfDiagonal, 1)));
  const faceDistance = 0.5 * (finite(signedDistanceA) + finite(signedDistanceB));
  return clampUnit(0.5 + faceDistance / (2 * halfDiagonal));
}

function index3D(x: number, y: number, z: number, nx: number, ny: number): number {
  return x + y * nx + z * nx * ny;
}

/**
 * Legacy CPU summary kept for oracle tests and regression comparisons. The
 * active runtime now consumes an explicit shared RGBA8 face-aperture field
 * built by sharedFaceApertures.ts instead of reconstructing each face in TSL.
 */
export function summarizeSdfFaceApertures(
  signedDistance: Float32Array,
  dimensions: readonly [number, number, number],
  cellSize: readonly [number, number, number],
  interfaceHalfDiagonal: number,
  minimumFluidFraction = 0.1,
): SdfFaceApertureSummary {
  const [nx, ny, nz] = dimensions.map((value) => Math.max(1, Math.round(value))) as [
    number,
    number,
    number,
  ];
  if (signedDistance.length !== nx * ny * nz) {
    throw new Error('Le champ de distance ne correspond pas aux dimensions annoncées.');
  }
  const threshold = Math.max(0, Math.min(1, finite(minimumFluidFraction, 0.1)));
  const faceDiagonals = [
    faceHalfDiagonal(0, cellSize),
    faceHalfDiagonal(1, cellSize),
    faceHalfDiagonal(2, cellSize),
  ] as const;
  const quantizationEpsilon = 1 / 255;
  let faceSampleCount = 0;
  let fullyOpenFaceCount = 0;
  let partiallyOpenFaceCount = 0;
  let fullyClosedFaceCount = 0;
  let openSum = 0;
  let minimumNonZeroOpenFraction = 1;
  let maximumPartialOpenFraction = 0;
  let smallFluidCellCount = 0;

  for (let index = 0; index < signedDistance.length; index += 1) {
    const fluid = fluidFractionFromSignedDistance(
      signedDistance[index],
      interfaceHalfDiagonal,
    );
    if (fluid > 0 && fluid < threshold) smallFluidCellCount += 1;
  }

  const addFace = (indexA: number, indexB: number, axis: 0 | 1 | 2) => {
    const open = faceOpenFractionFromSignedDistance(
      signedDistance[indexA],
      signedDistance[indexB],
      faceDiagonals[axis],
    );
    faceSampleCount += 1;
    openSum += open;
    if (open <= quantizationEpsilon) {
      fullyClosedFaceCount += 1;
      return;
    }
    minimumNonZeroOpenFraction = Math.min(minimumNonZeroOpenFraction, open);
    if (open >= 1 - quantizationEpsilon) {
      fullyOpenFaceCount += 1;
      return;
    }
    partiallyOpenFaceCount += 1;
    maximumPartialOpenFraction = Math.max(maximumPartialOpenFraction, open);
  };

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = index3D(x, y, z, nx, ny);
        if (x + 1 < nx) addFace(index, index + 1, 0);
        if (y + 1 < ny) addFace(index, index + nx, 1);
        if (z + 1 < nz) addFace(index, index + nx * ny, 2);
      }
    }
  }

  return {
    method: SDF_FACE_APERTURE_METHOD,
    faceSampleCount,
    fullyOpenFaceCount,
    partiallyOpenFaceCount,
    fullyClosedFaceCount,
    meanOpenFraction: faceSampleCount > 0 ? openSum / faceSampleCount : 1,
    minimumNonZeroOpenFraction: minimumNonZeroOpenFraction === 1 && fullyOpenFaceCount === 0
      ? 0
      : minimumNonZeroOpenFraction,
    maximumPartialOpenFraction,
    smallFluidCellCount,
    minimumFluidFraction: threshold,
  };
}

/** CPU reference for the variable-coefficient pressure update used by TSL. */
export function apertureWeightedJacobiUpdate(input: ApertureWeightedJacobiInput): number {
  const pressure = input.neighborPressure.map((value) => finite(value)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const aperture = input.faceOpenFraction.map(clampUnit) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const inverseSquared = input.inverseCellSizeSquared.map(
    (value) => Math.max(0, finite(value)),
  ) as [number, number, number];
  const coefficients = [
    aperture[0] * inverseSquared[0],
    aperture[1] * inverseSquared[0],
    aperture[2] * inverseSquared[1],
    aperture[3] * inverseSquared[1],
    aperture[4] * inverseSquared[2],
    aperture[5] * inverseSquared[2],
  ];
  const denominator = coefficients.reduce((sum, value) => sum + value, 0);
  if (!(denominator > 1e-12)) return 0;
  const weightedNeighbors = coefficients.reduce(
    (sum, coefficient, index) => sum + coefficient * pressure[index],
    0,
  );
  const fluidFraction = Math.max(
    clampUnit(input.fluidFraction),
    clampUnit(input.minimumFluidFraction),
  );
  const rhs = finite(input.divergence) * fluidFraction;
  return (weightedNeighbors - rhs) / denominator;
}
