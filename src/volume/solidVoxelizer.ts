import {
  buildGeometricContourSharedFaceApertureField,
  buildGeometricCutCellSharedFaceApertureField,
  buildGeometricSupersampledFaceApertureField,
  buildSharedSdfFaceApertureField,
  type SolidFaceApertureMethod,
  type SolidFaceApertureMode,
} from './sharedFaceApertures.ts';
import {
  buildGeometricContourFaceFractions,
} from './geometricContourFaceFractions.ts';
import {
  buildGeometricCutCellFractionField,
} from './geometricCutCellFractions.ts';
export type SolidFillMode = 'shell' | 'closed';
export type SolidDistanceMethod = 'euclidean-separable-edt';
export type SolidLeakRisk = 'none' | 'low' | 'medium' | 'high';

export interface SolidVoxelizationRequest {
  triangles: Float32Array;
  dimensions: readonly [number, number, number];
  worldMinimum: readonly [number, number, number];
  worldMaximum: readonly [number, number, number];
  fillMode: SolidFillMode;
  shellThickness: number;
  closingIterations?: number;
  minimumComponentVoxels?: number;
  distanceBand: number;
  faceApertureMode?: SolidFaceApertureMode;
  faceApertureSupersample?: number;
  maxCandidateTests?: number;
  maxGeometricApertureCandidateTests?: number;
}

export interface SolidVoxelizationMetrics {
  triangleCount: number;
  candidateTests: number;
  surfaceVoxelCount: number;
  interiorVoxelCount: number;
  solidVoxelCount: number;
  exteriorVoxelCount: number;
  boundaryVoxelCount: number;
  boundaryContactVoxelCount: number;
  fillApplied: boolean;
  likelyOpenMesh: boolean;
  leakRisk: SolidLeakRisk;
  closingIterations: number;
  closingChangedVoxelCount: number;
  sourceSolidComponentCount: number;
  solidComponentCount: number;
  surfaceComponentCount: number;
  interiorComponentCount: number;
  largestSolidComponentVoxelCount: number;
  removedComponentCount: number;
  removedVoxelCount: number;
  isolatedSurfaceVoxelCount: number;
  minimumComponentVoxels: number;
  distanceMethod: SolidDistanceMethod;
  minimumCellSize: number;
  distanceBandWorld: number;
  interfaceHalfDiagonal: number;
  normalVoxelCount: number;
  faceApertureRequestedMode: SolidFaceApertureMode;
  faceApertureMode: SolidFaceApertureMode;
  faceApertureMethod: SolidFaceApertureMethod;
  faceApertureFallbackApplied: boolean;
  faceApertureFallbackReason: string | null;
  faceApertureSupersample: number;
  faceApertureCandidateTests: number;
  faceApertureVoxelCount: number;
  faceApertureSymmetryMismatchCount: number;
  geometricCellVolumeMethod: string;
  geometricCellVolumeReliable: boolean;
  geometricCellVolumeTriangleCellTests: number;
  geometricCellVolumePartialCellCount: number;
  geometricCellVolumeInconsistentCellCount: number;
  geometricCellVolumeClampedCellCount: number;
  geometricCellVolumeMeanAxisSpread: number;
  geometricCellVolumeMaximumAxisSpread: number;
  geometricCellVolumeRelativeError: number | null;
  geometricCellVolumeOrientationFlipped: boolean;
  geometricFaceFractionMethod: string;
  geometricFacePolygonBooleanMethod: string;
  geometricFaceBooleanSegmentPairTests: number;
  geometricFaceCoplanarOverlapFaceCount: number;
  geometricFaceCoplanarUnionAreaSaved: number;
  geometricFaceContourCoplanarOverlapArea: number;
  geometricFaceLegacyDifferenceFaceCount: number;
  geometricFaceLegacyMaximumDifference: number;
  geometricPackedConsistencyMethod: string;
  geometricPackedConsistencyReliable: boolean;
  geometricPackedFaceMaximumError: number;
  geometricPackedFluidMaximumError: number;
  geometricPackedPressureOracleExecuted: boolean;
  geometricPackedPressureOracleCellCount: number;
  geometricPackedPressureOracleMaximumCells: number;
  geometricPackedPressureResidualL2: number;
  geometricPackedPressureResidualLInf: number;
  geometricPackedNegativeBoundaryMismatchCount: number;
  coarseFluidVolumeFractionMean: number;
  faceSampleCount: number;
  fullyOpenFaceCount: number;
  partiallyOpenFaceCount: number;
  fullyClosedFaceCount: number;
  meanFaceOpenFraction: number;
  minimumNonZeroFaceOpenFraction: number;
  maximumPartialFaceOpenFraction: number;
  smallFluidCellCount: number;
  apertureMinimumFluidFraction: number;
  warnings: string[];
}

export interface SolidVoxelizationResult {
  dimensions: readonly [number, number, number];
  packedField: Uint8Array;
  packedGeometry: Uint8Array;
  packedApertures: Uint8Array;
  metrics: SolidVoxelizationMetrics;
}

export const MAX_SOLID_VOXELS = 8_388_608;
export const MAX_SOLID_TRIANGLES = 250_000;
export const DEFAULT_MAX_CANDIDATE_TESTS = 80_000_000;
export const DEFAULT_MAX_GEOMETRIC_APERTURE_CANDIDATE_TESTS = 240_000_000;
export const MAX_GEOMETRIC_APERTURE_VOXELS = 8_388_608;
export const MAX_SOLID_SHELL_THICKNESS = 4;
export const MAX_SOLID_DISTANCE_BAND = 32;
export const MAX_SOLID_CLOSING_ITERATIONS = 2;
export const MAX_SOLID_MINIMUM_COMPONENT_VOXELS = 4_096;

const EPSILON = 1e-7;
const DISTANCE_METHOD: SolidDistanceMethod = 'euclidean-separable-edt';
const DISTANCE_INFINITY = Number.POSITIVE_INFINITY;

class SolidVoxelizationBudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SolidVoxelizationBudgetError';
  }
}

function finiteTuple3(value: readonly number[], label: string): [number, number, number] {
  if (value.length !== 3 || value.some((entry) => !Number.isFinite(entry))) {
    throw new Error(`${label} doit contenir trois nombres finis.`);
  }
  return [value[0], value[1], value[2]];
}

function sanitizeDimensions(value: readonly number[]): [number, number, number] {
  const tuple = finiteTuple3(value, 'dimensions');
  const dimensions = tuple.map((entry) => Math.max(4, Math.min(512, Math.round(entry)))) as [
    number,
    number,
    number,
  ];
  const count = dimensions[0] * dimensions[1] * dimensions[2];
  if (!Number.isSafeInteger(count) || count > MAX_SOLID_VOXELS) {
    throw new Error(
      `Grille solide trop volumineuse : ${count.toLocaleString('fr-FR')} voxels, `
      + `limite ${MAX_SOLID_VOXELS.toLocaleString('fr-FR')}.`,
    );
  }
  return dimensions;
}

function sanitizeRequest(request: SolidVoxelizationRequest) {
  if (!(request.triangles instanceof Float32Array)) {
    throw new Error('Le triangle soup doit être un Float32Array.');
  }
  if (request.triangles.length % 9 !== 0) {
    throw new Error('Le triangle soup doit contenir exactement neuf floats par triangle.');
  }
  const triangleCount = request.triangles.length / 9;
  if (triangleCount > MAX_SOLID_TRIANGLES) {
    throw new Error(
      `Trop de triangles pour la voxelisation CPU actuelle : ${triangleCount.toLocaleString('fr-FR')}, `
      + `limite ${MAX_SOLID_TRIANGLES.toLocaleString('fr-FR')}.`,
    );
  }

  const dimensions = sanitizeDimensions(request.dimensions);
  const worldMinimum = finiteTuple3(request.worldMinimum, 'worldMinimum');
  const worldMaximum = finiteTuple3(request.worldMaximum, 'worldMaximum');
  for (let axis = 0; axis < 3; axis += 1) {
    if (!(worldMaximum[axis] > worldMinimum[axis])) {
      throw new Error(`Le domaine solide doit avoir une étendue positive sur l’axe ${axis}.`);
    }
  }

  return {
    triangles: request.triangles,
    triangleCount,
    dimensions,
    worldMinimum,
    worldMaximum,
    fillMode: request.fillMode === 'closed' ? 'closed' as const : 'shell' as const,
    shellThickness: Math.max(
      0,
      Math.min(MAX_SOLID_SHELL_THICKNESS, Math.round(request.shellThickness)),
    ),
    closingIterations: Math.max(
      0,
      Math.min(
        MAX_SOLID_CLOSING_ITERATIONS,
        Math.round(request.closingIterations ?? 0),
      ),
    ),
    minimumComponentVoxels: Math.max(
      0,
      Math.min(
        MAX_SOLID_MINIMUM_COMPONENT_VOXELS,
        Math.round(request.minimumComponentVoxels ?? 0),
      ),
    ),
    distanceBand: Math.max(
      1,
      Math.min(MAX_SOLID_DISTANCE_BAND, Math.round(request.distanceBand)),
    ),
    faceApertureMode: request.faceApertureMode === 'geometric-supersampled'
      ? 'geometric-supersampled' as const
      : request.faceApertureMode === 'geometric-contour'
        ? 'geometric-contour' as const
        : request.faceApertureMode === 'geometric-cutcell'
          ? 'geometric-cutcell' as const
          : 'sdf' as const,
    faceApertureSupersample: request.faceApertureMode === 'geometric-supersampled'
      ? 2
      : request.faceApertureMode === 'geometric-contour'
        ? 8
        : 1,
    maxCandidateTests: Math.max(
      100_000,
      Math.round(request.maxCandidateTests ?? DEFAULT_MAX_CANDIDATE_TESTS),
    ),
    maxGeometricApertureCandidateTests: Math.max(
      100_000,
      Math.round(
        request.maxGeometricApertureCandidateTests
        ?? DEFAULT_MAX_GEOMETRIC_APERTURE_CANDIDATE_TESTS,
      ),
    ),
  };
}

function index3D(x: number, y: number, z: number, nx: number, ny: number): number {
  return x + y * nx + z * nx * ny;
}

function overlapOnAxis(
  axisX: number,
  axisY: number,
  axisZ: number,
  v0: readonly [number, number, number],
  v1: readonly [number, number, number],
  v2: readonly [number, number, number],
  halfX: number,
  halfY: number,
  halfZ: number,
): boolean {
  const axisLengthSquared = axisX * axisX + axisY * axisY + axisZ * axisZ;
  if (axisLengthSquared <= EPSILON) return true;
  const p0 = v0[0] * axisX + v0[1] * axisY + v0[2] * axisZ;
  const p1 = v1[0] * axisX + v1[1] * axisY + v1[2] * axisZ;
  const p2 = v2[0] * axisX + v2[1] * axisY + v2[2] * axisZ;
  const minimum = Math.min(p0, p1, p2);
  const maximum = Math.max(p0, p1, p2);
  const radius = halfX * Math.abs(axisX) + halfY * Math.abs(axisY) + halfZ * Math.abs(axisZ);
  return !(minimum > radius + EPSILON || maximum < -radius - EPSILON);
}

/**
 * Conservative triangle/AABB overlap test based on the separating-axis theorem.
 * Triangle coordinates and the box are expressed in collision-grid cell units.
 */
export function triangleIntersectsUnitVoxel(
  triangle: ArrayLike<number>,
  voxelX: number,
  voxelY: number,
  voxelZ: number,
): boolean {
  const centerX = voxelX + 0.5;
  const centerY = voxelY + 0.5;
  const centerZ = voxelZ + 0.5;
  const v0: [number, number, number] = [
    triangle[0] - centerX,
    triangle[1] - centerY,
    triangle[2] - centerZ,
  ];
  const v1: [number, number, number] = [
    triangle[3] - centerX,
    triangle[4] - centerY,
    triangle[5] - centerZ,
  ];
  const v2: [number, number, number] = [
    triangle[6] - centerX,
    triangle[7] - centerY,
    triangle[8] - centerZ,
  ];
  const half = 0.500001;

  const minimumX = Math.min(v0[0], v1[0], v2[0]);
  const maximumX = Math.max(v0[0], v1[0], v2[0]);
  if (minimumX > half || maximumX < -half) return false;
  const minimumY = Math.min(v0[1], v1[1], v2[1]);
  const maximumY = Math.max(v0[1], v1[1], v2[1]);
  if (minimumY > half || maximumY < -half) return false;
  const minimumZ = Math.min(v0[2], v1[2], v2[2]);
  const maximumZ = Math.max(v0[2], v1[2], v2[2]);
  if (minimumZ > half || maximumZ < -half) return false;

  const e0: [number, number, number] = [
    v1[0] - v0[0],
    v1[1] - v0[1],
    v1[2] - v0[2],
  ];
  const e1: [number, number, number] = [
    v2[0] - v1[0],
    v2[1] - v1[1],
    v2[2] - v1[2],
  ];
  const e2: [number, number, number] = [
    v0[0] - v2[0],
    v0[1] - v2[1],
    v0[2] - v2[2],
  ];
  const edges = [e0, e1, e2] as const;

  for (const edge of edges) {
    if (!overlapOnAxis(0, edge[2], -edge[1], v0, v1, v2, half, half, half)) return false;
    if (!overlapOnAxis(-edge[2], 0, edge[0], v0, v1, v2, half, half, half)) return false;
    if (!overlapOnAxis(edge[1], -edge[0], 0, v0, v1, v2, half, half, half)) return false;
  }

  const normalX = e0[1] * e1[2] - e0[2] * e1[1];
  const normalY = e0[2] * e1[0] - e0[0] * e1[2];
  const normalZ = e0[0] * e1[1] - e0[1] * e1[0];
  return overlapOnAxis(normalX, normalY, normalZ, v0, v1, v2, half, half, half);
}

function markSurfaceVoxels(
  triangles: Float32Array,
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
  maxCandidateTests: number,
): { surface: Uint8Array; candidateTests: number; boundaryContactVoxelCount: number } {
  const [nx, ny, nz] = dimensions;
  const surface = new Uint8Array(nx * ny * nz);
  const scaleX = nx / (worldMaximum[0] - worldMinimum[0]);
  const scaleY = ny / (worldMaximum[1] - worldMinimum[1]);
  const scaleZ = nz / (worldMaximum[2] - worldMinimum[2]);
  const triangle = new Float64Array(9);
  let candidateTests = 0;

  for (let triangleOffset = 0; triangleOffset < triangles.length; triangleOffset += 9) {
    let finite = true;
    for (let component = 0; component < 9; component += 3) {
      const x = (triangles[triangleOffset + component] - worldMinimum[0]) * scaleX;
      const y = (triangles[triangleOffset + component + 1] - worldMinimum[1]) * scaleY;
      const z = (triangles[triangleOffset + component + 2] - worldMinimum[2]) * scaleZ;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) finite = false;
      triangle[component] = x;
      triangle[component + 1] = y;
      triangle[component + 2] = z;
    }
    if (!finite) continue;

    const minX = Math.max(0, Math.floor(Math.min(triangle[0], triangle[3], triangle[6]) - EPSILON));
    const maxX = Math.min(nx - 1, Math.floor(Math.max(triangle[0], triangle[3], triangle[6]) + EPSILON));
    const minY = Math.max(0, Math.floor(Math.min(triangle[1], triangle[4], triangle[7]) - EPSILON));
    const maxY = Math.min(ny - 1, Math.floor(Math.max(triangle[1], triangle[4], triangle[7]) + EPSILON));
    const minZ = Math.max(0, Math.floor(Math.min(triangle[2], triangle[5], triangle[8]) - EPSILON));
    const maxZ = Math.min(nz - 1, Math.floor(Math.max(triangle[2], triangle[5], triangle[8]) + EPSILON));
    if (minX > maxX || minY > maxY || minZ > maxZ) continue;

    const candidateCount = (maxX - minX + 1) * (maxY - minY + 1) * (maxZ - minZ + 1);
    candidateTests += candidateCount;
    if (candidateTests > maxCandidateTests) {
      throw new SolidVoxelizationBudgetError(
        `Budget de voxelisation dépassé : plus de ${maxCandidateTests.toLocaleString('fr-FR')} tests triangle/voxel. `
        + 'Réduire la sélection, la résolution ou simplifier le modèle.',
      );
    }

    for (let z = minZ; z <= maxZ; z += 1) {
      for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          if (triangleIntersectsUnitVoxel(triangle, x, y, z)) {
            surface[index3D(x, y, z, nx, ny)] = 1;
          }
        }
      }
    }
  }

  let boundaryContactVoxelCount = 0;
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        if (
          surface[index3D(x, y, z, nx, ny)] !== 0
          && (x === 0 || x === nx - 1 || y === 0 || y === ny - 1 || z === 0 || z === nz - 1)
        ) {
          boundaryContactVoxelCount += 1;
        }
      }
    }
  }

  return { surface, candidateTests, boundaryContactVoxelCount };
}

function dilateSurface(
  source: Uint8Array,
  dimensions: readonly [number, number, number],
  iterations: number,
): Uint8Array {
  const [nx, ny, nz] = dimensions;
  let current = source;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const next = current.slice();
    for (let z = 0; z < nz; z += 1) {
      for (let y = 0; y < ny; y += 1) {
        for (let x = 0; x < nx; x += 1) {
          const currentIndex = index3D(x, y, z, nx, ny);
          if (current[currentIndex] === 0) continue;
          for (let offsetZ = -1; offsetZ <= 1; offsetZ += 1) {
            const neighborZ = z + offsetZ;
            if (neighborZ < 0 || neighborZ >= nz) continue;
            for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
              const neighborY = y + offsetY;
              if (neighborY < 0 || neighborY >= ny) continue;
              for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
                const neighborX = x + offsetX;
                if (neighborX < 0 || neighborX >= nx) continue;
                next[index3D(neighborX, neighborY, neighborZ, nx, ny)] = 1;
              }
            }
          }
        }
      }
    }
    current = next;
  }
  return current;
}

function erodeSurface(
  source: Uint8Array,
  dimensions: readonly [number, number, number],
  iterations: number,
): Uint8Array {
  const [nx, ny, nz] = dimensions;
  let current = source;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const next = new Uint8Array(current.length);
    for (let z = 0; z < nz; z += 1) {
      for (let y = 0; y < ny; y += 1) {
        for (let x = 0; x < nx; x += 1) {
          const currentIndex = index3D(x, y, z, nx, ny);
          if (current[currentIndex] === 0) continue;
          let keep = true;
          for (let offsetZ = -1; offsetZ <= 1 && keep; offsetZ += 1) {
            const neighborZ = z + offsetZ;
            if (neighborZ < 0 || neighborZ >= nz) {
              keep = false;
              break;
            }
            for (let offsetY = -1; offsetY <= 1 && keep; offsetY += 1) {
              const neighborY = y + offsetY;
              if (neighborY < 0 || neighborY >= ny) {
                keep = false;
                break;
              }
              for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
                const neighborX = x + offsetX;
                if (
                  neighborX < 0
                  || neighborX >= nx
                  || current[index3D(neighborX, neighborY, neighborZ, nx, ny)] === 0
                ) {
                  keep = false;
                  break;
                }
              }
            }
          }
          if (keep) next[currentIndex] = 1;
        }
      }
    }
    current = next;
  }
  return current;
}

function closeSurfaceGaps(
  source: Uint8Array,
  dimensions: readonly [number, number, number],
  iterations: number,
): { surface: Uint8Array; changedVoxelCount: number } {
  if (iterations <= 0) return { surface: source, changedVoxelCount: 0 };
  const closed = erodeSurface(
    dilateSurface(source, dimensions, iterations),
    dimensions,
    iterations,
  );
  let changedVoxelCount = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] !== closed[index]) changedVoxelCount += 1;
  }
  return { surface: closed, changedVoxelCount };
}

/**
 * Public deterministic helper used by regression tests and future geometry
 * preprocessing tools. The input is never mutated.
 */
export function closeBinarySolidSurface(
  source: Uint8Array,
  dimensionsValue: readonly [number, number, number],
  iterationsValue: number,
): { surface: Uint8Array; changedVoxelCount: number } {
  const dimensions = sanitizeDimensions(dimensionsValue);
  const voxelCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (!(source instanceof Uint8Array) || source.length !== voxelCount) {
    throw new Error(`La surface binaire doit contenir exactement ${voxelCount} voxels.`);
  }
  const iterations = Math.max(
    0,
    Math.min(MAX_SOLID_CLOSING_ITERATIONS, Math.round(iterationsValue)),
  );
  return closeSurfaceGaps(source.slice(), dimensions, iterations);
}

const NEIGHBORS_6: readonly [number, number, number][] = [
  [-1, 0, 0],
  [1, 0, 0],
  [0, -1, 0],
  [0, 1, 0],
  [0, 0, -1],
  [0, 0, 1],
];

const NEIGHBORS_26: readonly [number, number, number][] = (() => {
  const neighbors: [number, number, number][] = [];
  for (let z = -1; z <= 1; z += 1) {
    for (let y = -1; y <= 1; y += 1) {
      for (let x = -1; x <= 1; x += 1) {
        if (x !== 0 || y !== 0 || z !== 0) neighbors.push([x, y, z]);
      }
    }
  }
  return neighbors;
})();

interface ComponentAnalysis {
  componentCount: number;
  largestComponentVoxelCount: number;
  isolatedVoxelCount: number;
}

function analyzeComponents(
  mask: Uint8Array,
  dimensions: readonly [number, number, number],
  connectivity: 6 | 26,
): ComponentAnalysis {
  const [nx, ny, nz] = dimensions;
  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const neighbors = connectivity === 6 ? NEIGHBORS_6 : NEIGHBORS_26;
  let componentCount = 0;
  let largestComponentVoxelCount = 0;
  let isolatedVoxelCount = 0;
  const slice = nx * ny;

  for (let seed = 0; seed < mask.length; seed += 1) {
    if (mask[seed] === 0 || visited[seed] !== 0) continue;
    componentCount += 1;
    let queueStart = 0;
    let queueEnd = 0;
    queue[queueEnd++] = seed;
    visited[seed] = 1;
    while (queueStart < queueEnd) {
      const index = queue[queueStart++];
      const z = Math.floor(index / slice);
      const remainder = index - z * slice;
      const y = Math.floor(remainder / nx);
      const x = remainder - y * nx;
      for (const [offsetX, offsetY, offsetZ] of neighbors) {
        const neighborX = x + offsetX;
        const neighborY = y + offsetY;
        const neighborZ = z + offsetZ;
        if (
          neighborX < 0 || neighborX >= nx
          || neighborY < 0 || neighborY >= ny
          || neighborZ < 0 || neighborZ >= nz
        ) continue;
        const neighborIndex = index3D(neighborX, neighborY, neighborZ, nx, ny);
        if (mask[neighborIndex] === 0 || visited[neighborIndex] !== 0) continue;
        visited[neighborIndex] = 1;
        queue[queueEnd++] = neighborIndex;
      }
    }
    if (queueEnd === 1) isolatedVoxelCount += 1;
    largestComponentVoxelCount = Math.max(largestComponentVoxelCount, queueEnd);
  }

  return { componentCount, largestComponentVoxelCount, isolatedVoxelCount };
}

interface ComponentFilterResult extends ComponentAnalysis {
  sourceComponentCount: number;
  removedComponentCount: number;
  removedVoxelCount: number;
  occupancy: Uint8Array;
}

function filterSmallSolidComponents(
  source: Uint8Array,
  dimensions: readonly [number, number, number],
  minimumComponentVoxels: number,
): ComponentFilterResult {
  const [nx, ny, nz] = dimensions;
  const occupancy = source.slice();
  const visited = new Uint8Array(source.length);
  const queue = new Int32Array(source.length);
  const slice = nx * ny;
  let sourceComponentCount = 0;
  let componentCount = 0;
  let largestComponentVoxelCount = 0;
  let removedComponentCount = 0;
  let removedVoxelCount = 0;
  let isolatedVoxelCount = 0;

  for (let seed = 0; seed < source.length; seed += 1) {
    if (source[seed] === 0 || visited[seed] !== 0) continue;
    sourceComponentCount += 1;
    let queueStart = 0;
    let queueEnd = 0;
    queue[queueEnd++] = seed;
    visited[seed] = 1;
    while (queueStart < queueEnd) {
      const index = queue[queueStart++];
      const z = Math.floor(index / slice);
      const remainder = index - z * slice;
      const y = Math.floor(remainder / nx);
      const x = remainder - y * nx;
      for (const [offsetX, offsetY, offsetZ] of NEIGHBORS_6) {
        const neighborX = x + offsetX;
        const neighborY = y + offsetY;
        const neighborZ = z + offsetZ;
        if (
          neighborX < 0 || neighborX >= nx
          || neighborY < 0 || neighborY >= ny
          || neighborZ < 0 || neighborZ >= nz
        ) continue;
        const neighborIndex = index3D(neighborX, neighborY, neighborZ, nx, ny);
        if (source[neighborIndex] === 0 || visited[neighborIndex] !== 0) continue;
        visited[neighborIndex] = 1;
        queue[queueEnd++] = neighborIndex;
      }
    }

    if (queueEnd < minimumComponentVoxels) {
      removedComponentCount += 1;
      removedVoxelCount += queueEnd;
      for (let index = 0; index < queueEnd; index += 1) occupancy[queue[index]] = 0;
      continue;
    }

    componentCount += 1;
    if (queueEnd === 1) isolatedVoxelCount += 1;
    largestComponentVoxelCount = Math.max(largestComponentVoxelCount, queueEnd);
  }

  return {
    sourceComponentCount,
    componentCount,
    largestComponentVoxelCount,
    isolatedVoxelCount,
    removedComponentCount,
    removedVoxelCount,
    occupancy,
  };
}

function floodExterior(
  surface: Uint8Array,
  dimensions: readonly [number, number, number],
): Uint8Array {
  const [nx, ny, nz] = dimensions;
  const voxelCount = nx * ny * nz;
  const exterior = new Uint8Array(voxelCount);
  const queue = new Int32Array(voxelCount);
  let queueStart = 0;
  let queueEnd = 0;

  const enqueue = (x: number, y: number, z: number) => {
    const index = index3D(x, y, z, nx, ny);
    if (surface[index] !== 0 || exterior[index] !== 0) return;
    exterior[index] = 1;
    queue[queueEnd] = index;
    queueEnd += 1;
  };

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      enqueue(0, y, z);
      enqueue(nx - 1, y, z);
    }
  }
  for (let z = 0; z < nz; z += 1) {
    for (let x = 0; x < nx; x += 1) {
      enqueue(x, 0, z);
      enqueue(x, ny - 1, z);
    }
  }
  for (let y = 0; y < ny; y += 1) {
    for (let x = 0; x < nx; x += 1) {
      enqueue(x, y, 0);
      enqueue(x, y, nz - 1);
    }
  }

  const slice = nx * ny;
  while (queueStart < queueEnd) {
    const index = queue[queueStart];
    queueStart += 1;
    const z = Math.floor(index / slice);
    const remainder = index - z * slice;
    const y = Math.floor(remainder / nx);
    const x = remainder - y * nx;
    if (x > 0) enqueue(x - 1, y, z);
    if (x + 1 < nx) enqueue(x + 1, y, z);
    if (y > 0) enqueue(x, y - 1, z);
    if (y + 1 < ny) enqueue(x, y + 1, z);
    if (z > 0) enqueue(x, y, z - 1);
    if (z + 1 < nz) enqueue(x, y, z + 1);
  }

  return exterior;
}

function buildOccupancy(
  surface: Uint8Array,
  dimensions: readonly [number, number, number],
  fillMode: SolidFillMode,
): { occupancy: Uint8Array; interiorVoxelCount: number; exteriorVoxelCount: number } {
  const occupancy = surface.slice();
  if (fillMode !== 'closed') {
    return {
      occupancy,
      interiorVoxelCount: 0,
      exteriorVoxelCount: occupancy.length - occupancy.reduce((sum, value) => sum + value, 0),
    };
  }

  const exterior = floodExterior(surface, dimensions);
  let interiorVoxelCount = 0;
  let exteriorVoxelCount = 0;
  for (let index = 0; index < occupancy.length; index += 1) {
    if (surface[index] !== 0) continue;
    if (exterior[index] !== 0) {
      exteriorVoxelCount += 1;
    } else {
      occupancy[index] = 1;
      interiorVoxelCount += 1;
    }
  }
  return { occupancy, interiorVoxelCount, exteriorVoxelCount };
}


interface GeometricApertureOccupancy {
  occupancy: Uint8Array;
  dimensions: readonly [number, number, number];
  candidateTests: number;
  voxelCount: number;
}

function buildGeometricApertureOccupancy(
  sanitized: ReturnType<typeof sanitizeRequest>,
): GeometricApertureOccupancy {
  const supersample = sanitized.faceApertureSupersample;
  const dimensions = sanitized.dimensions.map(
    (value) => value * supersample,
  ) as [number, number, number];
  const voxelCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (!Number.isSafeInteger(voxelCount) || voxelCount > MAX_GEOMETRIC_APERTURE_VOXELS) {
    throw new SolidVoxelizationBudgetError(
      `Le mode d’apertures géométriques ${supersample}× demande `
      + `${voxelCount.toLocaleString('fr-FR')} voxels, limite `
      + `${MAX_GEOMETRIC_APERTURE_VOXELS.toLocaleString('fr-FR')}.`,
    );
  }

  const marked = markSurfaceVoxels(
    sanitized.triangles,
    dimensions,
    sanitized.worldMinimum,
    sanitized.worldMaximum,
    sanitized.maxGeometricApertureCandidateTests,
  );
  const shellThickness = Math.min(
    MAX_SOLID_SHELL_THICKNESS * supersample,
    sanitized.shellThickness * supersample,
  );
  const thickened = shellThickness > 0
    ? dilateSurface(marked.surface, dimensions, shellThickness)
    : marked.surface;
  const closingIterations = Math.min(
    MAX_SOLID_CLOSING_ITERATIONS * supersample,
    sanitized.closingIterations * supersample,
  );
  const closed = closeSurfaceGaps(thickened, dimensions, closingIterations);
  const occupancyResult = buildOccupancy(closed.surface, dimensions, sanitized.fillMode);
  const minimumComponentVoxels = Math.min(
    MAX_SOLID_MINIMUM_COMPONENT_VOXELS * supersample ** 3,
    sanitized.minimumComponentVoxels * supersample ** 3,
  );
  const occupancy = minimumComponentVoxels > 1
    ? filterSmallSolidComponents(
        occupancyResult.occupancy,
        dimensions,
        minimumComponentVoxels,
      ).occupancy
    : occupancyResult.occupancy;
  return {
    occupancy,
    dimensions,
    candidateTests: marked.candidateTests,
    voxelCount,
  };
}

export interface SolidDistanceGeometry {
  boundary: Uint8Array;
  signedDistance: Float32Array;
  normals: Float32Array;
  normalValidity: Uint8Array;
  cellSize: readonly [number, number, number];
  minimumCellSize: number;
  distanceBandWorld: number;
  interfaceHalfDiagonal: number;
  boundaryVoxelCount: number;
  normalVoxelCount: number;
}

function buildBoundary(
  occupancy: Uint8Array,
  dimensions: readonly [number, number, number],
): { boundary: Uint8Array; boundaryVoxelCount: number } {
  const [nx, ny, nz] = dimensions;
  const boundary = new Uint8Array(occupancy.length);
  const slice = nx * ny;
  let boundaryVoxelCount = 0;

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = index3D(x, y, z, nx, ny);
        const value = occupancy[index];
        let isBoundary = false;
        if (x > 0 && occupancy[index - 1] !== value) isBoundary = true;
        else if (x + 1 < nx && occupancy[index + 1] !== value) isBoundary = true;
        else if (y > 0 && occupancy[index - nx] !== value) isBoundary = true;
        else if (y + 1 < ny && occupancy[index + nx] !== value) isBoundary = true;
        else if (z > 0 && occupancy[index - slice] !== value) isBoundary = true;
        else if (z + 1 < nz && occupancy[index + slice] !== value) isBoundary = true;
        else if (
          value !== 0
          && (x === 0 || x === nx - 1 || y === 0 || y === ny - 1 || z === 0 || z === nz - 1)
        ) isBoundary = true;
        if (!isBoundary) continue;
        boundary[index] = 1;
        boundaryVoxelCount += 1;
      }
    }
  }

  return { boundary, boundaryVoxelCount };
}

/**
 * Exact one-dimensional squared Euclidean distance transform of sampled sites.
 * This is the lower-envelope algorithm of Felzenszwalb and Huttenlocher, with
 * an axis-specific physical spacing term.
 */
function distanceTransform1D(
  source: Float64Array,
  target: Float64Array,
  count: number,
  spacing: number,
  sites: Int32Array,
  intersections: Float64Array,
): void {
  const spacingSquared = spacing * spacing;
  let firstSite = -1;
  for (let q = 0; q < count; q += 1) {
    if (Number.isFinite(source[q])) {
      firstSite = q;
      break;
    }
  }
  if (firstSite < 0) {
    target.fill(DISTANCE_INFINITY, 0, count);
    return;
  }

  let envelopeSize = 0;
  sites[0] = firstSite;
  intersections[0] = Number.NEGATIVE_INFINITY;
  intersections[1] = Number.POSITIVE_INFINITY;

  for (let q = firstSite + 1; q < count; q += 1) {
    if (!Number.isFinite(source[q])) continue;
    let separation = Number.POSITIVE_INFINITY;
    while (envelopeSize >= 0) {
      const p = sites[envelopeSize];
      const numerator = source[q] + q * q * spacingSquared
        - source[p] - p * p * spacingSquared;
      separation = numerator / (2 * (q - p) * spacingSquared);
      if (separation > intersections[envelopeSize]) break;
      envelopeSize -= 1;
    }
    envelopeSize += 1;
    sites[envelopeSize] = q;
    intersections[envelopeSize] = envelopeSize === 0
      ? Number.NEGATIVE_INFINITY
      : separation;
    intersections[envelopeSize + 1] = Number.POSITIVE_INFINITY;
  }

  let envelopeIndex = 0;
  for (let q = 0; q < count; q += 1) {
    while (intersections[envelopeIndex + 1] < q) envelopeIndex += 1;
    const p = sites[envelopeIndex];
    const delta = q - p;
    target[q] = delta * delta * spacingSquared + source[p];
  }
}

function exactSquaredEuclideanDistance(
  boundary: Uint8Array,
  dimensions: readonly [number, number, number],
  cellSize: readonly [number, number, number],
): Float64Array {
  const [nx, ny, nz] = dimensions;
  const distanceSquared = new Float64Array(boundary.length);
  for (let index = 0; index < boundary.length; index += 1) {
    distanceSquared[index] = boundary[index] !== 0 ? 0 : DISTANCE_INFINITY;
  }

  const maximumLineLength = Math.max(nx, ny, nz);
  const source = new Float64Array(maximumLineLength);
  const target = new Float64Array(maximumLineLength);
  const sites = new Int32Array(maximumLineLength);
  const intersections = new Float64Array(maximumLineLength + 1);
  const slice = nx * ny;

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      const lineStart = y * nx + z * slice;
      for (let x = 0; x < nx; x += 1) source[x] = distanceSquared[lineStart + x];
      distanceTransform1D(source, target, nx, cellSize[0], sites, intersections);
      for (let x = 0; x < nx; x += 1) distanceSquared[lineStart + x] = target[x];
    }
  }

  for (let z = 0; z < nz; z += 1) {
    for (let x = 0; x < nx; x += 1) {
      for (let y = 0; y < ny; y += 1) source[y] = distanceSquared[index3D(x, y, z, nx, ny)];
      distanceTransform1D(source, target, ny, cellSize[1], sites, intersections);
      for (let y = 0; y < ny; y += 1) distanceSquared[index3D(x, y, z, nx, ny)] = target[y];
    }
  }

  for (let y = 0; y < ny; y += 1) {
    for (let x = 0; x < nx; x += 1) {
      for (let z = 0; z < nz; z += 1) source[z] = distanceSquared[index3D(x, y, z, nx, ny)];
      distanceTransform1D(source, target, nz, cellSize[2], sites, intersections);
      for (let z = 0; z < nz; z += 1) distanceSquared[index3D(x, y, z, nx, ny)] = target[z];
    }
  }

  return distanceSquared;
}

function derivative(
  field: Float32Array,
  index: number,
  previousIndex: number,
  nextIndex: number,
  hasPrevious: boolean,
  hasNext: boolean,
  spacing: number,
): number {
  if (hasPrevious && hasNext) return (field[nextIndex] - field[previousIndex]) / (2 * spacing);
  if (hasNext) return (field[nextIndex] - field[index]) / spacing;
  if (hasPrevious) return (field[index] - field[previousIndex]) / spacing;
  return 0;
}

/**
 * Builds an anisotropic, world-space signed Euclidean distance field and its
 * outward gradient normals from a binary occupancy grid.
 */
export function createSolidDistanceGeometry(
  occupancy: Uint8Array,
  dimensionsValue: readonly [number, number, number],
  worldMinimumValue: readonly [number, number, number],
  worldMaximumValue: readonly [number, number, number],
  distanceBandValue: number,
): SolidDistanceGeometry {
  const dimensions = sanitizeDimensions(dimensionsValue);
  const worldMinimum = finiteTuple3(worldMinimumValue, 'worldMinimum');
  const worldMaximum = finiteTuple3(worldMaximumValue, 'worldMaximum');
  const [nx, ny, nz] = dimensions;
  const voxelCount = nx * ny * nz;
  if (!(occupancy instanceof Uint8Array) || occupancy.length !== voxelCount) {
    throw new Error(`L’occupation solide doit contenir exactement ${voxelCount} voxels.`);
  }
  const cellSize: [number, number, number] = [
    (worldMaximum[0] - worldMinimum[0]) / nx,
    (worldMaximum[1] - worldMinimum[1]) / ny,
    (worldMaximum[2] - worldMinimum[2]) / nz,
  ];
  if (cellSize.some((value) => !(value > 0) || !Number.isFinite(value))) {
    throw new Error('La métrique du domaine solide est invalide.');
  }
  const minimumCellSize = Math.min(...cellSize);
  const distanceBand = Math.max(1, Math.min(MAX_SOLID_DISTANCE_BAND, Math.round(distanceBandValue)));
  const distanceBandWorld = distanceBand * minimumCellSize;
  const interfaceHalfDiagonal = 0.5 * Math.hypot(...cellSize);
  const { boundary, boundaryVoxelCount } = buildBoundary(occupancy, dimensions);
  const squaredDistance = exactSquaredEuclideanDistance(boundary, dimensions, cellSize);
  const signedDistance = new Float32Array(voxelCount);

  for (let index = 0; index < voxelCount; index += 1) {
    const rawDistance = Number.isFinite(squaredDistance[index])
      ? Math.sqrt(Math.max(0, squaredDistance[index])) + 0.5 * minimumCellSize
      : distanceBandWorld;
    const clampedDistance = Math.min(distanceBandWorld, rawDistance);
    signedDistance[index] = occupancy[index] !== 0 ? -clampedDistance : clampedDistance;
  }

  const normals = new Float32Array(voxelCount * 3);
  const normalValidity = new Uint8Array(voxelCount);
  const slice = nx * ny;
  let normalVoxelCount = 0;
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const index = index3D(x, y, z, nx, ny);
        if (Math.abs(signedDistance[index]) >= distanceBandWorld - EPSILON) continue;
        const gradientX = derivative(
          signedDistance,
          index,
          index - 1,
          index + 1,
          x > 0,
          x + 1 < nx,
          cellSize[0],
        );
        const gradientY = derivative(
          signedDistance,
          index,
          index - nx,
          index + nx,
          y > 0,
          y + 1 < ny,
          cellSize[1],
        );
        const gradientZ = derivative(
          signedDistance,
          index,
          index - slice,
          index + slice,
          z > 0,
          z + 1 < nz,
          cellSize[2],
        );
        const length = Math.hypot(gradientX, gradientY, gradientZ);
        if (!(length > 1e-6) || !Number.isFinite(length)) continue;
        const normalOffset = index * 3;
        normals[normalOffset] = gradientX / length;
        normals[normalOffset + 1] = gradientY / length;
        normals[normalOffset + 2] = gradientZ / length;
        normalValidity[index] = 255;
        normalVoxelCount += 1;
      }
    }
  }

  return {
    boundary,
    signedDistance,
    normals,
    normalValidity,
    cellSize,
    minimumCellSize,
    distanceBandWorld,
    interfaceHalfDiagonal,
    boundaryVoxelCount,
    normalVoxelCount,
  };
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function packField(
  occupancy: Uint8Array,
  surface: Uint8Array,
  geometry: SolidDistanceGeometry,
): Uint8Array {
  const packed = new Uint8Array(occupancy.length * 4);
  for (let index = 0; index < occupancy.length; index += 1) {
    const packedOffset = index * 4;
    const signedDistance = geometry.signedDistance[index];
    const encodedDistance = Math.round(
      clampUnit(0.5 + signedDistance / (2 * geometry.distanceBandWorld)) * 255,
    );
    const solidFraction = clampUnit(
      0.5 - signedDistance / (2 * geometry.interfaceHalfDiagonal),
    );
    packed[packedOffset] = occupancy[index] !== 0 ? 255 : 0;
    packed[packedOffset + 1] = surface[index] !== 0 || geometry.boundary[index] !== 0 ? 255 : 0;
    packed[packedOffset + 2] = encodedDistance;
    packed[packedOffset + 3] = Math.round(solidFraction * 255);
  }
  return packed;
}

function packGeometry(geometry: SolidDistanceGeometry): Uint8Array {
  const packed = new Uint8Array(geometry.normalValidity.length * 4);
  for (let index = 0; index < geometry.normalValidity.length; index += 1) {
    const packedOffset = index * 4;
    const normalOffset = index * 3;
    packed[packedOffset] = Math.round(clampUnit(geometry.normals[normalOffset] * 0.5 + 0.5) * 255);
    packed[packedOffset + 1] = Math.round(clampUnit(geometry.normals[normalOffset + 1] * 0.5 + 0.5) * 255);
    packed[packedOffset + 2] = Math.round(clampUnit(geometry.normals[normalOffset + 2] * 0.5 + 0.5) * 255);
    packed[packedOffset + 3] = geometry.normalValidity[index];
  }
  return packed;
}

export function createEmptySolidField(
  dimensions: readonly [number, number, number],
): Uint8Array {
  const [nx, ny, nz] = sanitizeDimensions(dimensions);
  const packed = new Uint8Array(nx * ny * nz * 4);
  for (let index = 0; index < nx * ny * nz; index += 1) {
    packed[index * 4 + 2] = 255;
    packed[index * 4 + 3] = 0;
  }
  return packed;
}

export function createEmptySolidGeometryField(
  dimensions: readonly [number, number, number],
): Uint8Array {
  const [nx, ny, nz] = sanitizeDimensions(dimensions);
  const packed = new Uint8Array(nx * ny * nz * 4);
  for (let index = 0; index < nx * ny * nz; index += 1) {
    packed[index * 4] = 128;
    packed[index * 4 + 1] = 128;
    packed[index * 4 + 2] = 128;
    packed[index * 4 + 3] = 0;
  }
  return packed;
}

export function voxelizeTriangleSoup(request: SolidVoxelizationRequest): SolidVoxelizationResult {
  const sanitized = sanitizeRequest(request);
  const warnings: string[] = [];
  const marked = markSurfaceVoxels(
    sanitized.triangles,
    sanitized.dimensions,
    sanitized.worldMinimum,
    sanitized.worldMaximum,
    sanitized.maxCandidateTests,
  );
  const thickenedSurface = sanitized.shellThickness > 0
    ? dilateSurface(marked.surface, sanitized.dimensions, sanitized.shellThickness)
    : marked.surface;
  const closedSurface = closeSurfaceGaps(
    thickenedSurface,
    sanitized.dimensions,
    sanitized.closingIterations,
  );
  let surface = closedSurface.surface;
  const surfaceVoxelCount = surface.reduce((sum, value) => sum + value, 0);
  const occupancyResult = buildOccupancy(surface, sanitized.dimensions, sanitized.fillMode);
  const componentFilter = filterSmallSolidComponents(
    occupancyResult.occupancy,
    sanitized.dimensions,
    sanitized.minimumComponentVoxels,
  );
  const occupancy = componentFilter.occupancy;
  if (componentFilter.removedVoxelCount > 0) {
    surface = surface.slice();
    for (let index = 0; index < surface.length; index += 1) {
      if (occupancy[index] === 0) surface[index] = 0;
    }
  }
  const finalSurfaceVoxelCount = surface.reduce((sum, value) => sum + value, 0);
  const solidVoxelCount = occupancy.reduce((sum, value) => sum + value, 0);
  let interiorVoxelCount = 0;
  const interiorMask = new Uint8Array(occupancy.length);
  for (let index = 0; index < occupancy.length; index += 1) {
    if (occupancy[index] !== 0 && surface[index] === 0) {
      interiorMask[index] = 1;
      interiorVoxelCount += 1;
    }
  }
  const exteriorVoxelCount = occupancy.length - solidVoxelCount;
  const surfaceComponents = analyzeComponents(surface, sanitized.dimensions, 26);
  const interiorComponents = analyzeComponents(interiorMask, sanitized.dimensions, 6);
  const distanceGeometry = createSolidDistanceGeometry(
    occupancy,
    sanitized.dimensions,
    sanitized.worldMinimum,
    sanitized.worldMaximum,
    sanitized.distanceBand,
  );
  let faceApertureCandidateTests = 0;
  let faceApertureVoxelCount = sanitized.dimensions[0]
    * sanitized.dimensions[1]
    * sanitized.dimensions[2];
  let contourWarnings: string[] = [];
  let faceApertureFallbackApplied = false;
  let faceApertureFallbackReason: string | null = null;
  let geometricCellVolumeMethod = 'sdf-interface-linear-v1';
  let geometricCellVolumeReliable = false;
  let geometricCellVolumeTriangleCellTests = 0;
  let geometricCellVolumePartialCellCount = 0;
  let geometricCellVolumeInconsistentCellCount = 0;
  let geometricCellVolumeClampedCellCount = 0;
  let geometricCellVolumeMeanAxisSpread = 0;
  let geometricCellVolumeMaximumAxisSpread = 0;
  let geometricCellVolumeRelativeError: number | null = null;
  let geometricCellVolumeOrientationFlipped = false;
  let geometricFaceFractionMethod = 'sdf-face-center-v1';
  let geometricFacePolygonBooleanMethod = 'none';
  let geometricFaceBooleanSegmentPairTests = 0;
  let geometricFaceCoplanarOverlapFaceCount = 0;
  let geometricFaceCoplanarUnionAreaSaved = 0;
  let geometricFaceContourCoplanarOverlapArea = 0;
  let geometricFaceLegacyDifferenceFaceCount = 0;
  let geometricFaceLegacyMaximumDifference = 0;
  let geometricPackedConsistencyMethod = 'none';
  let geometricPackedConsistencyReliable = false;
  let geometricPackedFaceMaximumError = 0;
  let geometricPackedFluidMaximumError = 0;
  let geometricPackedPressureOracleExecuted = false;
  let geometricPackedPressureOracleCellCount = 0;
  let geometricPackedPressureOracleMaximumCells = 0;
  let geometricPackedPressureResidualL2 = 0;
  let geometricPackedPressureResidualLInf = 0;
  let geometricPackedNegativeBoundaryMismatchCount = 0;
  let apertureField;
  if (sanitized.faceApertureMode === 'geometric-supersampled') {
    const geometric = buildGeometricApertureOccupancy(sanitized);
    faceApertureCandidateTests = geometric.candidateTests;
    faceApertureVoxelCount = geometric.voxelCount;
    apertureField = buildGeometricSupersampledFaceApertureField({
      occupancy: geometric.occupancy,
      highResolutionDimensions: geometric.dimensions,
      coarseDimensions: sanitized.dimensions,
      supersample: sanitized.faceApertureSupersample,
      minimumFluidFraction: 0.1,
    });
  } else if (sanitized.faceApertureMode === 'geometric-cutcell') {
    const budgetPerStage = Math.max(
      100_000,
      Math.floor(sanitized.maxGeometricApertureCandidateTests / 2),
    );
    const cutCell = buildGeometricCutCellFractionField({
      triangles: sanitized.triangles,
      dimensions: sanitized.dimensions,
      worldMinimum: sanitized.worldMinimum,
      worldMaximum: sanitized.worldMaximum,
      maximumTrianglePlaneTests: budgetPerStage,
      maximumTriangleCellTests: budgetPerStage,
      axisConsistencyTolerance: 0.02,
    });
    faceApertureCandidateTests = cutCell.metrics.faceMetrics.totalTrianglePlaneTests
      + cutCell.metrics.triangleCellTests;
    faceApertureVoxelCount = cutCell.metrics.faceMetrics.totalFaceCount;
    geometricCellVolumeMethod = cutCell.metrics.method;
    geometricCellVolumeReliable = cutCell.metrics.reliable;
    geometricCellVolumeTriangleCellTests = cutCell.metrics.triangleCellTests;
    geometricCellVolumePartialCellCount = cutCell.metrics.partiallyFilledCellCount;
    geometricCellVolumeInconsistentCellCount = cutCell.metrics.inconsistentCellCount;
    geometricCellVolumeClampedCellCount = cutCell.metrics.clampedCellCount;
    geometricCellVolumeMeanAxisSpread = cutCell.metrics.meanAxisSpread;
    geometricCellVolumeMaximumAxisSpread = cutCell.metrics.maximumAxisSpread;
    geometricCellVolumeRelativeError = cutCell.metrics.globalVolumeRelativeError;
    geometricCellVolumeOrientationFlipped = cutCell.metrics.orientationFlipped;
    geometricFaceFractionMethod = cutCell.metrics.faceMetrics.method;
    geometricFacePolygonBooleanMethod = cutCell.metrics.faceMetrics.polygonBooleanAreaMethod;
    geometricFaceBooleanSegmentPairTests =
      cutCell.metrics.faceMetrics.totalPolygonBooleanSegmentPairTests;
    geometricFaceCoplanarOverlapFaceCount =
      cutCell.metrics.faceMetrics.coplanarOverlapFaceCount;
    geometricFaceCoplanarUnionAreaSaved =
      cutCell.metrics.faceMetrics.coplanarUnionAreaSaved;
    geometricFaceContourCoplanarOverlapArea =
      cutCell.metrics.faceMetrics.contourCoplanarOverlapArea;
    geometricFaceLegacyDifferenceFaceCount =
      cutCell.metrics.faceMetrics.legacyBooleanDifferenceFaceCount;
    geometricFaceLegacyMaximumDifference =
      cutCell.metrics.faceMetrics.maximumLegacyBooleanAbsoluteDifference;
    geometricPackedConsistencyMethod = cutCell.metrics.packedConsistency.method;
    geometricPackedConsistencyReliable = cutCell.metrics.packedConsistency.reliable;
    geometricPackedFaceMaximumError =
      cutCell.metrics.packedConsistency.faceQuantization.maximumAbsoluteError;
    geometricPackedFluidMaximumError =
      cutCell.metrics.packedConsistency.fluidFractionQuantization.maximumAbsoluteError;
    geometricPackedPressureOracleExecuted =
      cutCell.metrics.packedConsistency.pressureOracleExecuted;
    geometricPackedPressureOracleCellCount =
      cutCell.metrics.packedConsistency.pressureOracleCellCount;
    geometricPackedPressureOracleMaximumCells =
      cutCell.metrics.packedConsistency.maximumPressureOracleCells;
    geometricPackedPressureResidualL2 =
      cutCell.metrics.packedConsistency.packedOperatorResidual.l2;
    geometricPackedPressureResidualLInf =
      cutCell.metrics.packedConsistency.packedOperatorResidual.lInf;
    geometricPackedNegativeBoundaryMismatchCount =
      cutCell.metrics.packedConsistency.negativeDomainBoundaryFaceMismatchCount;
    contourWarnings = cutCell.metrics.warnings.slice();
    contourWarnings.unshift(
      `Cut-cells cohérentes : ${cutCell.metrics.partiallyFilledCellCount.toLocaleString('fr-FR')} cellule(s) partielle(s), `
      + `${cutCell.metrics.inconsistentCellCount.toLocaleString('fr-FR')} incohérence(s) axiale(s), `
      + `écart maximal ${(cutCell.metrics.maximumAxisSpread * 100).toFixed(2)} %.`,
    );
    if (cutCell.metrics.reliable) {
      apertureField = buildGeometricCutCellSharedFaceApertureField({
        openX: cutCell.openX,
        openY: cutCell.openY,
        openZ: cutCell.openZ,
        fluidFractions: cutCell.fluidFractions,
        dimensions: sanitized.dimensions,
        minimumFluidFraction: 0.1,
      });
    } else {
      faceApertureFallbackApplied = true;
      faceApertureFallbackReason = [
        !cutCell.metrics.faceMetrics.reliableClosedManifoldReference
          ? 'contours de faces ouverts ou non-manifold'
          : null,
        cutCell.metrics.orientationSign === 0
          ? 'orientation volumique indéterminée'
          : null,
        cutCell.metrics.inconsistentCellCount > 0
          ? `${cutCell.metrics.inconsistentCellCount} cellule(s) incohérente(s)`
          : null,
        cutCell.metrics.clampedCellCount > 0
          ? `${cutCell.metrics.clampedCellCount} cellule(s) clampée(s)`
          : null,
        cutCell.metrics.globalVolumeRelativeError !== null
          && cutCell.metrics.globalVolumeRelativeError > 0.03
          ? `écart de volume global ${(cutCell.metrics.globalVolumeRelativeError * 100).toFixed(2)} %`
          : null,
      ].filter(Boolean).join(' · ') || 'champ cut-cell cohérent non fiable';
      contourWarnings.push(
        `Fallback automatique vers les apertures SDF : ${faceApertureFallbackReason}.`,
      );
      apertureField = buildSharedSdfFaceApertureField(
        distanceGeometry.signedDistance,
        sanitized.dimensions,
        distanceGeometry.cellSize,
        distanceGeometry.interfaceHalfDiagonal,
        0.1,
      );
    }
  } else if (sanitized.faceApertureMode === 'geometric-contour') {
    const contour = buildGeometricContourFaceFractions({
      triangles: sanitized.triangles,
      dimensions: sanitized.dimensions,
      worldMinimum: sanitized.worldMinimum,
      worldMaximum: sanitized.worldMaximum,
      scanlineSamples: sanitized.faceApertureSupersample,
      maxCandidateTests: sanitized.maxGeometricApertureCandidateTests,
    });
    faceApertureCandidateTests = contour.metrics.candidateTests;
    faceApertureVoxelCount = contour.metrics.faceCount;
    contourWarnings = contour.metrics.warnings.slice();
    contourWarnings.unshift(
      `Contours géométriques : ${contour.metrics.closedLoopComponentCount.toLocaleString('fr-FR')} boucle(s) fermée(s), `
      + `${contour.metrics.openChainComponentCount.toLocaleString('fr-FR')} chaîne(s) ouverte(s), `
      + `${contour.metrics.nonManifoldNodeCount.toLocaleString('fr-FR')} nœud(s) non-manifold.`,
    );
    if (contour.metrics.reliable) {
      apertureField = buildGeometricContourSharedFaceApertureField({
        openX: contour.openX,
        openY: contour.openY,
        openZ: contour.openZ,
        dimensions: sanitized.dimensions,
        signedDistance: distanceGeometry.signedDistance,
        interfaceHalfDiagonal: distanceGeometry.interfaceHalfDiagonal,
        minimumFluidFraction: 0.1,
        scanlineSamples: contour.metrics.scanlineSamples,
      });
    } else {
      faceApertureFallbackApplied = true;
      faceApertureFallbackReason = [
        contour.metrics.openChainComponentCount > 0
          ? `${contour.metrics.openChainComponentCount} chaîne(s) ouverte(s)`
          : null,
        contour.metrics.nonManifoldNodeCount > 0
          ? `${contour.metrics.nonManifoldNodeCount} nœud(s) non-manifold`
          : null,
        contour.metrics.oddScanlineCount > 0
          ? `${contour.metrics.oddScanlineCount} scanline(s) impaire(s)`
          : null,
        contour.metrics.skippedTriangleCount > 0
          ? `${contour.metrics.skippedTriangleCount} triangle(s) non fini(s)`
          : null,
      ].filter(Boolean).join(' · ') || 'référence contour non fiable';
      contourWarnings.push(
        `Fallback automatique vers les apertures SDF : ${faceApertureFallbackReason}.`,
      );
      apertureField = buildSharedSdfFaceApertureField(
        distanceGeometry.signedDistance,
        sanitized.dimensions,
        distanceGeometry.cellSize,
        distanceGeometry.interfaceHalfDiagonal,
        0.1,
      );
    }
  } else {
    apertureField = buildSharedSdfFaceApertureField(
      distanceGeometry.signedDistance,
      sanitized.dimensions,
      distanceGeometry.cellSize,
      distanceGeometry.interfaceHalfDiagonal,
      0.1,
    );
  }
  const apertureSummary = apertureField.summary;

  if (sanitized.triangleCount === 0) warnings.push('Aucun triangle fourni : champ solide vide.');
  if (sanitized.faceApertureMode === 'geometric-supersampled') {
    warnings.push(
      `Apertures géométriques expérimentales ${sanitized.faceApertureSupersample}× : `
      + `${faceApertureVoxelCount.toLocaleString('fr-FR')} sous-voxels et `
      + `${faceApertureCandidateTests.toLocaleString('fr-FR')} tests candidats.`,
    );
    if (faceApertureVoxelCount > 4_000_000) {
      warnings.push(
        'Le champ géométrique supersamplé dépasse quatre millions de sous-voxels ; '
        + 'le coût CPU et mémoire peut devenir élevé.',
      );
    }
  } else if (sanitized.faceApertureMode === 'geometric-cutcell') {
    warnings.push(
      `Cut-cells géométriques cohérentes : ${faceApertureVoxelCount.toLocaleString('fr-FR')} faces partagées, `
      + `${geometricCellVolumeTriangleCellTests.toLocaleString('fr-FR')} tests triangle/cellule et `
      + `${geometricCellVolumePartialCellCount.toLocaleString('fr-FR')} cellule(s) partielle(s).`,
    );
    warnings.push(...contourWarnings);
  } else if (sanitized.faceApertureMode === 'geometric-contour') {
    warnings.push(
      `Apertures par contours géométriques ${sanitized.faceApertureSupersample} scanlines : `
      + `${faceApertureVoxelCount.toLocaleString('fr-FR')} faces partagées et `
      + `${faceApertureCandidateTests.toLocaleString('fr-FR')} tests triangle/plan.`,
    );
    warnings.push(...contourWarnings);
  }
  if (surfaceVoxelCount === 0 && sanitized.triangleCount > 0) {
    warnings.push('Aucun voxel de surface détecté dans le domaine courant.');
  }
  if (sanitized.closingIterations > 0 && closedSurface.changedVoxelCount > 0) {
    warnings.push(
      `Fermeture morphologique : ${closedSurface.changedVoxelCount.toLocaleString('fr-FR')} voxel(s) de surface modifié(s).`,
    );
  }
  if (componentFilter.removedComponentCount > 0) {
    warnings.push(
      `${componentFilter.removedComponentCount.toLocaleString('fr-FR')} petite(s) composante(s) supprimée(s), `
      + `${componentFilter.removedVoxelCount.toLocaleString('fr-FR')} voxel(s) au total.`,
    );
  }
  if (marked.boundaryContactVoxelCount > 0) {
    warnings.push(
      `${marked.boundaryContactVoxelCount.toLocaleString('fr-FR')} voxel(s) de surface touchent la frontière du domaine ; `
      + 'le remplissage intérieur peut devenir ambigu.',
    );
  }
  const likelyOpenMesh = sanitized.fillMode === 'closed'
    && finalSurfaceVoxelCount > 0
    && interiorVoxelCount === 0;
  if (likelyOpenMesh) {
    warnings.push(
      'Aucun intérieur fermé détecté. Le modèle est peut-être ouvert, trop fin ou présente une fuite à cette résolution ; '
      + 'la collision reste limitée à la coque voxelisée.',
    );
  }
  if (surfaceComponents.componentCount > 8) {
    warnings.push(
      `Surface très fragmentée : ${surfaceComponents.componentCount.toLocaleString('fr-FR')} composantes détectées.`,
    );
  }
  if (surfaceComponents.isolatedVoxelCount > 0) {
    warnings.push(
      `${surfaceComponents.isolatedVoxelCount.toLocaleString('fr-FR')} voxel(s) de surface isolé(s) détecté(s).`,
    );
  }

  let leakRisk: SolidLeakRisk = 'none';
  if (likelyOpenMesh) leakRisk = 'high';
  else if (marked.boundaryContactVoxelCount > 0 || surfaceComponents.componentCount > 8) {
    leakRisk = 'medium';
  } else if (
    closedSurface.changedVoxelCount > 0
    || surfaceComponents.componentCount > 1
    || surfaceComponents.isolatedVoxelCount > 0
  ) {
    leakRisk = 'low';
  }

  return {
    dimensions: sanitized.dimensions,
    packedField: packField(occupancy, surface, distanceGeometry),
    packedGeometry: packGeometry(distanceGeometry),
    packedApertures: apertureField.packed,
    metrics: {
      triangleCount: sanitized.triangleCount,
      candidateTests: marked.candidateTests,
      surfaceVoxelCount: finalSurfaceVoxelCount,
      interiorVoxelCount,
      solidVoxelCount,
      exteriorVoxelCount,
      boundaryVoxelCount: distanceGeometry.boundaryVoxelCount,
      boundaryContactVoxelCount: marked.boundaryContactVoxelCount,
      fillApplied: sanitized.fillMode === 'closed',
      likelyOpenMesh,
      leakRisk,
      closingIterations: sanitized.closingIterations,
      closingChangedVoxelCount: closedSurface.changedVoxelCount,
      sourceSolidComponentCount: componentFilter.sourceComponentCount,
      solidComponentCount: componentFilter.componentCount,
      surfaceComponentCount: surfaceComponents.componentCount,
      interiorComponentCount: interiorComponents.componentCount,
      largestSolidComponentVoxelCount: componentFilter.largestComponentVoxelCount,
      removedComponentCount: componentFilter.removedComponentCount,
      removedVoxelCount: componentFilter.removedVoxelCount,
      isolatedSurfaceVoxelCount: surfaceComponents.isolatedVoxelCount,
      minimumComponentVoxels: sanitized.minimumComponentVoxels,
      distanceMethod: DISTANCE_METHOD,
      minimumCellSize: distanceGeometry.minimumCellSize,
      distanceBandWorld: distanceGeometry.distanceBandWorld,
      interfaceHalfDiagonal: distanceGeometry.interfaceHalfDiagonal,
      normalVoxelCount: distanceGeometry.normalVoxelCount,
      faceApertureRequestedMode: sanitized.faceApertureMode,
      faceApertureMode: apertureSummary.mode,
      faceApertureMethod: apertureSummary.method,
      faceApertureFallbackApplied,
      faceApertureFallbackReason,
      faceApertureSupersample: apertureSummary.supersample,
      faceApertureCandidateTests,
      faceApertureVoxelCount,
      faceApertureSymmetryMismatchCount: apertureSummary.symmetryMismatchCount,
      geometricCellVolumeMethod,
      geometricCellVolumeReliable,
      geometricCellVolumeTriangleCellTests,
      geometricCellVolumePartialCellCount,
      geometricCellVolumeInconsistentCellCount,
      geometricCellVolumeClampedCellCount,
      geometricCellVolumeMeanAxisSpread,
      geometricCellVolumeMaximumAxisSpread,
      geometricCellVolumeRelativeError,
      geometricCellVolumeOrientationFlipped,
      geometricFaceFractionMethod,
      geometricFacePolygonBooleanMethod,
      geometricFaceBooleanSegmentPairTests,
      geometricFaceCoplanarOverlapFaceCount,
      geometricFaceCoplanarUnionAreaSaved,
      geometricFaceContourCoplanarOverlapArea,
      geometricFaceLegacyDifferenceFaceCount,
      geometricFaceLegacyMaximumDifference,
      geometricPackedConsistencyMethod,
      geometricPackedConsistencyReliable,
      geometricPackedFaceMaximumError,
      geometricPackedFluidMaximumError,
      geometricPackedPressureOracleExecuted,
      geometricPackedPressureOracleCellCount,
      geometricPackedPressureOracleMaximumCells,
      geometricPackedPressureResidualL2,
      geometricPackedPressureResidualLInf,
      geometricPackedNegativeBoundaryMismatchCount,
      coarseFluidVolumeFractionMean: apertureSummary.coarseFluidVolumeFractionMean,
      faceSampleCount: apertureSummary.faceSampleCount,
      fullyOpenFaceCount: apertureSummary.fullyOpenFaceCount,
      partiallyOpenFaceCount: apertureSummary.partiallyOpenFaceCount,
      fullyClosedFaceCount: apertureSummary.fullyClosedFaceCount,
      meanFaceOpenFraction: apertureSummary.meanOpenFraction,
      minimumNonZeroFaceOpenFraction: apertureSummary.minimumNonZeroOpenFraction,
      maximumPartialFaceOpenFraction: apertureSummary.maximumPartialOpenFraction,
      smallFluidCellCount: apertureSummary.smallFluidCellCount,
      apertureMinimumFluidFraction: apertureSummary.minimumFluidFraction,
      warnings,
    },
  };
}
