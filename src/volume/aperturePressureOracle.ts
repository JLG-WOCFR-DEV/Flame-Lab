import { clampUnit } from './cutCellAperture.ts';

export type GridDimensions3D = readonly [number, number, number];
export type CellSize3D = readonly [number, number, number];

export interface AperturePressureGeometry {
  dimensions: GridDimensions3D;
  cellSize: CellSize3D;
  fluidFraction: Float64Array;
  faceOpenX: Float64Array;
  faceOpenY: Float64Array;
  faceOpenZ: Float64Array;
}

export interface AperturePressureProblem extends AperturePressureGeometry {
  divergence: Float64Array;
  minimumFluidFraction: number;
}

export interface PressureResidualNorms {
  sampleCount: number;
  l1: number;
  l2: number;
  lInf: number;
  mean: number;
}

export interface AperturePressureSolveResult {
  pressure: Float64Array;
  iterations: number;
  residual: PressureResidualNorms;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function sanitizeDimensions(dimensions: GridDimensions3D): [number, number, number] {
  return dimensions.map((value) => Math.max(1, Math.round(finite(value, 1)))) as [
    number,
    number,
    number,
  ];
}

function sanitizeCellSize(cellSize: CellSize3D): [number, number, number] {
  return cellSize.map((value) => Math.max(1e-9, Math.abs(finite(value, 1)))) as [
    number,
    number,
    number,
  ];
}

export function cellIndex3D(
  x: number,
  y: number,
  z: number,
  dimensions: GridDimensions3D,
): number {
  const [nx, ny] = sanitizeDimensions(dimensions);
  return x + y * nx + z * nx * ny;
}

export function faceXIndex(
  x: number,
  y: number,
  z: number,
  dimensions: GridDimensions3D,
): number {
  const [nx, ny] = sanitizeDimensions(dimensions);
  return x + y * (nx + 1) + z * (nx + 1) * ny;
}

export function faceYIndex(
  x: number,
  y: number,
  z: number,
  dimensions: GridDimensions3D,
): number {
  const [nx, ny] = sanitizeDimensions(dimensions);
  return x + y * nx + z * nx * (ny + 1);
}

export function faceZIndex(
  x: number,
  y: number,
  z: number,
  dimensions: GridDimensions3D,
): number {
  const [nx, ny] = sanitizeDimensions(dimensions);
  return x + y * nx + z * nx * ny;
}

export function createUniformAperturePressureGeometry(
  dimensions: GridDimensions3D,
  cellSize: CellSize3D = [1, 1, 1],
  options: {
    interiorOpenFraction?: number;
    boundaryOpenFraction?: number;
    fluidFraction?: number;
  } = {},
): AperturePressureGeometry {
  const [nx, ny, nz] = sanitizeDimensions(dimensions);
  const interior = clampUnit(options.interiorOpenFraction ?? 1);
  const boundary = clampUnit(options.boundaryOpenFraction ?? 0);
  const fluid = clampUnit(options.fluidFraction ?? 1);
  const faceOpenX = new Float64Array((nx + 1) * ny * nz);
  const faceOpenY = new Float64Array(nx * (ny + 1) * nz);
  const faceOpenZ = new Float64Array(nx * ny * (nz + 1));
  faceOpenX.fill(interior);
  faceOpenY.fill(interior);
  faceOpenZ.fill(interior);

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      faceOpenX[faceXIndex(0, y, z, [nx, ny, nz])] = boundary;
      faceOpenX[faceXIndex(nx, y, z, [nx, ny, nz])] = boundary;
    }
  }
  for (let z = 0; z < nz; z += 1) {
    for (let x = 0; x < nx; x += 1) {
      faceOpenY[faceYIndex(x, 0, z, [nx, ny, nz])] = boundary;
      faceOpenY[faceYIndex(x, ny, z, [nx, ny, nz])] = boundary;
    }
  }
  for (let y = 0; y < ny; y += 1) {
    for (let x = 0; x < nx; x += 1) {
      faceOpenZ[faceZIndex(x, y, 0, [nx, ny, nz])] = boundary;
      faceOpenZ[faceZIndex(x, y, nz, [nx, ny, nz])] = boundary;
    }
  }

  const fluidFraction = new Float64Array(nx * ny * nz);
  fluidFraction.fill(fluid);
  return {
    dimensions: [nx, ny, nz],
    cellSize: sanitizeCellSize(cellSize),
    fluidFraction,
    faceOpenX,
    faceOpenY,
    faceOpenZ,
  };
}

function assertGeometry(geometry: AperturePressureGeometry): [number, number, number] {
  const [nx, ny, nz] = sanitizeDimensions(geometry.dimensions);
  const cellCount = nx * ny * nz;
  if (geometry.fluidFraction.length !== cellCount) {
    throw new Error('La fraction fluide ne correspond pas aux dimensions de la grille.');
  }
  if (geometry.faceOpenX.length !== (nx + 1) * ny * nz) {
    throw new Error('Le champ d’ouverture X ne correspond pas aux dimensions de la grille.');
  }
  if (geometry.faceOpenY.length !== nx * (ny + 1) * nz) {
    throw new Error('Le champ d’ouverture Y ne correspond pas aux dimensions de la grille.');
  }
  if (geometry.faceOpenZ.length !== nx * ny * (nz + 1)) {
    throw new Error('Le champ d’ouverture Z ne correspond pas aux dimensions de la grille.');
  }
  return [nx, ny, nz];
}

function neighborPressure(
  pressure: Float64Array,
  center: number,
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  const [nx, ny, nz] = dimensions;
  if (x < 0 || x >= nx || y < 0 || y >= ny || z < 0 || z >= nz) return center;
  return finite(pressure[cellIndex3D(x, y, z, dimensions)], center);
}

function cellStencil(
  geometry: AperturePressureGeometry,
  pressure: Float64Array,
  x: number,
  y: number,
  z: number,
): { weightedNeighbors: number; denominator: number; laplacian: number } {
  const dimensions = assertGeometry(geometry);
  const [dx, dy, dz] = sanitizeCellSize(geometry.cellSize);
  const inverseSquared = [1 / (dx * dx), 1 / (dy * dy), 1 / (dz * dz)] as const;
  const centerIndex = cellIndex3D(x, y, z, dimensions);
  const center = finite(pressure[centerIndex]);
  const apertures = [
    clampUnit(geometry.faceOpenX[faceXIndex(x + 1, y, z, dimensions)]),
    clampUnit(geometry.faceOpenX[faceXIndex(x, y, z, dimensions)]),
    clampUnit(geometry.faceOpenY[faceYIndex(x, y + 1, z, dimensions)]),
    clampUnit(geometry.faceOpenY[faceYIndex(x, y, z, dimensions)]),
    clampUnit(geometry.faceOpenZ[faceZIndex(x, y, z + 1, dimensions)]),
    clampUnit(geometry.faceOpenZ[faceZIndex(x, y, z, dimensions)]),
  ] as const;
  const coefficients = [
    apertures[0] * inverseSquared[0],
    apertures[1] * inverseSquared[0],
    apertures[2] * inverseSquared[1],
    apertures[3] * inverseSquared[1],
    apertures[4] * inverseSquared[2],
    apertures[5] * inverseSquared[2],
  ] as const;
  const neighbors = [
    neighborPressure(pressure, center, x + 1, y, z, dimensions),
    neighborPressure(pressure, center, x - 1, y, z, dimensions),
    neighborPressure(pressure, center, x, y + 1, z, dimensions),
    neighborPressure(pressure, center, x, y - 1, z, dimensions),
    neighborPressure(pressure, center, x, y, z + 1, dimensions),
    neighborPressure(pressure, center, x, y, z - 1, dimensions),
  ] as const;
  let weightedNeighbors = 0;
  let denominator = 0;
  for (let index = 0; index < 6; index += 1) {
    weightedNeighbors += coefficients[index] * neighbors[index];
    denominator += coefficients[index];
  }
  return {
    weightedNeighbors,
    denominator,
    laplacian: weightedNeighbors - denominator * center,
  };
}

export function manufactureDivergenceFromPressure(
  geometry: AperturePressureGeometry,
  pressure: Float64Array,
  minimumFluidFraction = 0.1,
): Float64Array {
  const [nx, ny, nz] = assertGeometry(geometry);
  if (pressure.length !== nx * ny * nz) {
    throw new Error('Le champ de pression ne correspond pas aux dimensions de la grille.');
  }
  const divergence = new Float64Array(pressure.length);
  const minimum = clampUnit(minimumFluidFraction);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = cellIndex3D(x, y, z, [nx, ny, nz]);
        const fluid = Math.max(clampUnit(geometry.fluidFraction[index]), minimum);
        const { laplacian } = cellStencil(geometry, pressure, x, y, z);
        divergence[index] = fluid > 1e-12 ? laplacian / fluid : 0;
      }
    }
  }
  return divergence;
}

export function jacobiAperturePressureSweep(
  problem: AperturePressureProblem,
  pressure: Float64Array,
  output = new Float64Array(pressure.length),
): Float64Array {
  const [nx, ny, nz] = assertGeometry(problem);
  if (pressure.length !== nx * ny * nz || output.length !== pressure.length) {
    throw new Error('Le champ de pression ne correspond pas aux dimensions de la grille.');
  }
  if (problem.divergence.length !== pressure.length) {
    throw new Error('Le champ de divergence ne correspond pas aux dimensions de la grille.');
  }
  const minimum = clampUnit(problem.minimumFluidFraction);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = cellIndex3D(x, y, z, [nx, ny, nz]);
        const { weightedNeighbors, denominator } = cellStencil(problem, pressure, x, y, z);
        const fluid = Math.max(clampUnit(problem.fluidFraction[index]), minimum);
        output[index] = denominator > 1e-12 && fluid > 1e-12
          ? (weightedNeighbors - finite(problem.divergence[index]) * fluid) / denominator
          : 0;
      }
    }
  }
  return output;
}

export function computeAperturePressureResidual(
  problem: AperturePressureProblem,
  pressure: Float64Array,
): Float64Array {
  const [nx, ny, nz] = assertGeometry(problem);
  if (pressure.length !== nx * ny * nz || problem.divergence.length !== pressure.length) {
    throw new Error('Les champs du problème de pression ont une taille incohérente.');
  }
  const minimum = clampUnit(problem.minimumFluidFraction);
  const residual = new Float64Array(pressure.length);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = cellIndex3D(x, y, z, [nx, ny, nz]);
        const { laplacian } = cellStencil(problem, pressure, x, y, z);
        const fluid = Math.max(clampUnit(problem.fluidFraction[index]), minimum);
        residual[index] = laplacian - finite(problem.divergence[index]) * fluid;
      }
    }
  }
  return residual;
}

export function summarizePressureResidual(residual: Float64Array): PressureResidualNorms {
  let sumAbs = 0;
  let sumSquared = 0;
  let maximum = 0;
  let mean = 0;
  let count = 0;
  for (const raw of residual) {
    const value = finite(raw);
    const absolute = Math.abs(value);
    sumAbs += absolute;
    sumSquared += value * value;
    maximum = Math.max(maximum, absolute);
    mean += value;
    count += 1;
  }
  return {
    sampleCount: count,
    l1: count > 0 ? sumAbs / count : 0,
    l2: count > 0 ? Math.sqrt(sumSquared / count) : 0,
    lInf: maximum,
    mean: count > 0 ? mean / count : 0,
  };
}

function removeMeanGauge(pressure: Float64Array, fluidFraction: Float64Array): void {
  let weightedSum = 0;
  let totalWeight = 0;
  for (let index = 0; index < pressure.length; index += 1) {
    const weight = clampUnit(fluidFraction[index]);
    weightedSum += finite(pressure[index]) * weight;
    totalWeight += weight;
  }
  if (!(totalWeight > 1e-12)) return;
  const mean = weightedSum / totalWeight;
  for (let index = 0; index < pressure.length; index += 1) {
    pressure[index] -= mean;
  }
}

export function solveAperturePressureJacobi(
  problem: AperturePressureProblem,
  options: { iterations?: number; removeMean?: boolean } = {},
): AperturePressureSolveResult {
  const [nx, ny, nz] = assertGeometry(problem);
  const count = nx * ny * nz;
  if (problem.divergence.length !== count) {
    throw new Error('Le champ de divergence ne correspond pas aux dimensions de la grille.');
  }
  const iterations = Math.max(0, Math.min(20_000, Math.round(finite(options.iterations ?? 500))));
  let read = new Float64Array(count);
  let write = new Float64Array(count);
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    jacobiAperturePressureSweep(problem, read, write);
    if (options.removeMean !== false) removeMeanGauge(write, problem.fluidFraction);
    const temporary = read;
    read = write;
    write = temporary;
  }
  return {
    pressure: read,
    iterations,
    residual: summarizePressureResidual(computeAperturePressureResidual(problem, read)),
  };
}

export function createPressureField(
  dimensions: GridDimensions3D,
  sampler: (x: number, y: number, z: number) => number,
): Float64Array {
  const [nx, ny, nz] = sanitizeDimensions(dimensions);
  const pressure = new Float64Array(nx * ny * nz);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        pressure[cellIndex3D(x, y, z, [nx, ny, nz])] = finite(sampler(x, y, z));
      }
    }
  }
  return pressure;
}
