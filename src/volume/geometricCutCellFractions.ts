import {
  clipTriangleToAxisAlignedBox,
  type AxisAlignedBox3,
  type Vec3Tuple,
} from './faceTriangleClipping.ts';
import {
  buildGeometricFaceFractionField,
  type GeometricFaceFractionMetrics,
} from './geometricFaceFractions.ts';
import {
  analyzeCutCellPackedConsistency,
  type CutCellPackedConsistencyMetrics,
} from './cutCellPackedConsistency.ts';

export const GEOMETRIC_CUT_CELL_METHOD =
  'shared-face-boolean-union-divergence-volume-v2' as const;

export const GEOMETRIC_CUT_CELL_STATUS = {
  sharedFaceFractions: true,
  geometricCellVolumeFraction: true,
  divergenceTheoremConsensus: true,
  axisConsensus: 'median-of-three-axis-volume-estimates',
  orientedClosedManifoldRequired: true,
  exactTriangleCellClipping: true,
  exactCoplanarPolygonBooleanUnion: true,
  exactGeneralMeshBooleanUnion: false,
  packedRgba8OperatorConsistency: true,
  productionCutCellConservation: false,
} as const;

export interface GeometricCutCellFractionRequest {
  triangles: Float32Array;
  dimensions: readonly [number, number, number];
  worldMinimum: readonly [number, number, number];
  worldMaximum: readonly [number, number, number];
  snapTolerance?: number;
  maximumTrianglePlaneTests?: number;
  maximumPolygonBooleanSegmentPairTests?: number;
  maximumTriangleCellTests?: number;
  axisConsistencyTolerance?: number;
}

export interface GeometricCutCellAxisMetrics {
  axis: 0 | 1 | 2;
  integratedRawSolidVolume: number;
  integratedClampedSolidVolume: number;
  meanAbsoluteConsensusDifference: number;
  maximumAbsoluteConsensusDifference: number;
}

export interface GeometricCutCellFractionMetrics {
  method: typeof GEOMETRIC_CUT_CELL_METHOD;
  dimensions: readonly [number, number, number];
  cellSize: readonly [number, number, number];
  cellVolume: number;
  cellCount: number;
  triangleCount: number;
  acceptedTriangleCount: number;
  skippedTriangleCount: number;
  degenerateTriangleCount: number;
  triangleCellTests: number;
  clippedPolygonCount: number;
  clippedTriangleFanCount: number;
  maximumTriangleCellTests: number;
  signedMeshVolume: number;
  absoluteMeshVolume: number;
  orientationSign: -1 | 0 | 1;
  orientationFlipped: boolean;
  meshContainedInDomain: boolean;
  integratedSolidVolume: number;
  integratedFluidVolume: number;
  globalVolumeRelativeError: number | null;
  fullyFluidCellCount: number;
  partiallyFilledCellCount: number;
  fullySolidCellCount: number;
  clampedCellCount: number;
  nonFiniteCellCount: number;
  inconsistentCellCount: number;
  axisConsistencyTolerance: number;
  meanAxisSpread: number;
  maximumAxisSpread: number;
  meanSolidFraction: number;
  minimumPartialSolidFraction: number;
  maximumPartialSolidFraction: number;
  reliable: boolean;
  elapsedMilliseconds: number;
  axes: readonly [
    GeometricCutCellAxisMetrics,
    GeometricCutCellAxisMetrics,
    GeometricCutCellAxisMetrics,
  ];
  faceMetrics: GeometricFaceFractionMetrics;
  packedConsistency: CutCellPackedConsistencyMetrics;
  warnings: string[];
}

export interface GeometricCutCellFractionField {
  dimensions: readonly [number, number, number];
  openX: Float32Array;
  openY: Float32Array;
  openZ: Float32Array;
  solidFractions: Float32Array;
  fluidFractions: Float32Array;
  metrics: GeometricCutCellFractionMetrics;
}

interface TriangleRecord {
  triangle: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple];
  minimum: readonly [number, number, number];
  maximum: readonly [number, number, number];
}

const DEFAULT_MAXIMUM_TRIANGLE_CELL_TESTS = 40_000_000;
const DEFAULT_AXIS_CONSISTENCY_TOLERANCE = 0.02;
const FRACTION_EPSILON = 1e-6;
const GEOMETRY_EPSILON = 1e-12;

class GeometricCutCellBudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeometricCutCellBudgetError';
  }
}

function finite(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, finite(value)));
}

function sanitizeTuple3(
  value: readonly number[],
  label: string,
): [number, number, number] {
  if (value.length !== 3 || value.some((entry) => !Number.isFinite(entry))) {
    throw new Error(`${label} doit contenir trois nombres finis.`);
  }
  return [value[0], value[1], value[2]];
}

function sanitizeDimensions(
  value: readonly number[],
): [number, number, number] {
  const tuple = sanitizeTuple3(value, 'dimensions');
  const dimensions = tuple.map((entry) => Math.max(1, Math.min(256, Math.round(entry)))) as [
    number,
    number,
    number,
  ];
  const cellCount = dimensions[0] * dimensions[1] * dimensions[2];
  if (!Number.isSafeInteger(cellCount) || cellCount <= 0 || cellCount > 6_000_000) {
    throw new Error(
      `Champ de fractions volumiques trop volumineux : ${cellCount.toLocaleString('fr-FR')} cellules.`,
    );
  }
  return dimensions;
}

function cross(
  a: Vec3Tuple,
  b: Vec3Tuple,
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function subtract(
  a: Vec3Tuple,
  b: Vec3Tuple,
): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function triangleAreaSquared(
  triangle: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple],
): number {
  const areaVector = cross(
    subtract(triangle[1], triangle[0]),
    subtract(triangle[2], triangle[0]),
  );
  return areaVector[0] * areaVector[0]
    + areaVector[1] * areaVector[1]
    + areaVector[2] * areaVector[2];
}

function signedTriangleVolume(
  triangle: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple],
): number {
  const crossBC = cross(triangle[1], triangle[2]);
  return (
    triangle[0][0] * crossBC[0]
    + triangle[0][1] * crossBC[1]
    + triangle[0][2] * crossBC[2]
  ) / 6;
}

function preprocessTriangles(triangles: Float32Array): {
  records: TriangleRecord[];
  skippedTriangleCount: number;
  degenerateTriangleCount: number;
  signedMeshVolume: number;
  minimum: [number, number, number];
  maximum: [number, number, number];
} {
  if (!(triangles instanceof Float32Array) || triangles.length % 9 !== 0) {
    throw new Error('Le triangle soup cut-cell doit être un Float32Array avec neuf floats par triangle.');
  }
  const records: TriangleRecord[] = [];
  let skippedTriangleCount = 0;
  let degenerateTriangleCount = 0;
  let signedMeshVolume = 0;
  const minimum: [number, number, number] = [
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    Number.POSITIVE_INFINITY,
  ];
  const maximum: [number, number, number] = [
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ];

  for (let offset = 0; offset < triangles.length; offset += 9) {
    const triangle = [
      [triangles[offset], triangles[offset + 1], triangles[offset + 2]],
      [triangles[offset + 3], triangles[offset + 4], triangles[offset + 5]],
      [triangles[offset + 6], triangles[offset + 7], triangles[offset + 8]],
    ] as const;
    if (triangle.some((point) => point.some((entry) => !Number.isFinite(entry)))) {
      skippedTriangleCount += 1;
      continue;
    }
    if (triangleAreaSquared(triangle) <= GEOMETRY_EPSILON * GEOMETRY_EPSILON) {
      degenerateTriangleCount += 1;
      continue;
    }
    const triangleMinimum: [number, number, number] = [
      Math.min(triangle[0][0], triangle[1][0], triangle[2][0]),
      Math.min(triangle[0][1], triangle[1][1], triangle[2][1]),
      Math.min(triangle[0][2], triangle[1][2], triangle[2][2]),
    ];
    const triangleMaximum: [number, number, number] = [
      Math.max(triangle[0][0], triangle[1][0], triangle[2][0]),
      Math.max(triangle[0][1], triangle[1][1], triangle[2][1]),
      Math.max(triangle[0][2], triangle[1][2], triangle[2][2]),
    ];
    for (let axis = 0; axis < 3; axis += 1) {
      minimum[axis] = Math.min(minimum[axis], triangleMinimum[axis]);
      maximum[axis] = Math.max(maximum[axis], triangleMaximum[axis]);
    }
    signedMeshVolume += signedTriangleVolume(triangle);
    records.push({ triangle, minimum: triangleMinimum, maximum: triangleMaximum });
  }

  if (records.length === 0) {
    minimum.fill(0);
    maximum.fill(0);
  }
  return {
    records,
    skippedTriangleCount,
    degenerateTriangleCount,
    signedMeshVolume,
    minimum,
    maximum,
  };
}

function cellIndex(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + y * dimensions[0] + z * dimensions[0] * dimensions[1];
}

function faceIndexX(
  xFace: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
): number {
  return xFace + y * (nx + 1) + z * (nx + 1) * ny;
}

function faceIndexY(
  x: number,
  yFace: number,
  z: number,
  nx: number,
  ny: number,
): number {
  return x + yFace * nx + z * nx * (ny + 1);
}

function faceIndexZ(
  x: number,
  y: number,
  zFace: number,
  nx: number,
  ny: number,
): number {
  return x + y * nx + zFace * nx * ny;
}

function candidateCellRange(
  minimum: number,
  maximum: number,
  worldMinimum: number,
  cellSize: number,
  count: number,
): readonly [number, number] | null {
  const start = Math.max(0, Math.min(count - 1, Math.floor((minimum - worldMinimum) / cellSize - 1e-10)));
  const end = Math.max(0, Math.min(count - 1, Math.floor((maximum - worldMinimum) / cellSize + 1e-10)));
  if (maximum < worldMinimum || minimum > worldMinimum + count * cellSize || end < start) return null;
  return [start, end];
}

function accumulateClippedPolygonSurfaceMoment(
  polygon: readonly Vec3Tuple[],
  orientationSign: number,
): {
  moments: [number, number, number];
  areaVector: [number, number, number];
  area: number;
  fanCount: number;
} {
  const moments: [number, number, number] = [0, 0, 0];
  const totalAreaVector: [number, number, number] = [0, 0, 0];
  if (polygon.length < 3) return { moments, areaVector: totalAreaVector, area: 0, fanCount: 0 };
  const origin = polygon[0];
  let fanCount = 0;
  for (let index = 1; index + 1 < polygon.length; index += 1) {
    const b = polygon[index];
    const c = polygon[index + 1];
    const areaVector = cross(subtract(b, origin), subtract(c, origin));
    const lengthSquared = areaVector[0] * areaVector[0]
      + areaVector[1] * areaVector[1]
      + areaVector[2] * areaVector[2];
    if (!(lengthSquared > GEOMETRY_EPSILON * GEOMETRY_EPSILON)) continue;
    const centroid: [number, number, number] = [
      (origin[0] + b[0] + c[0]) / 3,
      (origin[1] + b[1] + c[1]) / 3,
      (origin[2] + b[2] + c[2]) / 3,
    ];
    const orientedAreaVector: [number, number, number] = [
      areaVector[0] * 0.5 * orientationSign,
      areaVector[1] * 0.5 * orientationSign,
      areaVector[2] * 0.5 * orientationSign,
    ];
    totalAreaVector[0] += orientedAreaVector[0];
    totalAreaVector[1] += orientedAreaVector[1];
    totalAreaVector[2] += orientedAreaVector[2];
    moments[0] += centroid[0] * orientedAreaVector[0];
    moments[1] += centroid[1] * orientedAreaVector[1];
    moments[2] += centroid[2] * orientedAreaVector[2];
    fanCount += 1;
  }
  return {
    moments,
    areaVector: totalAreaVector,
    area: Math.hypot(totalAreaVector[0], totalAreaVector[1], totalAreaVector[2]),
    fanCount,
  };
}

function median3(a: number, b: number, c: number): number {
  return a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
}

/**
 * Builds shared geometric face fractions and one geometric solid-volume
 * fraction per cell. Cell volume is obtained from the divergence theorem. For
 * each Cartesian axis, clipped oriented triangle patches are combined with the
 * blocked portions of the two cell faces. The three independent estimates
 * should agree for a closed, consistently oriented manifold; their median is
 * used as a robust consensus and their spread is reported.
 */
export function buildGeometricCutCellFractionField(
  request: GeometricCutCellFractionRequest,
): GeometricCutCellFractionField {
  const started = performance.now();
  const dimensions = sanitizeDimensions(request.dimensions);
  const worldMinimum = sanitizeTuple3(request.worldMinimum, 'worldMinimum');
  const worldMaximum = sanitizeTuple3(request.worldMaximum, 'worldMaximum');
  const cellSize = dimensions.map((count, axis) => {
    const extent = worldMaximum[axis] - worldMinimum[axis];
    if (!(extent > GEOMETRY_EPSILON)) {
      throw new Error(`Le domaine cut-cell doit avoir une étendue positive sur l’axe ${axis}.`);
    }
    return extent / count;
  }) as [number, number, number];
  const cellVolume = cellSize[0] * cellSize[1] * cellSize[2];
  const maximumTriangleCellTests = Math.max(
    1_000,
    Math.round(finite(request.maximumTriangleCellTests, DEFAULT_MAXIMUM_TRIANGLE_CELL_TESTS)),
  );
  const axisConsistencyTolerance = Math.max(
    1e-6,
    Math.min(1, finite(request.axisConsistencyTolerance, DEFAULT_AXIS_CONSISTENCY_TOLERANCE)),
  );

  const faceField = buildGeometricFaceFractionField({
    triangles: request.triangles,
    dimensions,
    worldMinimum,
    worldMaximum,
    snapTolerance: request.snapTolerance,
    maximumTrianglePlaneTests: request.maximumTrianglePlaneTests,
    maximumPolygonBooleanSegmentPairTests: request.maximumPolygonBooleanSegmentPairTests,
  });
  const processed = preprocessTriangles(request.triangles);
  const orientationSign: -1 | 0 | 1 = Math.abs(processed.signedMeshVolume) <= cellVolume * 1e-10
    ? 0
    : processed.signedMeshVolume < 0 ? -1 : 1;
  const orientationMultiplier = orientationSign === 0 ? 1 : orientationSign;
  const cellCount = dimensions[0] * dimensions[1] * dimensions[2];
  const surfaceMoments = [
    new Float64Array(cellCount),
    new Float64Array(cellCount),
    new Float64Array(cellCount),
  ] as const;
  // Sparse correction for the degenerate case where an original mesh patch is
  // exactly coplanar with a Cartesian cell face. Shared face fractions mark
  // that face closed for both adjacent cells. The blocked cell-face term must
  // be removed on the solid side because the original oriented surface patch
  // already belongs to the boundary integral; it remains on the fluid side to
  // cancel the same patch and yield zero volume.
  const solidSideCoplanarFaceAreas = new Map<number, number[]>();
  let triangleCellTests = 0;
  let clippedPolygonCount = 0;
  let clippedTriangleFanCount = 0;

  for (const record of processed.records) {
    const xRange = candidateCellRange(
      record.minimum[0], record.maximum[0], worldMinimum[0], cellSize[0], dimensions[0],
    );
    const yRange = candidateCellRange(
      record.minimum[1], record.maximum[1], worldMinimum[1], cellSize[1], dimensions[1],
    );
    const zRange = candidateCellRange(
      record.minimum[2], record.maximum[2], worldMinimum[2], cellSize[2], dimensions[2],
    );
    if (!xRange || !yRange || !zRange) continue;
    for (let z = zRange[0]; z <= zRange[1]; z += 1) {
      for (let y = yRange[0]; y <= yRange[1]; y += 1) {
        for (let x = xRange[0]; x <= xRange[1]; x += 1) {
          triangleCellTests += 1;
          if (triangleCellTests > maximumTriangleCellTests) {
            throw new GeometricCutCellBudgetError(
              `Budget cut-cell dépassé : plus de ${maximumTriangleCellTests.toLocaleString('fr-FR')} tests triangle/cellule.`,
            );
          }
          const box: AxisAlignedBox3 = {
            minimum: [
              worldMinimum[0] + x * cellSize[0],
              worldMinimum[1] + y * cellSize[1],
              worldMinimum[2] + z * cellSize[2],
            ],
            maximum: [
              worldMinimum[0] + (x + 1) * cellSize[0],
              worldMinimum[1] + (y + 1) * cellSize[1],
              worldMinimum[2] + (z + 1) * cellSize[2],
            ],
          };
          const polygon = clipTriangleToAxisAlignedBox(record.triangle, box, Math.min(...cellSize) * 1e-9);
          if (polygon.length < 3) continue;
          const contribution = accumulateClippedPolygonSurfaceMoment(
            polygon,
            orientationMultiplier,
          );
          if (contribution.fanCount === 0) continue;
          const index = cellIndex(x, y, z, dimensions);
          surfaceMoments[0][index] += contribution.moments[0];
          surfaceMoments[1][index] += contribution.moments[1];
          surfaceMoments[2][index] += contribution.moments[2];

          const boundaryTolerance = Math.min(...cellSize) * 1e-7;
          const center: [number, number, number] = [
            (box.minimum[0] + box.maximum[0]) * 0.5,
            (box.minimum[1] + box.maximum[1]) * 0.5,
            (box.minimum[2] + box.maximum[2]) * 0.5,
          ];
          if (contribution.area > GEOMETRY_EPSILON) {
            for (let axis = 0; axis < 3; axis += 1) {
              const onLow = polygon.every(
                (point) => Math.abs(point[axis] - box.minimum[axis]) <= boundaryTolerance,
              );
              const onHigh = polygon.every(
                (point) => Math.abs(point[axis] - box.maximum[axis]) <= boundaryTolerance,
              );
              if (!onLow && !onHigh) continue;
              const faceCoordinate = onLow ? box.minimum[axis] : box.maximum[axis];
              const vectorToCenter = center[axis] - faceCoordinate;
              const solidSide = contribution.areaVector[axis] * vectorToCenter < 0;
              if (!solidSide) continue;
              const slot = axis * 2 + (onHigh ? 1 : 0);
              const areas = solidSideCoplanarFaceAreas.get(index) ?? [0, 0, 0, 0, 0, 0];
              areas[slot] += contribution.area;
              solidSideCoplanarFaceAreas.set(index, areas);
              break;
            }
          }
          clippedPolygonCount += 1;
          clippedTriangleFanCount += contribution.fanCount;
        }
      }
    }
  }

  const solidFractions = new Float32Array(cellCount);
  const fluidFractions = new Float32Array(cellCount);
  const rawAxisSums = [0, 0, 0];
  const clampedAxisSums = [0, 0, 0];
  const axisDifferenceSums = [0, 0, 0];
  const axisDifferenceMaxima = [0, 0, 0];
  let integratedSolidVolume = 0;
  let fullyFluidCellCount = 0;
  let partiallyFilledCellCount = 0;
  let fullySolidCellCount = 0;
  let clampedCellCount = 0;
  let nonFiniteCellCount = 0;
  let inconsistentCellCount = 0;
  let axisSpreadSum = 0;
  let maximumAxisSpread = 0;
  let solidFractionSum = 0;
  let minimumPartialSolidFraction = 1;
  let maximumPartialSolidFraction = 0;
  const [nx, ny, nz] = dimensions;
  const faceAreas = [
    cellSize[1] * cellSize[2],
    cellSize[0] * cellSize[2],
    cellSize[0] * cellSize[1],
  ];

  for (let z = 0; z < nz; z += 1) {
    const z0 = worldMinimum[2] + z * cellSize[2];
    const z1 = z0 + cellSize[2];
    for (let y = 0; y < ny; y += 1) {
      const y0 = worldMinimum[1] + y * cellSize[1];
      const y1 = y0 + cellSize[1];
      for (let x = 0; x < nx; x += 1) {
        const x0 = worldMinimum[0] + x * cellSize[0];
        const x1 = x0 + cellSize[0];
        const index = cellIndex(x, y, z, dimensions);
        const blockedX0 = 1 - clampUnit(faceField.openX[faceIndexX(x, y, z, nx, ny)]);
        const blockedX1 = 1 - clampUnit(faceField.openX[faceIndexX(x + 1, y, z, nx, ny)]);
        const blockedY0 = 1 - clampUnit(faceField.openY[faceIndexY(x, y, z, nx, ny)]);
        const blockedY1 = 1 - clampUnit(faceField.openY[faceIndexY(x, y + 1, z, nx, ny)]);
        const blockedZ0 = 1 - clampUnit(faceField.openZ[faceIndexZ(x, y, z, nx, ny)]);
        const blockedZ1 = 1 - clampUnit(faceField.openZ[faceIndexZ(x, y, z + 1, nx, ny)]);
        const coplanarAreas = solidSideCoplanarFaceAreas.get(index) ?? [0, 0, 0, 0, 0, 0];
        const blockedAreas = [
          Math.max(0, blockedX0 * faceAreas[0] - Math.min(coplanarAreas[0], blockedX0 * faceAreas[0])),
          Math.max(0, blockedX1 * faceAreas[0] - Math.min(coplanarAreas[1], blockedX1 * faceAreas[0])),
          Math.max(0, blockedY0 * faceAreas[1] - Math.min(coplanarAreas[2], blockedY0 * faceAreas[1])),
          Math.max(0, blockedY1 * faceAreas[1] - Math.min(coplanarAreas[3], blockedY1 * faceAreas[1])),
          Math.max(0, blockedZ0 * faceAreas[2] - Math.min(coplanarAreas[4], blockedZ0 * faceAreas[2])),
          Math.max(0, blockedZ1 * faceAreas[2] - Math.min(coplanarAreas[5], blockedZ1 * faceAreas[2])),
        ];
        const rawVolumes = [
          surfaceMoments[0][index] + x1 * blockedAreas[1] - x0 * blockedAreas[0],
          surfaceMoments[1][index] + y1 * blockedAreas[3] - y0 * blockedAreas[2],
          surfaceMoments[2][index] + z1 * blockedAreas[5] - z0 * blockedAreas[4],
        ];
        if (rawVolumes.some((value) => !Number.isFinite(value))) {
          nonFiniteCellCount += 1;
          solidFractions[index] = 0;
          fluidFractions[index] = 1;
          continue;
        }
        const consensus = median3(rawVolumes[0], rawVolumes[1], rawVolumes[2]);
        const spread = (Math.max(...rawVolumes) - Math.min(...rawVolumes)) / cellVolume;
        axisSpreadSum += spread;
        maximumAxisSpread = Math.max(maximumAxisSpread, spread);
        if (spread > axisConsistencyTolerance) inconsistentCellCount += 1;
        if (consensus < -cellVolume * FRACTION_EPSILON
          || consensus > cellVolume * (1 + FRACTION_EPSILON)) {
          clampedCellCount += 1;
        }
        const solidFraction = clampUnit(consensus / cellVolume);
        const fluidFraction = 1 - solidFraction;
        solidFractions[index] = solidFraction;
        fluidFractions[index] = fluidFraction;
        solidFractionSum += solidFraction;
        integratedSolidVolume += solidFraction * cellVolume;
        if (solidFraction <= FRACTION_EPSILON) fullyFluidCellCount += 1;
        else if (solidFraction >= 1 - FRACTION_EPSILON) fullySolidCellCount += 1;
        else {
          partiallyFilledCellCount += 1;
          minimumPartialSolidFraction = Math.min(minimumPartialSolidFraction, solidFraction);
          maximumPartialSolidFraction = Math.max(maximumPartialSolidFraction, solidFraction);
        }
        for (let axis = 0; axis < 3; axis += 1) {
          rawAxisSums[axis] += rawVolumes[axis];
          const clamped = Math.max(0, Math.min(cellVolume, rawVolumes[axis]));
          clampedAxisSums[axis] += clamped;
          const difference = Math.abs(rawVolumes[axis] - consensus);
          axisDifferenceSums[axis] += difference;
          axisDifferenceMaxima[axis] = Math.max(axisDifferenceMaxima[axis], difference);
        }
      }
    }
  }

  const meshContainedInDomain = processed.records.length > 0
    && processed.minimum.length === worldMinimum.length
    && processed.maximum.length === worldMaximum.length
    && processed.minimum.every((value, axis) => value >= worldMinimum[axis] - Math.min(...cellSize) * 1e-7)
    && processed.maximum.every((value, axis) => value <= worldMaximum[axis] + Math.min(...cellSize) * 1e-7);
  const absoluteMeshVolume = Math.abs(processed.signedMeshVolume);
  const globalVolumeRelativeError = meshContainedInDomain && absoluteMeshVolume > cellVolume * 1e-10
    ? Math.abs(integratedSolidVolume - absoluteMeshVolume) / absoluteMeshVolume
    : null;
  const inconsistentRatio = inconsistentCellCount / Math.max(1, cellCount);
  const clampedRatio = clampedCellCount / Math.max(1, cellCount);
  const reliable = faceField.metrics.reliableClosedManifoldReference
    && orientationSign !== 0
    && nonFiniteCellCount === 0
    && inconsistentRatio <= 0.02
    && clampedRatio <= 0.01
    && maximumAxisSpread <= 0.15
    && (globalVolumeRelativeError === null || globalVolumeRelativeError <= 0.03);
  const warnings = [...faceField.metrics.warnings];
  if (processed.skippedTriangleCount > 0) {
    warnings.push(`${processed.skippedTriangleCount.toLocaleString('fr-FR')} triangle(s) non fini(s) ignoré(s) pour les volumes de cellule.`);
  }
  if (processed.degenerateTriangleCount > 0) {
    warnings.push(`${processed.degenerateTriangleCount.toLocaleString('fr-FR')} triangle(s) dégénéré(s) ignoré(s) pour les volumes de cellule.`);
  }
  if (orientationSign === 0) {
    warnings.push('Volume orienté global quasi nul : orientation fermée impossible à établir.');
  } else if (orientationSign < 0) {
    warnings.push('Orientation globale inversée détectée et corrigée pour le théorème de la divergence.');
  }
  if (inconsistentCellCount > 0) {
    warnings.push(
      `${inconsistentCellCount.toLocaleString('fr-FR')} cellule(s) dépassent la tolérance de cohérence axiale ${(axisConsistencyTolerance * 100).toFixed(1)} %.`,
    );
  }
  if (clampedCellCount > 0) {
    warnings.push(`${clampedCellCount.toLocaleString('fr-FR')} cellule(s) ont nécessité un clamp de volume dans [0, 1].`);
  }
  if (globalVolumeRelativeError !== null && globalVolumeRelativeError > 0.01) {
    warnings.push(`Écart de volume global géométrique : ${(globalVolumeRelativeError * 100).toFixed(2)} %.`);
  }
  if (!meshContainedInDomain) {
    warnings.push('Le mesh traverse ou dépasse le domaine : le contrôle de volume global orienté est désactivé.');
  }
  if (!reliable) {
    warnings.push('Le champ cut-cell cohérent est classé non fiable ; le runtime doit conserver un fallback explicite.');
  }

  const packedConsistency = analyzeCutCellPackedConsistency({
    dimensions,
    cellSize,
    openX: faceField.openX,
    openY: faceField.openY,
    openZ: faceField.openZ,
    fluidFractions,
    minimumFluidFraction: 0.1,
  }).metrics;
  if (!packedConsistency.reliable) {
    warnings.push(...packedConsistency.warnings);
  }

  const axes = [0, 1, 2].map((axis) => ({
    axis: axis as 0 | 1 | 2,
    integratedRawSolidVolume: rawAxisSums[axis],
    integratedClampedSolidVolume: clampedAxisSums[axis],
    meanAbsoluteConsensusDifference: axisDifferenceSums[axis] / Math.max(1, cellCount),
    maximumAbsoluteConsensusDifference: axisDifferenceMaxima[axis],
  })) as unknown as readonly [
    GeometricCutCellAxisMetrics,
    GeometricCutCellAxisMetrics,
    GeometricCutCellAxisMetrics,
  ];

  return {
    dimensions,
    openX: faceField.openX,
    openY: faceField.openY,
    openZ: faceField.openZ,
    solidFractions,
    fluidFractions,
    metrics: {
      method: GEOMETRIC_CUT_CELL_METHOD,
      dimensions,
      cellSize,
      cellVolume,
      cellCount,
      triangleCount: request.triangles.length / 9,
      acceptedTriangleCount: processed.records.length,
      skippedTriangleCount: processed.skippedTriangleCount,
      degenerateTriangleCount: processed.degenerateTriangleCount,
      triangleCellTests,
      clippedPolygonCount,
      clippedTriangleFanCount,
      maximumTriangleCellTests,
      signedMeshVolume: processed.signedMeshVolume,
      absoluteMeshVolume,
      orientationSign,
      orientationFlipped: orientationSign < 0,
      meshContainedInDomain,
      integratedSolidVolume,
      integratedFluidVolume: cellCount * cellVolume - integratedSolidVolume,
      globalVolumeRelativeError,
      fullyFluidCellCount,
      partiallyFilledCellCount,
      fullySolidCellCount,
      clampedCellCount,
      nonFiniteCellCount,
      inconsistentCellCount,
      axisConsistencyTolerance,
      meanAxisSpread: axisSpreadSum / Math.max(1, cellCount),
      maximumAxisSpread,
      meanSolidFraction: solidFractionSum / Math.max(1, cellCount),
      minimumPartialSolidFraction: partiallyFilledCellCount > 0 ? minimumPartialSolidFraction : 0,
      maximumPartialSolidFraction,
      reliable,
      elapsedMilliseconds: performance.now() - started,
      axes,
      faceMetrics: faceField.metrics,
      packedConsistency,
      warnings,
    },
  };
}
