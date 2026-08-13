import {
  clipPolygonToFaceRectangle,
  intersectTriangleWithFaceRectangle,
  polygonArea2D,
  type AxisAlignedFaceRectangle,
  type CartesianAxis,
  type Triangle3,
  type Vec2Tuple,
  type Vec3Tuple,
} from './geometricFaceClipping.ts';
import {
  faceHalfDiagonal,
  faceOpenFractionFromSignedDistance,
} from './cutCellAperture.ts';
import {
  measurePolygonBooleanArea,
  POLYGON_BOOLEAN_AREA_METHOD,
} from './polygonBooleanArea.ts';

export const GEOMETRIC_FACE_FRACTION_METHOD =
  'plane-contour-even-odd-boolean-union-shared-face-v2' as const;
export const GEOMETRIC_FACE_FRACTION_REFERENCE_STATUS = {
  sharedFaceStorage: true,
  closedContourAssembly: true,
  nestedContourParity: true,
  coplanarTriangleCoverage: true,
  coplanarBooleanUnion: true,
  contourCoplanarBooleanOr: true,
  polygonBooleanAreaMethod: POLYGON_BOOLEAN_AREA_METHOD,
  intendedForClosedNonSelfIntersectingLinearContours: true,
  robustForOpenOrNonManifoldMeshes: false,
  runtimeSolverIntegration: true,
  purpose: 'CPU geometric aperture field used by the coherent cut-cell mode and compared with SDF/packed solver fields',
} as const;

export interface GeometricFaceFractionRequest {
  triangles: Float32Array;
  dimensions: readonly [number, number, number];
  worldMinimum: readonly [number, number, number];
  worldMaximum: readonly [number, number, number];
  snapTolerance?: number;
  maximumTrianglePlaneTests?: number;
  maximumPolygonBooleanSegmentPairTests?: number;
}

export interface GeometricFaceAxisMetrics {
  axis: CartesianAxis;
  planeCount: number;
  trianglePlaneTests: number;
  rawSegmentCount: number;
  uniqueSegmentCount: number;
  duplicateSegmentCount: number;
  degenerateSegmentCount: number;
  coplanarTriangleCount: number;
  closedLoopCount: number;
  openChainComponentCount: number;
  nonManifoldNodeCount: number;
  snappedNodeCount: number;
  maximumNodeSnapError: number;
  faceCount: number;
  fullyOpenFaceCount: number;
  partiallyOpenFaceCount: number;
  fullyClosedFaceCount: number;
  meanOpenFraction: number;
  polygonBooleanFaceCount: number;
  polygonBooleanSegmentCount: number;
  polygonBooleanSegmentPairTests: number;
  polygonBooleanSegmentIntersectionCount: number;
  polygonBooleanXEventCount: number;
  polygonBooleanSlabCount: number;
  polygonBooleanYIntervalTestCount: number;
  coplanarOverlapFaceCount: number;
  coplanarUnionAreaSaved: number;
  contourCoplanarOverlapArea: number;
  maximumPolygonsPerBooleanFace: number;
  legacyBooleanDifferenceFaceCount: number;
  meanLegacyBooleanAbsoluteDifference: number;
  maximumLegacyBooleanAbsoluteDifference: number;
}

export interface GeometricFaceFractionMetrics {
  method: typeof GEOMETRIC_FACE_FRACTION_METHOD;
  polygonBooleanAreaMethod: typeof POLYGON_BOOLEAN_AREA_METHOD;
  triangleCount: number;
  skippedTriangleCount: number;
  dimensions: readonly [number, number, number];
  cellSize: readonly [number, number, number];
  snapTolerance: number;
  maximumTrianglePlaneTests: number;
  maximumPolygonBooleanSegmentPairTests: number;
  totalTrianglePlaneTests: number;
  totalPolygonBooleanSegmentPairTests: number;
  totalFaceCount: number;
  fullyOpenFaceCount: number;
  partiallyOpenFaceCount: number;
  fullyClosedFaceCount: number;
  meanOpenFraction: number;
  closedLoopCount: number;
  openChainComponentCount: number;
  nonManifoldNodeCount: number;
  coplanarTriangleCount: number;
  polygonBooleanFaceCount: number;
  coplanarOverlapFaceCount: number;
  coplanarUnionAreaSaved: number;
  contourCoplanarOverlapArea: number;
  maximumPolygonsPerBooleanFace: number;
  legacyBooleanDifferenceFaceCount: number;
  meanLegacyBooleanAbsoluteDifference: number;
  maximumLegacyBooleanAbsoluteDifference: number;
  reliableClosedManifoldReference: boolean;
  elapsedMilliseconds: number;
  axes: readonly [GeometricFaceAxisMetrics, GeometricFaceAxisMetrics, GeometricFaceAxisMetrics];
  warnings: string[];
}

export interface GeometricFaceFractionField {
  dimensions: readonly [number, number, number];
  openX: Float32Array;
  openY: Float32Array;
  openZ: Float32Array;
  metrics: GeometricFaceFractionMetrics;
}

export interface GeometricFaceFractionAxisComparison {
  axis: CartesianAxis;
  sampleCount: number;
  meanAbsoluteError: number;
  rootMeanSquareError: number;
  maximumAbsoluteError: number;
  meanSignedError: number;
  geometricPartialFaceCount: number;
  sdfPartialFaceCount: number;
  binaryClassificationDisagreementCount: number;
  partialClassificationDisagreementCount: number;
  withinOnePercentCount: number;
  withinFivePercentCount: number;
}

export interface GeometricApertureReferenceReport {
  schemaVersion: 2;
  generatedAt: string;
  collisionRevision: number;
  collisionGrid: readonly [number, number, number];
  triangleCount: number;
  elapsedMilliseconds: number;
  geometric: GeometricFaceFractionMetrics;
  comparison: GeometricFaceFractionComparison;
  activeSolver: {
    requestedMode: string;
    activeMode: string;
    method: string;
    fallbackApplied: boolean;
    fallbackReason: string | null;
  };
  activeSolverComparison: GeometricFaceFractionCandidateComparison;
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    solverUsesPackedSharedFaceApertures: true;
    solverStillUsesSdfApertures: boolean;
    geometricContourCanFeedSolver: true;
    geometricFieldStoredOnSharedFaces: true;
    closedManifoldReferenceRequired: true;
    exactGeneralMeshBooleanUnion: false;
  };
  warnings: string[];
}

export interface GeometricFaceFractionComparison {
  schemaVersion: 1;
  generatedAt: string;
  method: typeof GEOMETRIC_FACE_FRACTION_METHOD;
  sdfMethod: 'decoded-packed-sdf-face-center-v1';
  dimensions: readonly [number, number, number];
  faceCount: number;
  meanAbsoluteError: number;
  rootMeanSquareError: number;
  maximumAbsoluteError: number;
  meanSignedError: number;
  geometricPartialFaceCount: number;
  sdfPartialFaceCount: number;
  binaryClassificationDisagreementCount: number;
  partialClassificationDisagreementCount: number;
  withinOnePercentRatio: number;
  withinFivePercentRatio: number;
  axes: readonly [
    GeometricFaceFractionAxisComparison,
    GeometricFaceFractionAxisComparison,
    GeometricFaceFractionAxisComparison,
  ];
  interpretation: {
    sharedFaceStorage: true;
    geometricReferenceRequiresClosedManifoldContours: true;
    coplanarOverlapUsesBooleanUnion: true;
    contourCoplanarCombinationUsesBooleanOr: true;
    sdfDistanceIsDecodedFromRgba8: true;
    runtimeSolverIntegration: true;
  };
  warnings: string[];
}

export interface GeometricFaceFractionCandidateComparison {
  schemaVersion: 1;
  generatedAt: string;
  method: typeof GEOMETRIC_FACE_FRACTION_METHOD;
  candidateMethod: string;
  candidateRole: 'active-solver';
  dimensions: readonly [number, number, number];
  faceCount: number;
  meanAbsoluteError: number;
  rootMeanSquareError: number;
  maximumAbsoluteError: number;
  meanSignedError: number;
  geometricPartialFaceCount: number;
  candidatePartialFaceCount: number;
  binaryClassificationDisagreementCount: number;
  partialClassificationDisagreementCount: number;
  withinOnePercentRatio: number;
  withinFivePercentRatio: number;
  axes: readonly [
    GeometricFaceFractionCandidateAxisComparison,
    GeometricFaceFractionCandidateAxisComparison,
    GeometricFaceFractionCandidateAxisComparison,
  ];
  interpretation: {
    sharedFaceStorage: true;
    candidateDecodedFromPackedRgba8: true;
    geometricReferenceRequiresClosedManifoldContours: true;
    coplanarOverlapUsesBooleanUnion: true;
    contourCoplanarCombinationUsesBooleanOr: true;
  };
  warnings: string[];
}

export interface GeometricFaceFractionCandidateAxisComparison {
  axis: CartesianAxis;
  sampleCount: number;
  meanAbsoluteError: number;
  rootMeanSquareError: number;
  maximumAbsoluteError: number;
  meanSignedError: number;
  geometricPartialFaceCount: number;
  candidatePartialFaceCount: number;
  binaryClassificationDisagreementCount: number;
  partialClassificationDisagreementCount: number;
  withinOnePercentCount: number;
  withinFivePercentCount: number;
}

interface TriangleRecord {
  triangle: Triangle3;
  minimum: Vec3Tuple;
  maximum: Vec3Tuple;
}

interface Segment2 {
  start: Vec2Tuple;
  end: Vec2Tuple;
}

interface PlaneContours {
  loops: Vec2Tuple[][];
  coplanarPolygons: Vec2Tuple[][];
  metrics: Omit<
    GeometricFaceAxisMetrics,
    | 'axis'
    | 'planeCount'
    | 'trianglePlaneTests'
    | 'faceCount'
    | 'fullyOpenFaceCount'
    | 'partiallyOpenFaceCount'
    | 'fullyClosedFaceCount'
    | 'meanOpenFraction'
    | 'polygonBooleanFaceCount'
    | 'polygonBooleanSegmentCount'
    | 'polygonBooleanSegmentPairTests'
    | 'polygonBooleanSegmentIntersectionCount'
    | 'polygonBooleanXEventCount'
    | 'polygonBooleanSlabCount'
    | 'polygonBooleanYIntervalTestCount'
    | 'coplanarOverlapFaceCount'
    | 'coplanarUnionAreaSaved'
    | 'contourCoplanarOverlapArea'
    | 'maximumPolygonsPerBooleanFace'
    | 'legacyBooleanDifferenceFaceCount'
    | 'meanLegacyBooleanAbsoluteDifference'
    | 'maximumLegacyBooleanAbsoluteDifference'
  >;
}

interface PolygonBooleanPlaneMetrics {
  polygonBooleanFaceCount: number;
  polygonBooleanSegmentCount: number;
  polygonBooleanSegmentPairTests: number;
  polygonBooleanSegmentIntersectionCount: number;
  polygonBooleanXEventCount: number;
  polygonBooleanSlabCount: number;
  polygonBooleanYIntervalTestCount: number;
  coplanarOverlapFaceCount: number;
  coplanarUnionAreaSaved: number;
  contourCoplanarOverlapArea: number;
  maximumPolygonsPerBooleanFace: number;
  legacyBooleanDifferenceFaceCount: number;
  legacyBooleanAbsoluteDifferenceSum: number;
  maximumLegacyBooleanAbsoluteDifference: number;
}

const DEFAULT_MAXIMUM_TRIANGLE_PLANE_TESTS = 25_000_000;
const DEFAULT_MAXIMUM_POLYGON_BOOLEAN_SEGMENT_PAIR_TESTS = 40_000_000;
const MINIMUM_EXTENT = 1e-9;
const AREA_EPSILON = 1e-12;
const FRACTION_EPSILON = 1e-6;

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
  const faceCount = (dimensions[0] + 1) * dimensions[1] * dimensions[2]
    + dimensions[0] * (dimensions[1] + 1) * dimensions[2]
    + dimensions[0] * dimensions[1] * (dimensions[2] + 1);
  if (!Number.isSafeInteger(faceCount) || faceCount > 6_000_000) {
    throw new Error(
      `Champ de faces géométriques trop volumineux : ${faceCount.toLocaleString('fr-FR')} faces.`,
    );
  }
  return dimensions;
}

function vectorDistanceSquared(a: Vec2Tuple, b: Vec2Tuple): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function triangleAreaSquared(triangle: Triangle3): number {
  const ax = triangle[1][0] - triangle[0][0];
  const ay = triangle[1][1] - triangle[0][1];
  const az = triangle[1][2] - triangle[0][2];
  const bx = triangle[2][0] - triangle[0][0];
  const by = triangle[2][1] - triangle[0][1];
  const bz = triangle[2][2] - triangle[0][2];
  const cx = ay * bz - az * by;
  const cy = az * bx - ax * bz;
  const cz = ax * by - ay * bx;
  return cx * cx + cy * cy + cz * cz;
}

function createTriangleRecords(triangles: Float32Array): {
  records: TriangleRecord[];
  skippedTriangleCount: number;
} {
  if (!(triangles instanceof Float32Array)) {
    throw new Error('Le triangle soup géométrique doit être un Float32Array.');
  }
  if (triangles.length % 9 !== 0) {
    throw new Error('Le triangle soup géométrique doit contenir neuf floats par triangle.');
  }
  const records: TriangleRecord[] = [];
  let skippedTriangleCount = 0;
  for (let offset = 0; offset < triangles.length; offset += 9) {
    const triangle: Triangle3 = [
      [triangles[offset], triangles[offset + 1], triangles[offset + 2]],
      [triangles[offset + 3], triangles[offset + 4], triangles[offset + 5]],
      [triangles[offset + 6], triangles[offset + 7], triangles[offset + 8]],
    ];
    if (triangle.some((point) => point.some((value) => !Number.isFinite(value)))) {
      skippedTriangleCount += 1;
      continue;
    }
    if (triangleAreaSquared(triangle) <= AREA_EPSILON * AREA_EPSILON) {
      skippedTriangleCount += 1;
      continue;
    }
    const minimum: Vec3Tuple = [
      Math.min(triangle[0][0], triangle[1][0], triangle[2][0]),
      Math.min(triangle[0][1], triangle[1][1], triangle[2][1]),
      Math.min(triangle[0][2], triangle[1][2], triangle[2][2]),
    ];
    const maximum: Vec3Tuple = [
      Math.max(triangle[0][0], triangle[1][0], triangle[2][0]),
      Math.max(triangle[0][1], triangle[1][1], triangle[2][1]),
      Math.max(triangle[0][2], triangle[1][2], triangle[2][2]),
    ];
    records.push({ triangle, minimum, maximum });
  }
  return { records, skippedTriangleCount };
}

function faceAxes(axis: CartesianAxis): readonly [CartesianAxis, CartesianAxis] {
  if (axis === 0) return [1, 2];
  if (axis === 1) return [0, 2];
  return [0, 1];
}

function planeCoordinate(
  axis: CartesianAxis,
  planeIndex: number,
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
): number {
  const count = dimensions[axis];
  return worldMinimum[axis]
    + (worldMaximum[axis] - worldMinimum[axis]) * (planeIndex / count);
}

function faceIndex(
  axis: CartesianAxis,
  planeIndex: number,
  uIndex: number,
  vIndex: number,
  dimensions: readonly [number, number, number],
): number {
  const [nx, ny] = dimensions;
  if (axis === 0) return planeIndex + (nx + 1) * (uIndex + ny * vIndex);
  if (axis === 1) return uIndex + nx * (planeIndex + (ny + 1) * vIndex);
  return uIndex + nx * (vIndex + dimensions[1] * planeIndex);
}

function faceArrayLength(
  axis: CartesianAxis,
  dimensions: readonly [number, number, number],
): number {
  const [nx, ny, nz] = dimensions;
  if (axis === 0) return (nx + 1) * ny * nz;
  if (axis === 1) return nx * (ny + 1) * nz;
  return nx * ny * (nz + 1);
}

function createDomainFaceRectangle(
  axis: CartesianAxis,
  plane: number,
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
): AxisAlignedFaceRectangle {
  const [uAxis, vAxis] = faceAxes(axis);
  return {
    axis,
    plane,
    minimumU: worldMinimum[uAxis],
    maximumU: worldMaximum[uAxis],
    minimumV: worldMinimum[vAxis],
    maximumV: worldMaximum[vAxis],
  };
}

function snapKey(point: Vec2Tuple, tolerance: number): string {
  return `${Math.round(point[0] / tolerance)},${Math.round(point[1] / tolerance)}`;
}

function polygonBoundingBox(polygon: Vec2Tuple[]): {
  minimumU: number;
  maximumU: number;
  minimumV: number;
  maximumV: number;
} {
  let minimumU = Number.POSITIVE_INFINITY;
  let maximumU = Number.NEGATIVE_INFINITY;
  let minimumV = Number.POSITIVE_INFINITY;
  let maximumV = Number.NEGATIVE_INFINITY;
  for (const point of polygon) {
    minimumU = Math.min(minimumU, point[0]);
    maximumU = Math.max(maximumU, point[0]);
    minimumV = Math.min(minimumV, point[1]);
    maximumV = Math.max(maximumV, point[1]);
  }
  return { minimumU, maximumU, minimumV, maximumV };
}

function pointOnSegment(
  point: Vec2Tuple,
  a: Vec2Tuple,
  b: Vec2Tuple,
  epsilon: number,
): boolean {
  const cross = (point[0] - a[0]) * (b[1] - a[1])
    - (point[1] - a[1]) * (b[0] - a[0]);
  if (Math.abs(cross) > epsilon) return false;
  const dot = (point[0] - a[0]) * (point[0] - b[0])
    + (point[1] - a[1]) * (point[1] - b[1]);
  return dot <= epsilon;
}

function pointInPolygon(point: Vec2Tuple, polygon: Vec2Tuple[], epsilon: number): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[previous];
    const b = polygon[index];
    if (pointOnSegment(point, a, b, epsilon)) return true;
    const crosses = ((a[1] > point[1]) !== (b[1] > point[1]))
      && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0];
    if (crosses) inside = !inside;
  }
  return inside;
}

function polygonCentroid(polygon: Vec2Tuple[]): Vec2Tuple {
  let twiceArea = 0;
  let x = 0;
  let y = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    const cross = current[0] * next[1] - next[0] * current[1];
    twiceArea += cross;
    x += (current[0] + next[0]) * cross;
    y += (current[1] + next[1]) * cross;
  }
  if (Math.abs(twiceArea) <= AREA_EPSILON) {
    return [
      polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length,
      polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length,
    ];
  }
  return [x / (3 * twiceArea), y / (3 * twiceArea)];
}

function findInteriorPoint(polygon: Vec2Tuple[], epsilon: number): Vec2Tuple {
  // Prefer a point just inside a boundary edge. For nested contours this keeps
  // an outer loop's classification point close to its own boundary instead of
  // accidentally placing it inside a child hole near the polygon centroid.
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (!(length > epsilon)) continue;
    const midpoint: Vec2Tuple = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
    const offset = Math.max(epsilon * 8, length * 1e-7);
    const nx = -dy / length;
    const ny = dx / length;
    const positive: Vec2Tuple = [midpoint[0] + nx * offset, midpoint[1] + ny * offset];
    if (pointInPolygon(positive, polygon, epsilon)) return positive;
    const negative: Vec2Tuple = [midpoint[0] - nx * offset, midpoint[1] - ny * offset];
    if (pointInPolygon(negative, polygon, epsilon)) return negative;
  }
  const centroid = polygonCentroid(polygon);
  if (pointInPolygon(centroid, polygon, epsilon)) return centroid;
  return polygon[0];
}

function removeConsecutiveDuplicatePoints(
  polygon: Vec2Tuple[],
  epsilon: number,
): Vec2Tuple[] {
  const threshold = epsilon * epsilon;
  const result: Vec2Tuple[] = [];
  for (const point of polygon) {
    if (result.length > 0 && vectorDistanceSquared(result[result.length - 1], point) <= threshold) {
      continue;
    }
    result.push(point);
  }
  if (result.length > 1 && vectorDistanceSquared(result[0], result[result.length - 1]) <= threshold) {
    result.pop();
  }
  return result;
}

function assemblePlaneContours(
  segments: Segment2[],
  coplanarPolygons: Vec2Tuple[][],
  snapTolerance: number,
): PlaneContours {
  interface MutableNode {
    id: number;
    key: string;
    sumU: number;
    sumV: number;
    count: number;
    point: Vec2Tuple;
    edgeIds: number[];
    maximumSnapError: number;
  }
  interface Edge {
    id: number;
    a: number;
    b: number;
  }

  const nodesByKey = new Map<string, MutableNode>();
  const nodes: MutableNode[] = [];
  const edges: Edge[] = [];
  const edgeKeys = new Set<string>();
  let duplicateSegmentCount = 0;
  let degenerateSegmentCount = 0;

  const getNode = (point: Vec2Tuple): MutableNode => {
    const key = snapKey(point, snapTolerance);
    let node = nodesByKey.get(key);
    if (!node) {
      node = {
        id: nodes.length,
        key,
        sumU: point[0],
        sumV: point[1],
        count: 1,
        point,
        edgeIds: [],
        maximumSnapError: 0,
      };
      nodesByKey.set(key, node);
      nodes.push(node);
      return node;
    }
    const previousPoint = node.point;
    node.sumU += point[0];
    node.sumV += point[1];
    node.count += 1;
    node.point = [node.sumU / node.count, node.sumV / node.count];
    node.maximumSnapError = Math.max(
      node.maximumSnapError,
      Math.sqrt(vectorDistanceSquared(previousPoint, point)),
    );
    return node;
  };

  for (const segment of segments) {
    const startNode = getNode(segment.start);
    const endNode = getNode(segment.end);
    if (startNode.id === endNode.id) {
      degenerateSegmentCount += 1;
      continue;
    }
    const edgeKey = startNode.id < endNode.id
      ? `${startNode.id}:${endNode.id}`
      : `${endNode.id}:${startNode.id}`;
    if (edgeKeys.has(edgeKey)) {
      duplicateSegmentCount += 1;
      continue;
    }
    edgeKeys.add(edgeKey);
    const edge: Edge = { id: edges.length, a: startNode.id, b: endNode.id };
    edges.push(edge);
    startNode.edgeIds.push(edge.id);
    endNode.edgeIds.push(edge.id);
  }

  const visitedEdges = new Uint8Array(edges.length);
  const loops: Vec2Tuple[][] = [];
  let openChainComponentCount = 0;
  let nonManifoldNodeCount = 0;

  for (const node of nodes) {
    if (node.edgeIds.length > 2) nonManifoldNodeCount += 1;
  }

  for (const edge of edges) {
    if (visitedEdges[edge.id] !== 0) continue;
    const componentEdges: number[] = [];
    const componentNodes = new Set<number>();
    const stack = [edge.id];
    while (stack.length > 0) {
      const edgeId = stack.pop()!;
      if (visitedEdges[edgeId] !== 0) continue;
      visitedEdges[edgeId] = 1;
      componentEdges.push(edgeId);
      const current = edges[edgeId];
      componentNodes.add(current.a);
      componentNodes.add(current.b);
      for (const nodeId of [current.a, current.b]) {
        for (const adjacent of nodes[nodeId].edgeIds) {
          if (visitedEdges[adjacent] === 0) stack.push(adjacent);
        }
      }
    }

    const closed = [...componentNodes].every((nodeId) => nodes[nodeId].edgeIds.length === 2);
    if (!closed) {
      openChainComponentCount += 1;
      continue;
    }

    const componentEdgeSet = new Set(componentEdges);
    const startNodeId = Math.min(...componentNodes);
    const polygon: Vec2Tuple[] = [nodes[startNodeId].point];
    let currentNodeId = startNodeId;
    let previousEdgeId = -1;
    let guard = componentEdges.length + 2;
    while (guard > 0) {
      guard -= 1;
      const nextEdgeId = nodes[currentNodeId].edgeIds.find(
        (candidate) => candidate !== previousEdgeId && componentEdgeSet.has(candidate),
      );
      if (nextEdgeId === undefined) break;
      const nextEdge = edges[nextEdgeId];
      const nextNodeId = nextEdge.a === currentNodeId ? nextEdge.b : nextEdge.a;
      if (nextNodeId === startNodeId) break;
      polygon.push(nodes[nextNodeId].point);
      previousEdgeId = nextEdgeId;
      currentNodeId = nextNodeId;
    }
    const clean = removeConsecutiveDuplicatePoints(polygon, snapTolerance);
    if (clean.length >= 3 && polygonArea2D(clean) > AREA_EPSILON) loops.push(clean);
    else openChainComponentCount += 1;
  }

  return {
    loops,
    coplanarPolygons,
    metrics: {
      rawSegmentCount: segments.length,
      uniqueSegmentCount: edges.length,
      duplicateSegmentCount,
      degenerateSegmentCount,
      coplanarTriangleCount: coplanarPolygons.length,
      closedLoopCount: loops.length,
      openChainComponentCount,
      nonManifoldNodeCount,
      snappedNodeCount: nodes.length,
      maximumNodeSnapError: nodes.reduce(
        (maximum, node) => Math.max(maximum, node.maximumSnapError),
        0,
      ),
    },
  };
}

function faceCellRange(
  minimum: number,
  maximum: number,
  axisMinimum: number,
  axisMaximum: number,
  count: number,
): readonly [number, number] | null {
  const extent = axisMaximum - axisMinimum;
  if (!(extent > MINIMUM_EXTENT)) return null;
  const scaledMinimum = (minimum - axisMinimum) / extent * count;
  const scaledMaximum = (maximum - axisMinimum) / extent * count;
  const start = Math.max(0, Math.min(count - 1, Math.floor(scaledMinimum - 1e-10)));
  const end = Math.max(0, Math.min(count - 1, Math.floor(scaledMaximum + 1e-10)));
  return start <= end ? [start, end] : null;
}

function accumulatePolygonCoverage(
  blockedFractions: Float64Array,
  polygon: Vec2Tuple[],
  sign: number,
  axis: CartesianAxis,
  planeIndex: number,
  plane: number,
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
): void {
  const [uAxis, vAxis] = faceAxes(axis);
  const uCount = dimensions[uAxis];
  const vCount = dimensions[vAxis];
  const uMinimum = worldMinimum[uAxis];
  const uMaximum = worldMaximum[uAxis];
  const vMinimum = worldMinimum[vAxis];
  const vMaximum = worldMaximum[vAxis];
  const uCellSize = (uMaximum - uMinimum) / uCount;
  const vCellSize = (vMaximum - vMinimum) / vCount;
  const faceArea = uCellSize * vCellSize;
  const bounds = polygonBoundingBox(polygon);
  const uRange = faceCellRange(bounds.minimumU, bounds.maximumU, uMinimum, uMaximum, uCount);
  const vRange = faceCellRange(bounds.minimumV, bounds.maximumV, vMinimum, vMaximum, vCount);
  if (!uRange || !vRange || !(faceArea > 0)) return;

  for (let v = vRange[0]; v <= vRange[1]; v += 1) {
    for (let u = uRange[0]; u <= uRange[1]; u += 1) {
      const face: AxisAlignedFaceRectangle = {
        axis,
        plane,
        minimumU: uMinimum + u * uCellSize,
        maximumU: uMinimum + (u + 1) * uCellSize,
        minimumV: vMinimum + v * vCellSize,
        maximumV: vMinimum + (v + 1) * vCellSize,
      };
      const clipped = clipPolygonToFaceRectangle(polygon, face);
      const area = polygonArea2D(clipped);
      if (!(area > AREA_EPSILON)) continue;
      const index = faceIndex(axis, planeIndex, u, v, dimensions);
      blockedFractions[index] += sign * area / faceArea;
    }
  }
}


function accumulateBooleanPlaneCoverage(
  blockedFractions: Float64Array,
  legacyBlockedFractions: Float64Array,
  compareLegacy: boolean,
  loops: readonly Vec2Tuple[][],
  coplanarPolygons: readonly Vec2Tuple[][],
  axis: CartesianAxis,
  planeIndex: number,
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
  maximumSegmentPairTests: number,
  segmentPairTestCounter: { value: number },
): PolygonBooleanPlaneMetrics {
  const [uAxis, vAxis] = faceAxes(axis);
  const uCount = dimensions[uAxis];
  const vCount = dimensions[vAxis];
  const uMinimum = worldMinimum[uAxis];
  const uMaximum = worldMaximum[uAxis];
  const vMinimum = worldMinimum[vAxis];
  const vMaximum = worldMaximum[vAxis];
  const uCellSize = (uMaximum - uMinimum) / uCount;
  const vCellSize = (vMaximum - vMinimum) / vCount;
  const faceArea = uCellSize * vCellSize;
  const localFaceCount = uCount * vCount;
  const parityCandidates: Array<Vec2Tuple[][] | undefined> = new Array(localFaceCount);
  const unionCandidates: Array<Vec2Tuple[][] | undefined> = new Array(localFaceCount);

  const addCandidates = (
    polygon: Vec2Tuple[],
    target: Array<Vec2Tuple[][] | undefined>,
  ): void => {
    const bounds = polygonBoundingBox(polygon);
    const uRange = faceCellRange(
      bounds.minimumU,
      bounds.maximumU,
      uMinimum,
      uMaximum,
      uCount,
    );
    const vRange = faceCellRange(
      bounds.minimumV,
      bounds.maximumV,
      vMinimum,
      vMaximum,
      vCount,
    );
    if (!uRange || !vRange) return;
    for (let v = vRange[0]; v <= vRange[1]; v += 1) {
      for (let u = uRange[0]; u <= uRange[1]; u += 1) {
        const localIndex = u + v * uCount;
        const candidates = target[localIndex] ?? [];
        candidates.push(polygon);
        target[localIndex] = candidates;
      }
    }
  };

  for (const loop of loops) addCandidates(loop, parityCandidates);
  for (const polygon of coplanarPolygons) addCandidates(polygon, unionCandidates);

  const metrics: PolygonBooleanPlaneMetrics = {
    polygonBooleanFaceCount: 0,
    polygonBooleanSegmentCount: 0,
    polygonBooleanSegmentPairTests: 0,
    polygonBooleanSegmentIntersectionCount: 0,
    polygonBooleanXEventCount: 0,
    polygonBooleanSlabCount: 0,
    polygonBooleanYIntervalTestCount: 0,
    coplanarOverlapFaceCount: 0,
    coplanarUnionAreaSaved: 0,
    contourCoplanarOverlapArea: 0,
    maximumPolygonsPerBooleanFace: 0,
    legacyBooleanDifferenceFaceCount: 0,
    legacyBooleanAbsoluteDifferenceSum: 0,
    maximumLegacyBooleanAbsoluteDifference: 0,
  };

  if (!(faceArea > 0)) return metrics;
  for (let localIndex = 0; localIndex < localFaceCount; localIndex += 1) {
    const parity = parityCandidates[localIndex] ?? [];
    const union = unionCandidates[localIndex] ?? [];
    if (parity.length === 0 && union.length === 0) continue;
    const u = localIndex % uCount;
    const v = Math.floor(localIndex / uCount);
    const rectangle = {
      minimumX: uMinimum + u * uCellSize,
      maximumX: uMinimum + (u + 1) * uCellSize,
      minimumY: vMinimum + v * vCellSize,
      maximumY: vMinimum + (v + 1) * vCellSize,
    };
    const globalIndex = faceIndex(axis, planeIndex, u, v, dimensions);
    let blocked = 0;
    let segmentCount = 0;
    let segmentPairTests = 0;
    let segmentIntersectionCount = 0;
    let xEventCount = 0;
    let slabCount = 0;
    let yIntervalTestCount = 0;
    let unionOverlapArea = 0;
    let parityUnionOverlapArea = 0;

    // Common contour-only planes can contain hundreds of thousands of cells.
    // Avoid allocating the generic Boolean request/metrics objects when one
    // clipped polygon is mathematically sufficient.
    if ((parity.length === 1 && union.length === 0) || (parity.length === 0 && union.length === 1)) {
      const face: AxisAlignedFaceRectangle = {
        axis,
        plane: worldMinimum[axis] + planeIndex
          * ((worldMaximum[axis] - worldMinimum[axis]) / dimensions[axis]),
        minimumU: rectangle.minimumX,
        maximumU: rectangle.maximumX,
        minimumV: rectangle.minimumY,
        maximumV: rectangle.maximumY,
      };
      const source = parity.length === 1 ? parity[0] : union[0];
      const clipped = clipPolygonToFaceRectangle(source, face);
      const area = polygonArea2D(clipped);
      blocked = clampUnit(area / faceArea);
      segmentCount = area > AREA_EPSILON ? clipped.length : 0;
    } else {
      const remainingBudget = Math.max(
        0,
        maximumSegmentPairTests - segmentPairTestCounter.value,
      );
      const result = measurePolygonBooleanArea({
        rectangle,
        parityPolygons: parity,
        unionPolygons: union,
        maximumSegmentPairTests: remainingBudget,
      });
      segmentPairTestCounter.value += result.metrics.segmentPairTests;
      blocked = clampUnit(result.area / faceArea);
      segmentCount = result.metrics.segmentCount;
      segmentPairTests = result.metrics.segmentPairTests;
      segmentIntersectionCount = result.metrics.segmentIntersectionCount;
      xEventCount = result.metrics.xEventCount;
      slabCount = result.metrics.slabCount;
      yIntervalTestCount = result.metrics.yIntervalTestCount;
      unionOverlapArea = result.metrics.unionOverlapArea;
      parityUnionOverlapArea = result.metrics.parityUnionOverlapArea;
    }
    blockedFractions[globalIndex] = blocked;

    metrics.polygonBooleanFaceCount += 1;
    metrics.polygonBooleanSegmentCount += segmentCount;
    metrics.polygonBooleanSegmentPairTests += segmentPairTests;
    metrics.polygonBooleanSegmentIntersectionCount += segmentIntersectionCount;
    metrics.polygonBooleanXEventCount += xEventCount;
    metrics.polygonBooleanSlabCount += slabCount;
    metrics.polygonBooleanYIntervalTestCount += yIntervalTestCount;
    metrics.maximumPolygonsPerBooleanFace = Math.max(
      metrics.maximumPolygonsPerBooleanFace,
      parity.length + union.length,
    );
    if (unionOverlapArea > AREA_EPSILON) {
      metrics.coplanarOverlapFaceCount += 1;
      metrics.coplanarUnionAreaSaved += unionOverlapArea;
    }
    metrics.contourCoplanarOverlapArea += parityUnionOverlapArea;

    if (compareLegacy) {
      const legacy = clampUnit(legacyBlockedFractions[globalIndex]);
      const difference = Math.abs(legacy - blocked);
      metrics.legacyBooleanAbsoluteDifferenceSum += difference;
      metrics.maximumLegacyBooleanAbsoluteDifference = Math.max(
        metrics.maximumLegacyBooleanAbsoluteDifference,
        difference,
      );
      if (difference > 1e-8) metrics.legacyBooleanDifferenceFaceCount += 1;
    }
  }
  return metrics;
}

function candidatePlaneRange(
  record: TriangleRecord,
  axis: CartesianAxis,
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
  epsilon: number,
): readonly [number, number] | null {
  const count = dimensions[axis];
  const extent = worldMaximum[axis] - worldMinimum[axis];
  const minimum = (record.minimum[axis] - epsilon - worldMinimum[axis]) / extent * count;
  const maximum = (record.maximum[axis] + epsilon - worldMinimum[axis]) / extent * count;
  const first = Math.max(0, Math.min(count, Math.ceil(minimum - 1e-10)));
  const last = Math.max(0, Math.min(count, Math.floor(maximum + 1e-10)));
  return first <= last ? [first, last] : null;
}

function buildAxisFractions(
  axis: CartesianAxis,
  records: TriangleRecord[],
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
  snapTolerance: number,
  maximumTrianglePlaneTests: number,
  trianglePlaneTestCounter: { value: number },
  maximumPolygonBooleanSegmentPairTests: number,
  polygonBooleanSegmentPairTestCounter: { value: number },
): { openFractions: Float32Array; metrics: GeometricFaceAxisMetrics } {
  const planeCount = dimensions[axis] + 1;
  const planeCandidates: number[][] = Array.from({ length: planeCount }, () => []);
  for (let triangleIndex = 0; triangleIndex < records.length; triangleIndex += 1) {
    const range = candidatePlaneRange(
      records[triangleIndex],
      axis,
      dimensions,
      worldMinimum,
      worldMaximum,
      snapTolerance,
    );
    if (!range) continue;
    for (let planeIndex = range[0]; planeIndex <= range[1]; planeIndex += 1) {
      planeCandidates[planeIndex].push(triangleIndex);
      trianglePlaneTestCounter.value += 1;
      if (trianglePlaneTestCounter.value > maximumTrianglePlaneTests) {
        throw new Error(
          `Budget de référence géométrique dépassé : plus de ${maximumTrianglePlaneTests.toLocaleString('fr-FR')} tests triangle/plan.`,
        );
      }
    }
  }

  const blockedFractions = new Float64Array(faceArrayLength(axis, dimensions));
  const legacyBlockedFractions = new Float64Array(blockedFractions.length);
  const aggregate = {
    rawSegmentCount: 0,
    uniqueSegmentCount: 0,
    duplicateSegmentCount: 0,
    degenerateSegmentCount: 0,
    coplanarTriangleCount: 0,
    closedLoopCount: 0,
    openChainComponentCount: 0,
    nonManifoldNodeCount: 0,
    snappedNodeCount: 0,
    maximumNodeSnapError: 0,
  };
  const polygonBooleanAggregate: PolygonBooleanPlaneMetrics = {
    polygonBooleanFaceCount: 0,
    polygonBooleanSegmentCount: 0,
    polygonBooleanSegmentPairTests: 0,
    polygonBooleanSegmentIntersectionCount: 0,
    polygonBooleanXEventCount: 0,
    polygonBooleanSlabCount: 0,
    polygonBooleanYIntervalTestCount: 0,
    coplanarOverlapFaceCount: 0,
    coplanarUnionAreaSaved: 0,
    contourCoplanarOverlapArea: 0,
    maximumPolygonsPerBooleanFace: 0,
    legacyBooleanDifferenceFaceCount: 0,
    legacyBooleanAbsoluteDifferenceSum: 0,
    maximumLegacyBooleanAbsoluteDifference: 0,
  };

  for (let planeIndex = 0; planeIndex < planeCount; planeIndex += 1) {
    const plane = planeCoordinate(axis, planeIndex, dimensions, worldMinimum, worldMaximum);
    const domainFace = createDomainFaceRectangle(axis, plane, worldMinimum, worldMaximum);
    const segments: Segment2[] = [];
    const coplanarPolygons: Vec2Tuple[][] = [];
    for (const triangleIndex of planeCandidates[planeIndex]) {
      const intersection = intersectTriangleWithFaceRectangle(
        records[triangleIndex].triangle,
        domainFace,
        snapTolerance,
      );
      if (intersection.kind === 'segment') {
        segments.push({ start: intersection.start, end: intersection.end });
      } else if (intersection.kind === 'coplanar-polygon') {
        coplanarPolygons.push(intersection.vertices);
      }
    }
    const contours = assemblePlaneContours(segments, coplanarPolygons, snapTolerance);
    for (const key of Object.keys(aggregate) as Array<keyof typeof aggregate>) {
      if (key === 'maximumNodeSnapError') {
        aggregate[key] = Math.max(aggregate[key], contours.metrics[key]);
      } else {
        aggregate[key] += contours.metrics[key];
      }
    }

    const loopInfos = contours.loops.map((vertices) => ({
      vertices,
      bounds: polygonBoundingBox(vertices),
      interiorPoint: findInteriorPoint(vertices, snapTolerance),
      depth: 0,
    }));
    for (const current of loopInfos) {
      let depth = 0;
      for (const candidate of loopInfos) {
        if (candidate === current) continue;
        const point = current.interiorPoint;
        if (
          point[0] < candidate.bounds.minimumU - snapTolerance
          || point[0] > candidate.bounds.maximumU + snapTolerance
          || point[1] < candidate.bounds.minimumV - snapTolerance
          || point[1] > candidate.bounds.maximumV + snapTolerance
        ) continue;
        if (pointInPolygon(point, candidate.vertices, snapTolerance)) depth += 1;
      }
      current.depth = depth;
    }

    // The legacy signed/clamped path can differ from the Boolean result only
    // when coplanar patches are present. Avoid a complete second clipping pass
    // on the overwhelmingly common contour-only planes.
    const compareLegacy = contours.coplanarPolygons.length > 0;
    if (compareLegacy) {
      for (const loop of loopInfos) {
        accumulatePolygonCoverage(
          legacyBlockedFractions,
          loop.vertices,
          loop.depth % 2 === 0 ? 1 : -1,
          axis,
          planeIndex,
          plane,
          dimensions,
          worldMinimum,
          worldMaximum,
        );
      }
      for (const polygon of contours.coplanarPolygons) {
        accumulatePolygonCoverage(
          legacyBlockedFractions,
          polygon,
          1,
          axis,
          planeIndex,
          plane,
          dimensions,
          worldMinimum,
          worldMaximum,
        );
      }
    }
    const booleanMetrics = accumulateBooleanPlaneCoverage(
      blockedFractions,
      legacyBlockedFractions,
      compareLegacy,
      contours.loops,
      contours.coplanarPolygons,
      axis,
      planeIndex,
      dimensions,
      worldMinimum,
      worldMaximum,
      maximumPolygonBooleanSegmentPairTests,
      polygonBooleanSegmentPairTestCounter,
    );
    for (const key of Object.keys(polygonBooleanAggregate) as Array<keyof PolygonBooleanPlaneMetrics>) {
      if (
        key === 'maximumPolygonsPerBooleanFace'
        || key === 'maximumLegacyBooleanAbsoluteDifference'
      ) {
        polygonBooleanAggregate[key] = Math.max(
          polygonBooleanAggregate[key],
          booleanMetrics[key],
        );
      } else {
        polygonBooleanAggregate[key] += booleanMetrics[key];
      }
    }
  }

  const openFractions = new Float32Array(blockedFractions.length);
  let fullyOpenFaceCount = 0;
  let partiallyOpenFaceCount = 0;
  let fullyClosedFaceCount = 0;
  let openSum = 0;
  for (let index = 0; index < blockedFractions.length; index += 1) {
    const open = 1 - clampUnit(blockedFractions[index]);
    openFractions[index] = open;
    openSum += open;
    if (open <= FRACTION_EPSILON) fullyClosedFaceCount += 1;
    else if (open >= 1 - FRACTION_EPSILON) fullyOpenFaceCount += 1;
    else partiallyOpenFaceCount += 1;
  }

  return {
    openFractions,
    metrics: {
      axis,
      planeCount,
      trianglePlaneTests: planeCandidates.reduce((sum, candidates) => sum + candidates.length, 0),
      ...aggregate,
      faceCount: openFractions.length,
      fullyOpenFaceCount,
      partiallyOpenFaceCount,
      fullyClosedFaceCount,
      meanOpenFraction: openFractions.length > 0 ? openSum / openFractions.length : 1,
      polygonBooleanFaceCount: polygonBooleanAggregate.polygonBooleanFaceCount,
      polygonBooleanSegmentCount: polygonBooleanAggregate.polygonBooleanSegmentCount,
      polygonBooleanSegmentPairTests: polygonBooleanAggregate.polygonBooleanSegmentPairTests,
      polygonBooleanSegmentIntersectionCount:
        polygonBooleanAggregate.polygonBooleanSegmentIntersectionCount,
      polygonBooleanXEventCount: polygonBooleanAggregate.polygonBooleanXEventCount,
      polygonBooleanSlabCount: polygonBooleanAggregate.polygonBooleanSlabCount,
      polygonBooleanYIntervalTestCount:
        polygonBooleanAggregate.polygonBooleanYIntervalTestCount,
      coplanarOverlapFaceCount: polygonBooleanAggregate.coplanarOverlapFaceCount,
      coplanarUnionAreaSaved: polygonBooleanAggregate.coplanarUnionAreaSaved,
      contourCoplanarOverlapArea: polygonBooleanAggregate.contourCoplanarOverlapArea,
      maximumPolygonsPerBooleanFace: polygonBooleanAggregate.maximumPolygonsPerBooleanFace,
      legacyBooleanDifferenceFaceCount:
        polygonBooleanAggregate.legacyBooleanDifferenceFaceCount,
      meanLegacyBooleanAbsoluteDifference:
        polygonBooleanAggregate.polygonBooleanFaceCount > 0
          ? polygonBooleanAggregate.legacyBooleanAbsoluteDifferenceSum
            / polygonBooleanAggregate.polygonBooleanFaceCount
          : 0,
      maximumLegacyBooleanAbsoluteDifference:
        polygonBooleanAggregate.maximumLegacyBooleanAbsoluteDifference,
    },
  };
}

export function buildGeometricFaceFractionField(
  request: GeometricFaceFractionRequest,
): GeometricFaceFractionField {
  const started = performance.now();
  const dimensions = sanitizeDimensions(request.dimensions);
  const worldMinimum = sanitizeTuple3(request.worldMinimum, 'worldMinimum');
  const worldMaximum = sanitizeTuple3(request.worldMaximum, 'worldMaximum');
  for (let axis = 0; axis < 3; axis += 1) {
    if (!(worldMaximum[axis] - worldMinimum[axis] > MINIMUM_EXTENT)) {
      throw new Error(`Le domaine géométrique doit avoir une étendue positive sur l’axe ${axis}.`);
    }
  }
  const cellSize: [number, number, number] = [
    (worldMaximum[0] - worldMinimum[0]) / dimensions[0],
    (worldMaximum[1] - worldMinimum[1]) / dimensions[1],
    (worldMaximum[2] - worldMinimum[2]) / dimensions[2],
  ];
  const snapTolerance = Math.max(
    1e-9,
    Math.min(...cellSize) * Math.max(1e-9, finite(request.snapTolerance, 1e-6)),
  );
  const maximumTrianglePlaneTests = Math.max(
    1_000,
    Math.round(finite(request.maximumTrianglePlaneTests, DEFAULT_MAXIMUM_TRIANGLE_PLANE_TESTS)),
  );
  const maximumPolygonBooleanSegmentPairTests = Math.max(
    1_000,
    Math.round(finite(
      request.maximumPolygonBooleanSegmentPairTests,
      DEFAULT_MAXIMUM_POLYGON_BOOLEAN_SEGMENT_PAIR_TESTS,
    )),
  );
  const { records, skippedTriangleCount } = createTriangleRecords(request.triangles);
  const counter = { value: 0 };
  const polygonBooleanCounter = { value: 0 };
  const x = buildAxisFractions(
    0,
    records,
    dimensions,
    worldMinimum,
    worldMaximum,
    snapTolerance,
    maximumTrianglePlaneTests,
    counter,
    maximumPolygonBooleanSegmentPairTests,
    polygonBooleanCounter,
  );
  const y = buildAxisFractions(
    1,
    records,
    dimensions,
    worldMinimum,
    worldMaximum,
    snapTolerance,
    maximumTrianglePlaneTests,
    counter,
    maximumPolygonBooleanSegmentPairTests,
    polygonBooleanCounter,
  );
  const z = buildAxisFractions(
    2,
    records,
    dimensions,
    worldMinimum,
    worldMaximum,
    snapTolerance,
    maximumTrianglePlaneTests,
    counter,
    maximumPolygonBooleanSegmentPairTests,
    polygonBooleanCounter,
  );
  const axes = [x.metrics, y.metrics, z.metrics] as const;
  const totalFaceCount = axes.reduce((sum, axis) => sum + axis.faceCount, 0);
  const fullyOpenFaceCount = axes.reduce((sum, axis) => sum + axis.fullyOpenFaceCount, 0);
  const partiallyOpenFaceCount = axes.reduce((sum, axis) => sum + axis.partiallyOpenFaceCount, 0);
  const fullyClosedFaceCount = axes.reduce((sum, axis) => sum + axis.fullyClosedFaceCount, 0);
  const closedLoopCount = axes.reduce((sum, axis) => sum + axis.closedLoopCount, 0);
  const openChainComponentCount = axes.reduce(
    (sum, axis) => sum + axis.openChainComponentCount,
    0,
  );
  const nonManifoldNodeCount = axes.reduce((sum, axis) => sum + axis.nonManifoldNodeCount, 0);
  const coplanarTriangleCount = axes.reduce((sum, axis) => sum + axis.coplanarTriangleCount, 0);
  const polygonBooleanFaceCount = axes.reduce(
    (sum, axis) => sum + axis.polygonBooleanFaceCount,
    0,
  );
  const coplanarOverlapFaceCount = axes.reduce(
    (sum, axis) => sum + axis.coplanarOverlapFaceCount,
    0,
  );
  const coplanarUnionAreaSaved = axes.reduce(
    (sum, axis) => sum + axis.coplanarUnionAreaSaved,
    0,
  );
  const contourCoplanarOverlapArea = axes.reduce(
    (sum, axis) => sum + axis.contourCoplanarOverlapArea,
    0,
  );
  const maximumPolygonsPerBooleanFace = axes.reduce(
    (maximum, axis) => Math.max(maximum, axis.maximumPolygonsPerBooleanFace),
    0,
  );
  const legacyBooleanDifferenceFaceCount = axes.reduce(
    (sum, axis) => sum + axis.legacyBooleanDifferenceFaceCount,
    0,
  );
  const meanLegacyBooleanAbsoluteDifference = polygonBooleanFaceCount > 0
    ? axes.reduce(
        (sum, axis) => sum
          + axis.meanLegacyBooleanAbsoluteDifference * axis.polygonBooleanFaceCount,
        0,
      ) / polygonBooleanFaceCount
    : 0;
  const maximumLegacyBooleanAbsoluteDifference = axes.reduce(
    (maximum, axis) => Math.max(maximum, axis.maximumLegacyBooleanAbsoluteDifference),
    0,
  );
  const meanOpenFraction = totalFaceCount > 0
    ? axes.reduce((sum, axis) => sum + axis.meanOpenFraction * axis.faceCount, 0) / totalFaceCount
    : 1;
  const warnings: string[] = [];
  if (skippedTriangleCount > 0) {
    warnings.push(`${skippedTriangleCount.toLocaleString('fr-FR')} triangle(s) non fini(s) ou dégénéré(s) ignoré(s).`);
  }
  if (openChainComponentCount > 0) {
    warnings.push(
      `${openChainComponentCount.toLocaleString('fr-FR')} composante(s) d’intersection ouverte(s) : `
      + 'la référence n’est pas fiable pour un mesh ouvert, non-manifold ou coupé par le domaine.',
    );
  }
  if (nonManifoldNodeCount > 0) {
    warnings.push(
      `${nonManifoldNodeCount.toLocaleString('fr-FR')} nœud(s) de contour de degré supérieur à deux détecté(s).`,
    );
  }
  if (coplanarTriangleCount > 0) {
    warnings.push(
      `${coplanarTriangleCount.toLocaleString('fr-FR')} triangle(s) coplanaire(s) traité(s) par union booléenne 2D avec décomposition verticale.`,
    );
  }
  if (coplanarOverlapFaceCount > 0) {
    warnings.push(
      `${coplanarOverlapFaceCount.toLocaleString('fr-FR')} face(s) contenaient des recouvrements coplanaires ; `
      + `${coplanarUnionAreaSaved.toExponential(3)} unité(s)² de double comptage ont été supprimées.`,
    );
  }
  if (legacyBooleanDifferenceFaceCount > 0) {
    warnings.push(
      `${legacyBooleanDifferenceFaceCount.toLocaleString('fr-FR')} face(s) diffèrent de l’ancien accumulateur signé/clampé ; `
      + `écart maximal ${(maximumLegacyBooleanAbsoluteDifference * 100).toFixed(3)} %.`,
    );
  }

  return {
    dimensions,
    openX: x.openFractions,
    openY: y.openFractions,
    openZ: z.openFractions,
    metrics: {
      method: GEOMETRIC_FACE_FRACTION_METHOD,
      polygonBooleanAreaMethod: POLYGON_BOOLEAN_AREA_METHOD,
      triangleCount: records.length,
      skippedTriangleCount,
      dimensions,
      cellSize,
      snapTolerance,
      maximumTrianglePlaneTests,
      maximumPolygonBooleanSegmentPairTests,
      totalTrianglePlaneTests: counter.value,
      totalPolygonBooleanSegmentPairTests: polygonBooleanCounter.value,
      totalFaceCount,
      fullyOpenFaceCount,
      partiallyOpenFaceCount,
      fullyClosedFaceCount,
      meanOpenFraction,
      closedLoopCount,
      openChainComponentCount,
      nonManifoldNodeCount,
      coplanarTriangleCount,
      polygonBooleanFaceCount,
      coplanarOverlapFaceCount,
      coplanarUnionAreaSaved,
      contourCoplanarOverlapArea,
      maximumPolygonsPerBooleanFace,
      legacyBooleanDifferenceFaceCount,
      meanLegacyBooleanAbsoluteDifference,
      maximumLegacyBooleanAbsoluteDifference,
      reliableClosedManifoldReference: skippedTriangleCount === 0
        && openChainComponentCount === 0
        && nonManifoldNodeCount === 0,
      elapsedMilliseconds: performance.now() - started,
      axes,
      warnings,
    },
  };
}

function decodePackedSignedDistance(
  packedField: Uint8Array,
  cellIndex: number,
  distanceBandWorld: number,
): number {
  const encoded = packedField[cellIndex * 4 + 2] / 255;
  return (encoded - 0.5) * 2 * distanceBandWorld;
}

function cellIndex3D(
  x: number,
  y: number,
  z: number,
  dimensions: readonly [number, number, number],
): number {
  return x + y * dimensions[0] + z * dimensions[0] * dimensions[1];
}

export function buildSdfFaceFractionFieldFromPackedSolid(
  packedField: Uint8Array,
  dimensions: readonly [number, number, number],
  worldMinimum: readonly [number, number, number],
  worldMaximum: readonly [number, number, number],
  distanceBandWorld: number,
): Pick<GeometricFaceFractionField, 'dimensions' | 'openX' | 'openY' | 'openZ'> {
  const sanitizedDimensions = sanitizeDimensions(dimensions);
  const minimum = sanitizeTuple3(worldMinimum, 'worldMinimum');
  const maximum = sanitizeTuple3(worldMaximum, 'worldMaximum');
  const [nx, ny, nz] = sanitizedDimensions;
  if (packedField.length !== nx * ny * nz * 4) {
    throw new Error('Le champ solide RGBA8 ne correspond pas aux dimensions fournies.');
  }
  const cellSize: [number, number, number] = [
    (maximum[0] - minimum[0]) / nx,
    (maximum[1] - minimum[1]) / ny,
    (maximum[2] - minimum[2]) / nz,
  ];
  const openX = new Float32Array((nx + 1) * ny * nz);
  const openY = new Float32Array(nx * (ny + 1) * nz);
  const openZ = new Float32Array(nx * ny * (nz + 1));
  const xHalfDiagonal = faceHalfDiagonal(0, cellSize);
  const yHalfDiagonal = faceHalfDiagonal(1, cellSize);
  const zHalfDiagonal = faceHalfDiagonal(2, cellSize);

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let xFace = 0; xFace <= nx; xFace += 1) {
        const leftX = Math.max(0, Math.min(nx - 1, xFace - 1));
        const rightX = Math.max(0, Math.min(nx - 1, xFace));
        const leftDistance = decodePackedSignedDistance(
          packedField,
          cellIndex3D(leftX, y, z, sanitizedDimensions),
          distanceBandWorld,
        );
        const rightDistance = decodePackedSignedDistance(
          packedField,
          cellIndex3D(rightX, y, z, sanitizedDimensions),
          distanceBandWorld,
        );
        openX[faceIndex(0, xFace, y, z, sanitizedDimensions)] = faceOpenFractionFromSignedDistance(
          leftDistance,
          rightDistance,
          xHalfDiagonal,
        );
      }
    }
  }
  for (let z = 0; z < nz; z += 1) {
    for (let yFace = 0; yFace <= ny; yFace += 1) {
      for (let x = 0; x < nx; x += 1) {
        const lowerY = Math.max(0, Math.min(ny - 1, yFace - 1));
        const upperY = Math.max(0, Math.min(ny - 1, yFace));
        const lowerDistance = decodePackedSignedDistance(
          packedField,
          cellIndex3D(x, lowerY, z, sanitizedDimensions),
          distanceBandWorld,
        );
        const upperDistance = decodePackedSignedDistance(
          packedField,
          cellIndex3D(x, upperY, z, sanitizedDimensions),
          distanceBandWorld,
        );
        openY[faceIndex(1, yFace, x, z, sanitizedDimensions)] = faceOpenFractionFromSignedDistance(
          lowerDistance,
          upperDistance,
          yHalfDiagonal,
        );
      }
    }
  }
  for (let zFace = 0; zFace <= nz; zFace += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const backZ = Math.max(0, Math.min(nz - 1, zFace - 1));
        const frontZ = Math.max(0, Math.min(nz - 1, zFace));
        const backDistance = decodePackedSignedDistance(
          packedField,
          cellIndex3D(x, y, backZ, sanitizedDimensions),
          distanceBandWorld,
        );
        const frontDistance = decodePackedSignedDistance(
          packedField,
          cellIndex3D(x, y, frontZ, sanitizedDimensions),
          distanceBandWorld,
        );
        openZ[faceIndex(2, zFace, x, y, sanitizedDimensions)] = faceOpenFractionFromSignedDistance(
          backDistance,
          frontDistance,
          zHalfDiagonal,
        );
      }
    }
  }

  return { dimensions: sanitizedDimensions, openX, openY, openZ };
}

/**
 * Decodes the exact shared-face values consumed by the Volume3D solver from
 * the packed RGBA8 collision-aperture field. RGB store the positive X/Y/Z
 * face of each cell; negative faces reuse the preceding cell so that an
 * internal face is represented once after quantisation.
 */
export function buildSharedFaceFractionFieldFromPackedApertures(
  packedApertures: Uint8Array,
  dimensions: readonly [number, number, number],
): Pick<GeometricFaceFractionField, 'dimensions' | 'openX' | 'openY' | 'openZ'> {
  const sanitizedDimensions = sanitizeDimensions(dimensions);
  const [nx, ny, nz] = sanitizedDimensions;
  if (packedApertures.length !== nx * ny * nz * 4) {
    throw new Error('Le champ d’apertures RGBA8 ne correspond pas aux dimensions fournies.');
  }
  const openX = new Float32Array((nx + 1) * ny * nz);
  const openY = new Float32Array(nx * (ny + 1) * nz);
  const openZ = new Float32Array(nx * ny * (nz + 1));

  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let xFace = 0; xFace <= nx; xFace += 1) {
        const value = xFace === 0
          ? 1
          : packedApertures[cellIndex3D(xFace - 1, y, z, sanitizedDimensions) * 4] / 255;
        openX[faceIndex(0, xFace, y, z, sanitizedDimensions)] = value;
      }
    }
  }
  for (let z = 0; z < nz; z += 1) {
    for (let yFace = 0; yFace <= ny; yFace += 1) {
      for (let x = 0; x < nx; x += 1) {
        const value = yFace === 0
          ? 1
          : packedApertures[cellIndex3D(x, yFace - 1, z, sanitizedDimensions) * 4 + 1] / 255;
        openY[faceIndex(1, yFace, x, z, sanitizedDimensions)] = value;
      }
    }
  }
  for (let zFace = 0; zFace <= nz; zFace += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const value = zFace === 0
          ? 1
          : packedApertures[cellIndex3D(x, y, zFace - 1, sanitizedDimensions) * 4 + 2] / 255;
        openZ[faceIndex(2, zFace, x, y, sanitizedDimensions)] = value;
      }
    }
  }

  return { dimensions: sanitizedDimensions, openX, openY, openZ };
}

function compareAxis(
  axis: CartesianAxis,
  geometric: Float32Array,
  sdf: Float32Array,
): GeometricFaceFractionAxisComparison {
  if (geometric.length !== sdf.length) {
    throw new Error(`Les champs de faces de l’axe ${axis} n’ont pas la même longueur.`);
  }
  let absoluteErrorSum = 0;
  let squaredErrorSum = 0;
  let signedErrorSum = 0;
  let maximumAbsoluteError = 0;
  let geometricPartialFaceCount = 0;
  let sdfPartialFaceCount = 0;
  let binaryClassificationDisagreementCount = 0;
  let partialClassificationDisagreementCount = 0;
  let withinOnePercentCount = 0;
  let withinFivePercentCount = 0;
  const classify = (value: number): 0 | 1 | 2 => (
    value <= FRACTION_EPSILON ? 0 : value >= 1 - FRACTION_EPSILON ? 2 : 1
  );
  for (let index = 0; index < geometric.length; index += 1) {
    const geometricValue = clampUnit(geometric[index]);
    const sdfValue = clampUnit(sdf[index]);
    const error = sdfValue - geometricValue;
    const absoluteError = Math.abs(error);
    absoluteErrorSum += absoluteError;
    squaredErrorSum += error * error;
    signedErrorSum += error;
    maximumAbsoluteError = Math.max(maximumAbsoluteError, absoluteError);
    const geometricClass = classify(geometricValue);
    const sdfClass = classify(sdfValue);
    if (geometricClass === 1) geometricPartialFaceCount += 1;
    if (sdfClass === 1) sdfPartialFaceCount += 1;
    if (
      (geometricClass === 0 && sdfClass === 2)
      || (geometricClass === 2 && sdfClass === 0)
    ) binaryClassificationDisagreementCount += 1;
    if ((geometricClass === 1) !== (sdfClass === 1)) partialClassificationDisagreementCount += 1;
    if (absoluteError <= 0.01) withinOnePercentCount += 1;
    if (absoluteError <= 0.05) withinFivePercentCount += 1;
  }
  const denominator = Math.max(1, geometric.length);
  return {
    axis,
    sampleCount: geometric.length,
    meanAbsoluteError: absoluteErrorSum / denominator,
    rootMeanSquareError: Math.sqrt(squaredErrorSum / denominator),
    maximumAbsoluteError,
    meanSignedError: signedErrorSum / denominator,
    geometricPartialFaceCount,
    sdfPartialFaceCount,
    binaryClassificationDisagreementCount,
    partialClassificationDisagreementCount,
    withinOnePercentCount,
    withinFivePercentCount,
  };
}

function toCandidateAxis(
  axis: GeometricFaceFractionAxisComparison,
): GeometricFaceFractionCandidateAxisComparison {
  return {
    axis: axis.axis,
    sampleCount: axis.sampleCount,
    meanAbsoluteError: axis.meanAbsoluteError,
    rootMeanSquareError: axis.rootMeanSquareError,
    maximumAbsoluteError: axis.maximumAbsoluteError,
    meanSignedError: axis.meanSignedError,
    geometricPartialFaceCount: axis.geometricPartialFaceCount,
    candidatePartialFaceCount: axis.sdfPartialFaceCount,
    binaryClassificationDisagreementCount: axis.binaryClassificationDisagreementCount,
    partialClassificationDisagreementCount: axis.partialClassificationDisagreementCount,
    withinOnePercentCount: axis.withinOnePercentCount,
    withinFivePercentCount: axis.withinFivePercentCount,
  };
}

export function compareGeometricAndCandidateFaceFractions(
  geometric: GeometricFaceFractionField,
  candidate: Pick<GeometricFaceFractionField, 'dimensions' | 'openX' | 'openY' | 'openZ'>,
  candidateMethod: string,
): GeometricFaceFractionCandidateComparison {
  if (geometric.dimensions.some((value, axis) => value !== candidate.dimensions[axis])) {
    throw new Error('Les champs géométrique et candidat doivent partager la même grille.');
  }
  const rawAxes = [
    compareAxis(0, geometric.openX, candidate.openX),
    compareAxis(1, geometric.openY, candidate.openY),
    compareAxis(2, geometric.openZ, candidate.openZ),
  ] as const;
  const axes = rawAxes.map(toCandidateAxis) as unknown as readonly [
    GeometricFaceFractionCandidateAxisComparison,
    GeometricFaceFractionCandidateAxisComparison,
    GeometricFaceFractionCandidateAxisComparison,
  ];
  const faceCount = axes.reduce((sum, axis) => sum + axis.sampleCount, 0);
  const denominator = Math.max(1, faceCount);
  const weighted = (key: keyof GeometricFaceFractionCandidateAxisComparison): number => (
    axes.reduce((sum, axis) => sum + Number(axis[key]) * axis.sampleCount, 0) / denominator
  );
  const geometricPartialFaceCount = axes.reduce(
    (sum, axis) => sum + axis.geometricPartialFaceCount,
    0,
  );
  const candidatePartialFaceCount = axes.reduce(
    (sum, axis) => sum + axis.candidatePartialFaceCount,
    0,
  );
  const binaryClassificationDisagreementCount = axes.reduce(
    (sum, axis) => sum + axis.binaryClassificationDisagreementCount,
    0,
  );
  const partialClassificationDisagreementCount = axes.reduce(
    (sum, axis) => sum + axis.partialClassificationDisagreementCount,
    0,
  );
  const withinOnePercentCount = axes.reduce((sum, axis) => sum + axis.withinOnePercentCount, 0);
  const withinFivePercentCount = axes.reduce((sum, axis) => sum + axis.withinFivePercentCount, 0);
  const warnings = [...geometric.metrics.warnings];
  if (!geometric.metrics.reliableClosedManifoldReference) {
    warnings.push('La comparaison active comprend des contours ouverts ou non-manifold ; interprétation qualitative seulement.');
  }
  if (binaryClassificationDisagreementCount > 0) {
    warnings.push(
      `${binaryClassificationDisagreementCount.toLocaleString('fr-FR')} face(s) présentent un désaccord binaire entre la géométrie et le champ actif.`,
    );
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    method: GEOMETRIC_FACE_FRACTION_METHOD,
    candidateMethod,
    candidateRole: 'active-solver',
    dimensions: geometric.dimensions,
    faceCount,
    meanAbsoluteError: weighted('meanAbsoluteError'),
    rootMeanSquareError: Math.sqrt(
      axes.reduce((sum, axis) => sum + axis.rootMeanSquareError ** 2 * axis.sampleCount, 0)
      / denominator,
    ),
    maximumAbsoluteError: Math.max(...axes.map((axis) => axis.maximumAbsoluteError)),
    meanSignedError: weighted('meanSignedError'),
    geometricPartialFaceCount,
    candidatePartialFaceCount,
    binaryClassificationDisagreementCount,
    partialClassificationDisagreementCount,
    withinOnePercentRatio: withinOnePercentCount / denominator,
    withinFivePercentRatio: withinFivePercentCount / denominator,
    axes,
    interpretation: {
      sharedFaceStorage: true,
      candidateDecodedFromPackedRgba8: true,
      geometricReferenceRequiresClosedManifoldContours: true,
      coplanarOverlapUsesBooleanUnion: true,
      contourCoplanarCombinationUsesBooleanOr: true,
    },
    warnings,
  };
}

export function compareGeometricAndSdfFaceFractions(
  geometric: GeometricFaceFractionField,
  sdf: Pick<GeometricFaceFractionField, 'dimensions' | 'openX' | 'openY' | 'openZ'>,
): GeometricFaceFractionComparison {
  if (geometric.dimensions.some((value, axis) => value !== sdf.dimensions[axis])) {
    throw new Error('Les champs géométrique et SDF doivent partager la même grille.');
  }
  const axes = [
    compareAxis(0, geometric.openX, sdf.openX),
    compareAxis(1, geometric.openY, sdf.openY),
    compareAxis(2, geometric.openZ, sdf.openZ),
  ] as const;
  const faceCount = axes.reduce((sum, axis) => sum + axis.sampleCount, 0);
  const weighted = <Key extends keyof GeometricFaceFractionAxisComparison>(key: Key): number => (
    axes.reduce((sum, axis) => sum + Number(axis[key]) * axis.sampleCount, 0) / Math.max(1, faceCount)
  );
  const geometricPartialFaceCount = axes.reduce(
    (sum, axis) => sum + axis.geometricPartialFaceCount,
    0,
  );
  const sdfPartialFaceCount = axes.reduce((sum, axis) => sum + axis.sdfPartialFaceCount, 0);
  const binaryClassificationDisagreementCount = axes.reduce(
    (sum, axis) => sum + axis.binaryClassificationDisagreementCount,
    0,
  );
  const partialClassificationDisagreementCount = axes.reduce(
    (sum, axis) => sum + axis.partialClassificationDisagreementCount,
    0,
  );
  const withinOnePercentCount = axes.reduce((sum, axis) => sum + axis.withinOnePercentCount, 0);
  const withinFivePercentCount = axes.reduce((sum, axis) => sum + axis.withinFivePercentCount, 0);
  const warnings = [...geometric.metrics.warnings];
  if (!geometric.metrics.reliableClosedManifoldReference) {
    warnings.push('La comparaison comprend des contours ouverts ou non-manifold ; interprétation qualitative seulement.');
  }
  if (binaryClassificationDisagreementCount > 0) {
    warnings.push(
      `${binaryClassificationDisagreementCount.toLocaleString('fr-FR')} face(s) présentent un désaccord binaire ouvert/fermé.`,
    );
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    method: GEOMETRIC_FACE_FRACTION_METHOD,
    sdfMethod: 'decoded-packed-sdf-face-center-v1',
    dimensions: geometric.dimensions,
    faceCount,
    meanAbsoluteError: weighted('meanAbsoluteError'),
    rootMeanSquareError: Math.sqrt(
      axes.reduce((sum, axis) => sum + axis.rootMeanSquareError ** 2 * axis.sampleCount, 0)
      / Math.max(1, faceCount),
    ),
    maximumAbsoluteError: Math.max(...axes.map((axis) => axis.maximumAbsoluteError)),
    meanSignedError: weighted('meanSignedError'),
    geometricPartialFaceCount,
    sdfPartialFaceCount,
    binaryClassificationDisagreementCount,
    partialClassificationDisagreementCount,
    withinOnePercentRatio: withinOnePercentCount / Math.max(1, faceCount),
    withinFivePercentRatio: withinFivePercentCount / Math.max(1, faceCount),
    axes,
    interpretation: {
      sharedFaceStorage: true,
      geometricReferenceRequiresClosedManifoldContours: true,
      coplanarOverlapUsesBooleanUnion: true,
      contourCoplanarCombinationUsesBooleanOr: true,
      sdfDistanceIsDecodedFromRgba8: true,
      runtimeSolverIntegration: true,
    },
    warnings,
  };
}
