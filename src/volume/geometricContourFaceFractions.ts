import {
  intersectTriangleWithAxisPlane,
  type Axis3,
  type Vec3Tuple,
} from './faceTriangleClipping.ts';

export const GEOMETRIC_CONTOUR_FACE_METHOD =
  'plane-contour-even-odd-scanline-8x-v1' as const;

export interface GeometricContourFaceFractionRequest {
  triangles: Float32Array;
  dimensions: readonly [number, number, number];
  worldMinimum: readonly [number, number, number];
  worldMaximum: readonly [number, number, number];
  scanlineSamples?: number;
  maxCandidateTests?: number;
  maxSegments?: number;
  endpointToleranceScale?: number;
}

export interface GeometricContourFaceFractionMetrics {
  method: typeof GEOMETRIC_CONTOUR_FACE_METHOD;
  triangleCount: number;
  acceptedTriangleCount: number;
  skippedTriangleCount: number;
  degenerateTriangleCount: number;
  planeCount: number;
  candidateTests: number;
  rawSegmentCount: number;
  uniqueSegmentCount: number;
  duplicateSegmentCount: number;
  coplanarTriangleCount: number;
  pointIntersectionCount: number;
  closedLoopComponentCount: number;
  openChainComponentCount: number;
  nonManifoldNodeCount: number;
  ignoredSegmentCount: number;
  oddScanlineCount: number;
  faceCount: number;
  fullyOpenFaceCount: number;
  partiallyOpenFaceCount: number;
  fullyClosedFaceCount: number;
  meanOpenFraction: number;
  minimumNonZeroOpenFraction: number;
  maximumPartialOpenFraction: number;
  scanlineSamples: number;
  reliable: boolean;
  warnings: string[];
}

export interface GeometricContourFaceFractionResult {
  dimensions: readonly [number, number, number];
  openX: Float32Array;
  openY: Float32Array;
  openZ: Float32Array;
  metrics: GeometricContourFaceFractionMetrics;
}

interface TriangleRecord {
  points: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple];
  minimum: readonly [number, number, number];
  maximum: readonly [number, number, number];
}

interface Segment2 {
  a: readonly [number, number];
  b: readonly [number, number];
}

interface SegmentGraphSummary {
  acceptedSegments: Segment2[];
  closedLoopComponentCount: number;
  openChainComponentCount: number;
  nonManifoldNodeCount: number;
  ignoredSegmentCount: number;
  duplicateSegmentCount: number;
}

const DEFAULT_MAX_CANDIDATE_TESTS = 60_000_000;
const DEFAULT_MAX_SEGMENTS = 8_000_000;
const DEFAULT_SCANLINE_SAMPLES = 8;
const QUANTIZATION_EPSILON = 1 / 255;

class GeometricContourBudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeometricContourBudgetError';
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
  const result = tuple.map((entry) => Math.max(1, Math.min(512, Math.round(entry)))) as [
    number,
    number,
    number,
  ];
  const cellCount = result[0] * result[1] * result[2];
  if (!Number.isSafeInteger(cellCount) || cellCount <= 0) {
    throw new Error('Dimensions invalides pour les fractions géométriques de faces.');
  }
  return result;
}

function faceAxes(axis: Axis3): readonly [Axis3, Axis3] {
  if (axis === 0) return [1, 2];
  if (axis === 1) return [0, 2];
  return [0, 1];
}

function crossLengthSquared(
  a: Vec3Tuple,
  b: Vec3Tuple,
  c: Vec3Tuple,
): number {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  return cx * cx + cy * cy + cz * cz;
}

function preprocessTriangles(triangles: Float32Array): {
  records: TriangleRecord[];
  skippedTriangleCount: number;
  degenerateTriangleCount: number;
} {
  if (!(triangles instanceof Float32Array) || triangles.length % 9 !== 0) {
    throw new Error('Le triangle soup doit être un Float32Array avec neuf floats par triangle.');
  }
  const records: TriangleRecord[] = [];
  let skippedTriangleCount = 0;
  let degenerateTriangleCount = 0;
  for (let offset = 0; offset < triangles.length; offset += 9) {
    const values = Array.from(triangles.subarray(offset, offset + 9));
    if (values.some((value) => !Number.isFinite(value))) {
      skippedTriangleCount += 1;
      continue;
    }
    const a: Vec3Tuple = [values[0], values[1], values[2]];
    const b: Vec3Tuple = [values[3], values[4], values[5]];
    const c: Vec3Tuple = [values[6], values[7], values[8]];
    if (crossLengthSquared(a, b, c) <= 1e-24) {
      degenerateTriangleCount += 1;
      continue;
    }
    records.push({
      points: [a, b, c],
      minimum: [
        Math.min(a[0], b[0], c[0]),
        Math.min(a[1], b[1], c[1]),
        Math.min(a[2], b[2], c[2]),
      ],
      maximum: [
        Math.max(a[0], b[0], c[0]),
        Math.max(a[1], b[1], c[1]),
        Math.max(a[2], b[2], c[2]),
      ],
    });
  }
  return { records, skippedTriangleCount, degenerateTriangleCount };
}

function quantizedPointKey(
  point: readonly [number, number],
  tolerance: number,
): string {
  return `${Math.round(point[0] / tolerance)},${Math.round(point[1] / tolerance)}`;
}

function canonicalSegmentKey(
  segment: Segment2,
  tolerance: number,
): string {
  const keyA = quantizedPointKey(segment.a, tolerance);
  const keyB = quantizedPointKey(segment.b, tolerance);
  return keyA < keyB ? `${keyA}|${keyB}` : `${keyB}|${keyA}`;
}

function segmentLengthSquared(segment: Segment2): number {
  const dx = segment.b[0] - segment.a[0];
  const dy = segment.b[1] - segment.a[1];
  return dx * dx + dy * dy;
}

function summarizeSegmentGraph(
  rawSegments: readonly Segment2[],
  tolerance: number,
): SegmentGraphSummary {
  const uniqueByKey = new Map<string, Segment2>();
  let duplicateSegmentCount = 0;
  for (const segment of rawSegments) {
    if (segmentLengthSquared(segment) <= tolerance * tolerance) continue;
    const key = canonicalSegmentKey(segment, tolerance);
    if (uniqueByKey.has(key)) {
      duplicateSegmentCount += 1;
      continue;
    }
    uniqueByKey.set(key, segment);
  }
  const uniqueSegments = [...uniqueByKey.values()];
  const vertices = new Map<string, { point: readonly [number, number]; edges: number[] }>();
  uniqueSegments.forEach((segment, edgeIndex) => {
    for (const point of [segment.a, segment.b] as const) {
      const key = quantizedPointKey(point, tolerance);
      const vertex = vertices.get(key) ?? { point, edges: [] };
      vertex.edges.push(edgeIndex);
      vertices.set(key, vertex);
    }
  });

  const edgeVisited = new Uint8Array(uniqueSegments.length);
  const accepted = new Uint8Array(uniqueSegments.length);
  let closedLoopComponentCount = 0;
  let openChainComponentCount = 0;
  let nonManifoldNodeCount = 0;
  let ignoredSegmentCount = 0;

  const endpointKeys = uniqueSegments.map((segment) => [
    quantizedPointKey(segment.a, tolerance),
    quantizedPointKey(segment.b, tolerance),
  ] as const);

  for (let startEdge = 0; startEdge < uniqueSegments.length; startEdge += 1) {
    if (edgeVisited[startEdge]) continue;
    const queue = [startEdge];
    const componentEdges: number[] = [];
    const componentVertices = new Set<string>();
    edgeVisited[startEdge] = 1;
    while (queue.length > 0) {
      const edge = queue.pop()!;
      componentEdges.push(edge);
      for (const vertexKey of endpointKeys[edge]) {
        componentVertices.add(vertexKey);
        const vertex = vertices.get(vertexKey);
        if (!vertex) continue;
        for (const neighbourEdge of vertex.edges) {
          if (edgeVisited[neighbourEdge]) continue;
          edgeVisited[neighbourEdge] = 1;
          queue.push(neighbourEdge);
        }
      }
    }

    let componentClosed = componentVertices.size > 2;
    let hasOpenEndpoint = false;
    for (const vertexKey of componentVertices) {
      const degree = vertices.get(vertexKey)?.edges.length ?? 0;
      if (degree !== 2) componentClosed = false;
      if (degree === 1) hasOpenEndpoint = true;
      if (degree > 2) nonManifoldNodeCount += 1;
    }
    if (componentClosed) {
      closedLoopComponentCount += 1;
      for (const edge of componentEdges) accepted[edge] = 1;
    } else {
      openChainComponentCount += hasOpenEndpoint ? 1 : 0;
      ignoredSegmentCount += componentEdges.length;
    }
  }

  return {
    acceptedSegments: uniqueSegments.filter((_, index) => accepted[index] !== 0),
    closedLoopComponentCount,
    openChainComponentCount,
    nonManifoldNodeCount,
    ignoredSegmentCount,
    duplicateSegmentCount,
  };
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

function writeAxisFace(
  axis: Axis3,
  planeIndex: number,
  uIndex: number,
  vIndex: number,
  value: number,
  dimensions: readonly [number, number, number],
  openX: Float32Array,
  openY: Float32Array,
  openZ: Float32Array,
): void {
  const [nx, ny] = dimensions;
  const open = clampUnit(value);
  if (axis === 0) {
    openX[faceIndexX(planeIndex, uIndex, vIndex, nx, ny)] = open;
  } else if (axis === 1) {
    openY[faceIndexY(uIndex, planeIndex, vIndex, nx, ny)] = open;
  } else {
    openZ[faceIndexZ(uIndex, vIndex, planeIndex, nx, ny)] = open;
  }
}

function rasterizePlaneContours(
  axis: Axis3,
  planeIndex: number,
  segments: readonly Segment2[],
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
  scanlineSamples: number,
  openX: Float32Array,
  openY: Float32Array,
  openZ: Float32Array,
): number {
  const [uAxis, vAxis] = faceAxes(axis);
  const nu = dimensions[uAxis];
  const nv = dimensions[vAxis];
  const uMinimum = worldMinimum[uAxis];
  const vMinimum = worldMinimum[vAxis];
  const uMaximum = worldMaximum[uAxis];
  const vMaximum = worldMaximum[vAxis];
  const du = (uMaximum - uMinimum) / nu;
  const dv = (vMaximum - vMinimum) / nv;
  const blockedArea = new Float64Array(nu * nv);
  let oddScanlineCount = 0;

  for (let vIndex = 0; vIndex < nv; vIndex += 1) {
    const rowMinimum = vMinimum + vIndex * dv;
    for (let sample = 0; sample < scanlineSamples; sample += 1) {
      const v = rowMinimum + (sample + 0.5) / scanlineSamples * dv;
      const intersections: number[] = [];
      for (const segment of segments) {
        const v0 = segment.a[1];
        const v1 = segment.b[1];
        if (Math.abs(v1 - v0) <= 1e-20) continue;
        const minimumV = Math.min(v0, v1);
        const maximumV = Math.max(v0, v1);
        // Half-open interval avoids counting a contour vertex twice.
        if (!(v >= minimumV && v < maximumV)) continue;
        const t = (v - v0) / (v1 - v0);
        const u = segment.a[0] + (segment.b[0] - segment.a[0]) * t;
        if (Number.isFinite(u)) intersections.push(u);
      }
      intersections.sort((left, right) => left - right);
      if (intersections.length % 2 !== 0) oddScanlineCount += 1;
      const usableCount = intersections.length - (intersections.length % 2);
      for (let index = 0; index < usableCount; index += 2) {
        let start = Math.max(uMinimum, Math.min(uMaximum, intersections[index]));
        let end = Math.max(uMinimum, Math.min(uMaximum, intersections[index + 1]));
        if (end < start) [start, end] = [end, start];
        if (end - start <= 1e-20) continue;
        const firstCell = Math.max(0, Math.min(nu - 1, Math.floor((start - uMinimum) / du)));
        const endProbe = Math.max(start, end - Math.max(1e-12, du * 1e-10));
        const lastCell = Math.max(0, Math.min(nu - 1, Math.floor((endProbe - uMinimum) / du)));
        for (let uIndex = firstCell; uIndex <= lastCell; uIndex += 1) {
          const cellMinimum = uMinimum + uIndex * du;
          const cellMaximum = cellMinimum + du;
          const overlap = Math.max(0, Math.min(end, cellMaximum) - Math.max(start, cellMinimum));
          blockedArea[uIndex + vIndex * nu] += overlap * (dv / scanlineSamples);
        }
      }
    }
  }

  const faceArea = du * dv;
  for (let vIndex = 0; vIndex < nv; vIndex += 1) {
    for (let uIndex = 0; uIndex < nu; uIndex += 1) {
      const blockedFraction = faceArea > 1e-20
        ? blockedArea[uIndex + vIndex * nu] / faceArea
        : 0;
      writeAxisFace(
        axis,
        planeIndex,
        uIndex,
        vIndex,
        1 - blockedFraction,
        dimensions,
        openX,
        openY,
        openZ,
      );
    }
  }
  return oddScanlineCount;
}

function summarizeFaces(
  openX: Float32Array,
  openY: Float32Array,
  openZ: Float32Array,
): Pick<
  GeometricContourFaceFractionMetrics,
  | 'faceCount'
  | 'fullyOpenFaceCount'
  | 'partiallyOpenFaceCount'
  | 'fullyClosedFaceCount'
  | 'meanOpenFraction'
  | 'minimumNonZeroOpenFraction'
  | 'maximumPartialOpenFraction'
> {
  let faceCount = 0;
  let fullyOpenFaceCount = 0;
  let partiallyOpenFaceCount = 0;
  let fullyClosedFaceCount = 0;
  let sum = 0;
  let minimumNonZeroOpenFraction = 1;
  let maximumPartialOpenFraction = 0;
  for (const field of [openX, openY, openZ]) {
    for (const raw of field) {
      const value = clampUnit(raw);
      faceCount += 1;
      sum += value;
      if (value <= QUANTIZATION_EPSILON) {
        fullyClosedFaceCount += 1;
      } else if (value >= 1 - QUANTIZATION_EPSILON) {
        fullyOpenFaceCount += 1;
      } else {
        partiallyOpenFaceCount += 1;
        minimumNonZeroOpenFraction = Math.min(minimumNonZeroOpenFraction, value);
        maximumPartialOpenFraction = Math.max(maximumPartialOpenFraction, value);
      }
      if (value > QUANTIZATION_EPSILON) {
        minimumNonZeroOpenFraction = Math.min(minimumNonZeroOpenFraction, value);
      }
    }
  }
  return {
    faceCount,
    fullyOpenFaceCount,
    partiallyOpenFaceCount,
    fullyClosedFaceCount,
    meanOpenFraction: faceCount > 0 ? sum / faceCount : 1,
    minimumNonZeroOpenFraction:
      minimumNonZeroOpenFraction === 1 && fullyOpenFaceCount === 0
        ? 0
        : minimumNonZeroOpenFraction,
    maximumPartialOpenFraction,
  };
}

/**
 * Builds a CPU reference field from triangle/axis-plane contour segments. Closed
 * degree-2 contour components are filled with an even/odd scanline rule. The
 * field is shared by construction: each Cartesian face is stored exactly once.
 */
export function buildGeometricContourFaceFractions(
  request: GeometricContourFaceFractionRequest,
): GeometricContourFaceFractionResult {
  const dimensions = sanitizeDimensions(request.dimensions);
  const worldMinimum = sanitizeTuple3(request.worldMinimum, 'worldMinimum');
  const worldMaximum = sanitizeTuple3(request.worldMaximum, 'worldMaximum');
  const cellSize = dimensions.map((value, axis) => {
    const extent = worldMaximum[axis] - worldMinimum[axis];
    if (!(extent > 0)) throw new Error(`Étendue géométrique invalide sur l’axe ${axis}.`);
    return extent / value;
  }) as [number, number, number];
  const scanlineSamples = Math.max(
    2,
    Math.min(32, Math.round(finite(request.scanlineSamples, DEFAULT_SCANLINE_SAMPLES))),
  );
  const maxCandidateTests = Math.max(
    100_000,
    Math.round(finite(request.maxCandidateTests, DEFAULT_MAX_CANDIDATE_TESTS)),
  );
  const maxSegments = Math.max(
    10_000,
    Math.round(finite(request.maxSegments, DEFAULT_MAX_SEGMENTS)),
  );
  const toleranceScale = Math.max(1e-9, finite(request.endpointToleranceScale, 1e-6));
  const processed = preprocessTriangles(request.triangles);
  const openX = new Float32Array((dimensions[0] + 1) * dimensions[1] * dimensions[2]);
  const openY = new Float32Array(dimensions[0] * (dimensions[1] + 1) * dimensions[2]);
  const openZ = new Float32Array(dimensions[0] * dimensions[1] * (dimensions[2] + 1));
  openX.fill(1);
  openY.fill(1);
  openZ.fill(1);

  let planeCount = 0;
  let candidateTests = 0;
  let rawSegmentCount = 0;
  let uniqueSegmentCount = 0;
  let duplicateSegmentCount = 0;
  let coplanarTriangleCount = 0;
  let pointIntersectionCount = 0;
  let closedLoopComponentCount = 0;
  let openChainComponentCount = 0;
  let nonManifoldNodeCount = 0;
  let ignoredSegmentCount = 0;
  let oddScanlineCount = 0;

  for (const axis of [0, 1, 2] as const) {
    const planeBuckets = Array.from({ length: dimensions[axis] + 1 }, () => [] as number[]);
    const axisCellSize = cellSize[axis];
    const axisTolerance = Math.max(1e-10, axisCellSize * toleranceScale);
    processed.records.forEach((triangle, triangleIndex) => {
      let start = Math.ceil(
        (triangle.minimum[axis] - worldMinimum[axis]) / axisCellSize - toleranceScale,
      );
      let end = Math.floor(
        (triangle.maximum[axis] - worldMinimum[axis]) / axisCellSize + toleranceScale,
      );
      start = Math.max(1, Math.min(dimensions[axis] - 1, start));
      end = Math.max(1, Math.min(dimensions[axis] - 1, end));
      if (end < start) return;
      candidateTests += end - start + 1;
      if (candidateTests > maxCandidateTests) {
        throw new GeometricContourBudgetError(
          `Référence géométrique trop coûteuse : plus de ${maxCandidateTests.toLocaleString('fr-FR')} tests triangle/plan.`,
        );
      }
      for (let planeIndex = start; planeIndex <= end; planeIndex += 1) {
        planeBuckets[planeIndex].push(triangleIndex);
      }
    });

    const [uAxis, vAxis] = faceAxes(axis);
    const endpointTolerance = Math.max(
      1e-10,
      Math.min(cellSize[uAxis], cellSize[vAxis]) * toleranceScale,
    );

    for (let planeIndex = 1; planeIndex < dimensions[axis]; planeIndex += 1) {
      planeCount += 1;
      const coordinate = worldMinimum[axis] + planeIndex * axisCellSize;
      const rawSegments: Segment2[] = [];
      for (const triangleIndex of planeBuckets[planeIndex]) {
        const triangle = processed.records[triangleIndex];
        const intersection = intersectTriangleWithAxisPlane(
          triangle.points,
          axis,
          coordinate,
          axisTolerance,
        );
        if (intersection.kind === 'segment') {
          const segment: Segment2 = {
            a: [intersection.points[0][uAxis], intersection.points[0][vAxis]],
            b: [intersection.points[1][uAxis], intersection.points[1][vAxis]],
          };
          if (segmentLengthSquared(segment) > endpointTolerance * endpointTolerance) {
            rawSegments.push(segment);
            rawSegmentCount += 1;
            if (rawSegmentCount > maxSegments) {
              throw new GeometricContourBudgetError(
                `Référence géométrique trop complexe : plus de ${maxSegments.toLocaleString('fr-FR')} segments de contour.`,
              );
            }
          }
        } else if (intersection.kind === 'coplanar') {
          coplanarTriangleCount += 1;
        } else if (intersection.kind === 'point') {
          pointIntersectionCount += 1;
        }
      }
      if (rawSegments.length === 0) continue;
      const graph = summarizeSegmentGraph(rawSegments, endpointTolerance);
      uniqueSegmentCount += rawSegments.length - graph.duplicateSegmentCount;
      duplicateSegmentCount += graph.duplicateSegmentCount;
      closedLoopComponentCount += graph.closedLoopComponentCount;
      openChainComponentCount += graph.openChainComponentCount;
      nonManifoldNodeCount += graph.nonManifoldNodeCount;
      ignoredSegmentCount += graph.ignoredSegmentCount;
      if (graph.acceptedSegments.length === 0) continue;
      oddScanlineCount += rasterizePlaneContours(
        axis,
        planeIndex,
        graph.acceptedSegments,
        dimensions,
        worldMinimum,
        worldMaximum,
        scanlineSamples,
        openX,
        openY,
        openZ,
      );
    }
  }

  const faceSummary = summarizeFaces(openX, openY, openZ);
  const warnings: string[] = [];
  if (processed.skippedTriangleCount > 0) {
    warnings.push(
      `${processed.skippedTriangleCount.toLocaleString('fr-FR')} triangle(s) non fini(s) ignoré(s).`,
    );
  }
  if (processed.degenerateTriangleCount > 0) {
    warnings.push(
      `${processed.degenerateTriangleCount.toLocaleString('fr-FR')} triangle(s) dégénéré(s) ignoré(s).`,
    );
  }
  if (openChainComponentCount > 0) {
    warnings.push(
      `${openChainComponentCount.toLocaleString('fr-FR')} composante(s) de contour ouverte(s) ignorée(s).`,
    );
  }
  if (nonManifoldNodeCount > 0) {
    warnings.push(
      `${nonManifoldNodeCount.toLocaleString('fr-FR')} nœud(s) de contour non-manifold détecté(s).`,
    );
  }
  if (oddScanlineCount > 0) {
    warnings.push(
      `${oddScanlineCount.toLocaleString('fr-FR')} scanline(s) avec un nombre impair d’intersections.`,
    );
  }
  if (coplanarTriangleCount > 0) {
    warnings.push(
      `${coplanarTriangleCount.toLocaleString('fr-FR')} intersection(s) coplanaire(s) comptée(s) comme diagnostic ; `
      + 'la couverture repose sur les contours adjacents.',
    );
  }
  const reliable = processed.skippedTriangleCount === 0
    && openChainComponentCount === 0
    && nonManifoldNodeCount === 0
    && oddScanlineCount === 0;

  return {
    dimensions,
    openX,
    openY,
    openZ,
    metrics: {
      method: GEOMETRIC_CONTOUR_FACE_METHOD,
      triangleCount: request.triangles.length / 9,
      acceptedTriangleCount: processed.records.length,
      skippedTriangleCount: processed.skippedTriangleCount,
      degenerateTriangleCount: processed.degenerateTriangleCount,
      planeCount,
      candidateTests,
      rawSegmentCount,
      uniqueSegmentCount,
      duplicateSegmentCount,
      coplanarTriangleCount,
      pointIntersectionCount,
      closedLoopComponentCount,
      openChainComponentCount,
      nonManifoldNodeCount,
      ignoredSegmentCount,
      oddScanlineCount,
      ...faceSummary,
      scanlineSamples,
      reliable,
      warnings,
    },
  };
}
