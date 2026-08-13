import {
  faceHalfDiagonal,
  faceOpenFractionFromSignedDistance,
  fluidFractionFromSignedDistance,
} from './cutCellAperture.ts';

export type SolidFaceApertureMode =
  | 'sdf'
  | 'geometric-supersampled'
  | 'geometric-contour'
  | 'geometric-cutcell';
export type SolidFaceApertureMethod =
  | 'sdf-shared-positive-faces-rgba8'
  | 'geometric-supersampled-occupancy-2x'
  | 'plane-contour-even-odd-scanline-8x-v1'
  | 'shared-face-boolean-union-divergence-volume-v2';

export interface SharedFaceApertureSummary {
  mode: SolidFaceApertureMode;
  method: SolidFaceApertureMethod;
  supersample: number;
  faceSampleCount: number;
  fullyOpenFaceCount: number;
  partiallyOpenFaceCount: number;
  fullyClosedFaceCount: number;
  meanOpenFraction: number;
  minimumNonZeroOpenFraction: number;
  maximumPartialOpenFraction: number;
  smallFluidCellCount: number;
  minimumFluidFraction: number;
  symmetryMismatchCount: number;
  coarseFluidVolumeFractionMean: number;
}

export interface SharedFaceApertureField {
  packed: Uint8Array;
  summary: SharedFaceApertureSummary;
}

const QUANTIZATION_EPSILON = 1 / 255;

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
  const voxelCount = result[0] * result[1] * result[2];
  if (!Number.isSafeInteger(voxelCount) || voxelCount <= 0) {
    throw new Error('Dimensions invalides pour le champ d’apertures partagé.');
  }
  return result;
}

function index3D(x: number, y: number, z: number, nx: number, ny: number): number {
  return x + y * nx + z * nx * ny;
}

function createSummaryAccumulator(
  mode: SolidFaceApertureMode,
  method: SolidFaceApertureMethod,
  supersample: number,
  minimumFluidFraction: number,
) {
  return {
    mode,
    method,
    supersample,
    faceSampleCount: 0,
    fullyOpenFaceCount: 0,
    partiallyOpenFaceCount: 0,
    fullyClosedFaceCount: 0,
    openSum: 0,
    minimumNonZeroOpenFraction: 1,
    maximumPartialOpenFraction: 0,
    smallFluidCellCount: 0,
    minimumFluidFraction: clampUnit(minimumFluidFraction),
    symmetryMismatchCount: 0,
    fluidSum: 0,
    fluidCount: 0,
  };
}

function accumulateOpenFraction(
  accumulator: ReturnType<typeof createSummaryAccumulator>,
  value: number,
): void {
  const open = clampUnit(value);
  accumulator.faceSampleCount += 1;
  accumulator.openSum += open;
  if (open <= QUANTIZATION_EPSILON) {
    accumulator.fullyClosedFaceCount += 1;
    return;
  }
  accumulator.minimumNonZeroOpenFraction = Math.min(
    accumulator.minimumNonZeroOpenFraction,
    open,
  );
  if (open >= 1 - QUANTIZATION_EPSILON) {
    accumulator.fullyOpenFaceCount += 1;
    return;
  }
  accumulator.partiallyOpenFaceCount += 1;
  accumulator.maximumPartialOpenFraction = Math.max(
    accumulator.maximumPartialOpenFraction,
    open,
  );
}

function accumulateFluidFraction(
  accumulator: ReturnType<typeof createSummaryAccumulator>,
  value: number,
): void {
  const fluid = clampUnit(value);
  accumulator.fluidSum += fluid;
  accumulator.fluidCount += 1;
  if (fluid > 0 && fluid < accumulator.minimumFluidFraction) {
    accumulator.smallFluidCellCount += 1;
  }
}

function finalizeSummary(
  accumulator: ReturnType<typeof createSummaryAccumulator>,
): SharedFaceApertureSummary {
  return {
    mode: accumulator.mode,
    method: accumulator.method,
    supersample: accumulator.supersample,
    faceSampleCount: accumulator.faceSampleCount,
    fullyOpenFaceCount: accumulator.fullyOpenFaceCount,
    partiallyOpenFaceCount: accumulator.partiallyOpenFaceCount,
    fullyClosedFaceCount: accumulator.fullyClosedFaceCount,
    meanOpenFraction: accumulator.faceSampleCount > 0
      ? accumulator.openSum / accumulator.faceSampleCount
      : 1,
    minimumNonZeroOpenFraction:
      accumulator.minimumNonZeroOpenFraction === 1
      && accumulator.fullyOpenFaceCount === 0
        ? 0
        : accumulator.minimumNonZeroOpenFraction,
    maximumPartialOpenFraction: accumulator.maximumPartialOpenFraction,
    smallFluidCellCount: accumulator.smallFluidCellCount,
    minimumFluidFraction: accumulator.minimumFluidFraction,
    symmetryMismatchCount: accumulator.symmetryMismatchCount,
    coarseFluidVolumeFractionMean: accumulator.fluidCount > 0
      ? accumulator.fluidSum / accumulator.fluidCount
      : 1,
  };
}

function encodePackedCell(
  target: Uint8Array,
  index: number,
  openX: number,
  openY: number,
  openZ: number,
  fluidFraction: number,
): void {
  const offset = index * 4;
  target[offset] = Math.round(clampUnit(openX) * 255);
  target[offset + 1] = Math.round(clampUnit(openY) * 255);
  target[offset + 2] = Math.round(clampUnit(openZ) * 255);
  target[offset + 3] = Math.round(clampUnit(fluidFraction) * 255);
}

/**
 * Builds one explicit, shared aperture value per positive Cartesian face. The
 * negative face of a cell is read from the positive face stored by its previous
 * neighbour, so adjacent cells cannot disagree after quantisation.
 */
export function buildSharedSdfFaceApertureField(
  signedDistance: Float32Array,
  dimensionsValue: readonly [number, number, number],
  cellSize: readonly [number, number, number],
  interfaceHalfDiagonal: number,
  minimumFluidFraction = 0.1,
): SharedFaceApertureField {
  const [nx, ny, nz] = sanitizeDimensions(dimensionsValue);
  if (signedDistance.length !== nx * ny * nz) {
    throw new Error('Le champ SDF ne correspond pas aux dimensions du champ d’apertures.');
  }
  const packed = new Uint8Array(signedDistance.length * 4);
  const faceDiagonals = [
    faceHalfDiagonal(0, cellSize),
    faceHalfDiagonal(1, cellSize),
    faceHalfDiagonal(2, cellSize),
  ] as const;
  const accumulator = createSummaryAccumulator(
    'sdf',
    'sdf-shared-positive-faces-rgba8',
    1,
    minimumFluidFraction,
  );

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = index3D(x, y, z, nx, ny);
        const fluid = fluidFractionFromSignedDistance(
          signedDistance[index],
          interfaceHalfDiagonal,
        );
        const openX = x + 1 < nx
          ? faceOpenFractionFromSignedDistance(
              signedDistance[index],
              signedDistance[index + 1],
              faceDiagonals[0],
            )
          : 1;
        const openY = y + 1 < ny
          ? faceOpenFractionFromSignedDistance(
              signedDistance[index],
              signedDistance[index + nx],
              faceDiagonals[1],
            )
          : 1;
        const openZ = z + 1 < nz
          ? faceOpenFractionFromSignedDistance(
              signedDistance[index],
              signedDistance[index + nx * ny],
              faceDiagonals[2],
            )
          : 1;
        encodePackedCell(packed, index, openX, openY, openZ, fluid);
        accumulateFluidFraction(accumulator, fluid);
        accumulateOpenFraction(accumulator, openX);
        accumulateOpenFraction(accumulator, openY);
        accumulateOpenFraction(accumulator, openZ);
      }
    }
  }

  const implicitOpenBoundaryFaces = ny * nz + nx * nz + nx * ny;
  for (let index = 0; index < implicitOpenBoundaryFaces; index += 1) {
    accumulateOpenFraction(accumulator, 1);
  }

  return { packed, summary: finalizeSummary(accumulator) };
}

export interface GeometricSupersampledApertureInput {
  occupancy: Uint8Array;
  highResolutionDimensions: readonly [number, number, number];
  coarseDimensions: readonly [number, number, number];
  supersample: number;
  minimumFluidFraction?: number;
}

/**
 * Aggregates a high-resolution binary occupancy into shared coarse face
 * apertures. A sub-face is open only when the two high-resolution voxels on its
 * sides are fluid. Outer domain faces are deliberately open.
 */
export function buildGeometricSupersampledFaceApertureField(
  input: GeometricSupersampledApertureInput,
): SharedFaceApertureField {
  const [nx, ny, nz] = sanitizeDimensions(input.coarseDimensions);
  const supersample = Math.max(2, Math.min(4, Math.round(finite(input.supersample, 2))));
  const [hx, hy, hz] = sanitizeDimensions(input.highResolutionDimensions);
  if (hx !== nx * supersample || hy !== ny * supersample || hz !== nz * supersample) {
    throw new Error('La grille supersamplée doit être un multiple exact de la grille collision.');
  }
  if (!(input.occupancy instanceof Uint8Array) || input.occupancy.length !== hx * hy * hz) {
    throw new Error('L’occupation supersamplée ne correspond pas aux dimensions annoncées.');
  }

  const packed = new Uint8Array(nx * ny * nz * 4);
  const minimumFluidFraction = clampUnit(input.minimumFluidFraction ?? 0.1);
  const accumulator = createSummaryAccumulator(
    'geometric-supersampled',
    'geometric-supersampled-occupancy-2x',
    supersample,
    minimumFluidFraction,
  );
  const subfaceCount = supersample * supersample;
  const subvoxelCount = subfaceCount * supersample;
  const highIndex = (x: number, y: number, z: number) => index3D(x, y, z, hx, hy);

  for (let z = 0; z < nz; z += 1) {
    const baseZ = z * supersample;
    for (let y = 0; y < ny; y += 1) {
      const baseY = y * supersample;
      for (let x = 0; x < nx; x += 1) {
        const baseX = x * supersample;
        let fluidSubvoxels = 0;
        for (let subZ = 0; subZ < supersample; subZ += 1) {
          for (let subY = 0; subY < supersample; subY += 1) {
            for (let subX = 0; subX < supersample; subX += 1) {
              if (input.occupancy[highIndex(baseX + subX, baseY + subY, baseZ + subZ)] === 0) {
                fluidSubvoxels += 1;
              }
            }
          }
        }
        const fluid = fluidSubvoxels / subvoxelCount;

        let openX = 1;
        if (x + 1 < nx) {
          let openSamples = 0;
          const boundaryX = baseX + supersample;
          for (let subZ = 0; subZ < supersample; subZ += 1) {
            for (let subY = 0; subY < supersample; subY += 1) {
              const left = input.occupancy[
                highIndex(boundaryX - 1, baseY + subY, baseZ + subZ)
              ];
              const right = input.occupancy[
                highIndex(boundaryX, baseY + subY, baseZ + subZ)
              ];
              if (left === 0 && right === 0) openSamples += 1;
            }
          }
          openX = openSamples / subfaceCount;
        }

        let openY = 1;
        if (y + 1 < ny) {
          let openSamples = 0;
          const boundaryY = baseY + supersample;
          for (let subZ = 0; subZ < supersample; subZ += 1) {
            for (let subX = 0; subX < supersample; subX += 1) {
              const down = input.occupancy[
                highIndex(baseX + subX, boundaryY - 1, baseZ + subZ)
              ];
              const up = input.occupancy[
                highIndex(baseX + subX, boundaryY, baseZ + subZ)
              ];
              if (down === 0 && up === 0) openSamples += 1;
            }
          }
          openY = openSamples / subfaceCount;
        }

        let openZ = 1;
        if (z + 1 < nz) {
          let openSamples = 0;
          const boundaryZ = baseZ + supersample;
          for (let subY = 0; subY < supersample; subY += 1) {
            for (let subX = 0; subX < supersample; subX += 1) {
              const back = input.occupancy[
                highIndex(baseX + subX, baseY + subY, boundaryZ - 1)
              ];
              const front = input.occupancy[
                highIndex(baseX + subX, baseY + subY, boundaryZ)
              ];
              if (back === 0 && front === 0) openSamples += 1;
            }
          }
          openZ = openSamples / subfaceCount;
        }

        const coarseIndex = index3D(x, y, z, nx, ny);
        encodePackedCell(packed, coarseIndex, openX, openY, openZ, fluid);
        accumulateFluidFraction(accumulator, fluid);
        accumulateOpenFraction(accumulator, openX);
        accumulateOpenFraction(accumulator, openY);
        accumulateOpenFraction(accumulator, openZ);
      }
    }
  }

  const implicitOpenBoundaryFaces = ny * nz + nx * nz + nx * ny;
  for (let index = 0; index < implicitOpenBoundaryFaces; index += 1) {
    accumulateOpenFraction(accumulator, 1);
  }

  return { packed, summary: finalizeSummary(accumulator) };
}



export interface GeometricContourSharedApertureInput {
  openX: Float32Array;
  openY: Float32Array;
  openZ: Float32Array;
  dimensions: readonly [number, number, number];
  signedDistance: Float32Array;
  interfaceHalfDiagonal: number;
  minimumFluidFraction?: number;
  scanlineSamples?: number;
}

function faceIndexX(xFace: number, y: number, z: number, nx: number, ny: number): number {
  return xFace + y * (nx + 1) + z * (nx + 1) * ny;
}

function faceIndexY(x: number, yFace: number, z: number, nx: number, ny: number): number {
  return x + yFace * nx + z * nx * (ny + 1);
}

function faceIndexZ(x: number, y: number, zFace: number, nx: number, ny: number): number {
  return x + y * nx + zFace * nx * ny;
}

/**
 * Packs one explicit geometric value per shared Cartesian face into the same
 * positive-face RGBA8 layout used by the runtime solver. The alpha channel
 * remains the SDF-derived fluid-cell fraction so small-cell stabilization and
 * face geometry can evolve independently.
 */
export function buildGeometricContourSharedFaceApertureField(
  input: GeometricContourSharedApertureInput,
): SharedFaceApertureField {
  const [nx, ny, nz] = sanitizeDimensions(input.dimensions);
  const expectedX = (nx + 1) * ny * nz;
  const expectedY = nx * (ny + 1) * nz;
  const expectedZ = nx * ny * (nz + 1);
  if (input.openX.length !== expectedX || input.openY.length !== expectedY || input.openZ.length !== expectedZ) {
    throw new Error('Les tableaux géométriques de faces ne correspondent pas à la grille collision.');
  }
  if (input.signedDistance.length !== nx * ny * nz) {
    throw new Error('Le champ SDF ne correspond pas à la grille collision.');
  }
  const packed = new Uint8Array(nx * ny * nz * 4);
  const minimumFluidFraction = clampUnit(input.minimumFluidFraction ?? 0.1);
  const scanlineSamples = Math.max(2, Math.min(32, Math.round(finite(input.scanlineSamples, 8))));
  const accumulator = createSummaryAccumulator(
    'geometric-contour',
    'plane-contour-even-odd-scanline-8x-v1',
    scanlineSamples,
    minimumFluidFraction,
  );

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const cellIndex = index3D(x, y, z, nx, ny);
        const fluid = fluidFractionFromSignedDistance(
          input.signedDistance[cellIndex],
          input.interfaceHalfDiagonal,
        );
        const openX = input.openX[faceIndexX(x + 1, y, z, nx, ny)];
        const openY = input.openY[faceIndexY(x, y + 1, z, nx, ny)];
        const openZ = input.openZ[faceIndexZ(x, y, z + 1, nx, ny)];
        encodePackedCell(packed, cellIndex, openX, openY, openZ, fluid);
        accumulateFluidFraction(accumulator, fluid);
      }
    }
  }

  for (const field of [input.openX, input.openY, input.openZ]) {
    for (const value of field) accumulateOpenFraction(accumulator, value);
  }

  return { packed, summary: finalizeSummary(accumulator) };
}


export interface GeometricCutCellSharedApertureInput {
  openX: Float32Array;
  openY: Float32Array;
  openZ: Float32Array;
  fluidFractions: Float32Array;
  dimensions: readonly [number, number, number];
  minimumFluidFraction?: number;
}

/**
 * Packs the coherent geometric field used by the experimental cut-cell mode.
 * RGB contain one value per shared positive Cartesian face. Alpha contains the
 * cell fluid-volume fraction obtained independently from oriented clipped
 * surface patches and the divergence theorem, rather than from the SDF.
 */
export function buildGeometricCutCellSharedFaceApertureField(
  input: GeometricCutCellSharedApertureInput,
): SharedFaceApertureField {
  const [nx, ny, nz] = sanitizeDimensions(input.dimensions);
  const expectedX = (nx + 1) * ny * nz;
  const expectedY = nx * (ny + 1) * nz;
  const expectedZ = nx * ny * (nz + 1);
  const cellCount = nx * ny * nz;
  if (
    input.openX.length !== expectedX
    || input.openY.length !== expectedY
    || input.openZ.length !== expectedZ
  ) {
    throw new Error('Les fractions de faces cut-cell ne correspondent pas à la grille collision.');
  }
  if (input.fluidFractions.length !== cellCount) {
    throw new Error('Les fractions volumiques cut-cell ne correspondent pas à la grille collision.');
  }

  const minimumFluidFraction = clampUnit(input.minimumFluidFraction ?? 0.1);
  const accumulator = createSummaryAccumulator(
    'geometric-cutcell',
    'shared-face-boolean-union-divergence-volume-v2',
    1,
    minimumFluidFraction,
  );
  const packed = new Uint8Array(cellCount * 4);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = index3D(x, y, z, nx, ny);
        const openX = input.openX[faceIndexX(x + 1, y, z, nx, ny)];
        const openY = input.openY[faceIndexY(x, y + 1, z, nx, ny)];
        const openZ = input.openZ[faceIndexZ(x, y, z + 1, nx, ny)];
        const fluid = input.fluidFractions[index];
        encodePackedCell(packed, index, openX, openY, openZ, fluid);
        accumulateFluidFraction(accumulator, fluid);
      }
    }
  }
  for (const field of [input.openX, input.openY, input.openZ]) {
    for (const value of field) accumulateOpenFraction(accumulator, value);
  }
  return { packed, summary: finalizeSummary(accumulator) };
}

export function createEmptySharedFaceApertureField(
  dimensionsValue: readonly [number, number, number],
): Uint8Array {
  const [nx, ny, nz] = sanitizeDimensions(dimensionsValue);
  const packed = new Uint8Array(nx * ny * nz * 4);
  packed.fill(255);
  return packed;
}


export interface SharedFaceStencilSample {
  right: number;
  left: number;
  up: number;
  down: number;
  front: number;
  back: number;
  fluid: number;
}

function samplePackedChannelLinear(
  packed: Uint8Array,
  dimensionsValue: readonly [number, number, number],
  uvwValue: readonly [number, number, number],
  channel: 0 | 1 | 2 | 3,
): number {
  const [nx, ny, nz] = sanitizeDimensions(dimensionsValue);
  if (packed.length !== nx * ny * nz * 4) {
    throw new Error('Le payload RGBA8 ne correspond pas à la grille collision.');
  }
  const uvw = uvwValue.map((value) => clampUnit(value)) as [number, number, number];
  const coordinate = [
    uvw[0] * nx - 0.5,
    uvw[1] * ny - 0.5,
    uvw[2] * nz - 0.5,
  ];
  const base = coordinate.map((value) => Math.floor(value));
  const fraction = coordinate.map((value, axis) => value - base[axis]);
  const dimensions = [nx, ny, nz];
  const indices = base.map((value, axis) => [
    Math.max(0, Math.min(dimensions[axis] - 1, value)),
    Math.max(0, Math.min(dimensions[axis] - 1, value + 1)),
  ]);

  let result = 0;
  for (let dz = 0; dz <= 1; dz += 1) {
    const weightZ = dz === 0 ? 1 - fraction[2] : fraction[2];
    for (let dy = 0; dy <= 1; dy += 1) {
      const weightY = dy === 0 ? 1 - fraction[1] : fraction[1];
      for (let dx = 0; dx <= 1; dx += 1) {
        const weightX = dx === 0 ? 1 - fraction[0] : fraction[0];
        const index = index3D(indices[0][dx], indices[1][dy], indices[2][dz], nx, ny);
        result += packed[index * 4 + channel] / 255 * weightX * weightY * weightZ;
      }
    }
  }
  return clampUnit(result);
}

function samplePositiveFaceLinear(
  packed: Uint8Array,
  dimensions: readonly [number, number, number],
  physicalUVW: readonly [number, number, number],
  axis: 0 | 1 | 2,
): number {
  const axisCoordinate = physicalUVW[axis];
  if (axisCoordinate <= 0 || axisCoordinate >= 1) return 1;
  const shifted: [number, number, number] = [
    physicalUVW[0],
    physicalUVW[1],
    physicalUVW[2],
  ];
  shifted[axis] -= 0.5 / dimensions[axis];
  return samplePackedChannelLinear(packed, dimensions, shifted, axis);
}

/**
 * CPU reference for mapping the coarse explicit face field to a potentially
 * different simulation grid. Both cells adjacent to a simulation face evaluate
 * the same physical face coordinate, so the reconstructed aperture remains
 * symmetric even when the two grids are not commensurate.
 */
export function sampleSharedFaceApertureStencil(
  packed: Uint8Array,
  collisionDimensionsValue: readonly [number, number, number],
  simulationDimensionsValue: readonly [number, number, number],
  simulationCellValue: readonly [number, number, number],
): SharedFaceStencilSample {
  const collisionDimensions = sanitizeDimensions(collisionDimensionsValue);
  const simulationDimensions = sanitizeDimensions(simulationDimensionsValue);
  const cell = simulationCellValue.map((value, axis) => {
    const index = Math.round(finite(value));
    if (index < 0 || index >= simulationDimensions[axis]) {
      throw new Error('La cellule de simulation est hors de la grille.');
    }
    return index;
  }) as [number, number, number];
  const center: [number, number, number] = [
    (cell[0] + 0.5) / simulationDimensions[0],
    (cell[1] + 0.5) / simulationDimensions[1],
    (cell[2] + 0.5) / simulationDimensions[2],
  ];
  const right: [number, number, number] = [
    (cell[0] + 1) / simulationDimensions[0], center[1], center[2],
  ];
  const left: [number, number, number] = [
    cell[0] / simulationDimensions[0], center[1], center[2],
  ];
  const up: [number, number, number] = [
    center[0], (cell[1] + 1) / simulationDimensions[1], center[2],
  ];
  const down: [number, number, number] = [
    center[0], cell[1] / simulationDimensions[1], center[2],
  ];
  const front: [number, number, number] = [
    center[0], center[1], (cell[2] + 1) / simulationDimensions[2],
  ];
  const back: [number, number, number] = [
    center[0], center[1], cell[2] / simulationDimensions[2],
  ];

  return {
    right: samplePositiveFaceLinear(packed, collisionDimensions, right, 0),
    left: samplePositiveFaceLinear(packed, collisionDimensions, left, 0),
    up: samplePositiveFaceLinear(packed, collisionDimensions, up, 1),
    down: samplePositiveFaceLinear(packed, collisionDimensions, down, 1),
    front: samplePositiveFaceLinear(packed, collisionDimensions, front, 2),
    back: samplePositiveFaceLinear(packed, collisionDimensions, back, 2),
    fluid: samplePackedChannelLinear(packed, collisionDimensions, center, 3),
  };
}
