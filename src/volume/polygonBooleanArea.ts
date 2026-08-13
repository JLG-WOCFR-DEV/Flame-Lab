import {
  clipPolygonToFaceRectangle,
  polygonArea2D,
  type AxisAlignedFaceRectangle,
  type Vec2Tuple,
} from './geometricFaceClipping.ts';

export const POLYGON_BOOLEAN_AREA_METHOD =
  'vertical-decomposition-even-odd-or-union-v1' as const;

export interface PolygonBooleanRectangle {
  minimumX: number;
  maximumX: number;
  minimumY: number;
  maximumY: number;
}

export interface PolygonBooleanAreaRequest {
  rectangle: PolygonBooleanRectangle;
  /** Closed contours interpreted with an even/odd fill rule. */
  parityPolygons?: readonly (readonly Vec2Tuple[])[];
  /** Closed polygons combined by Boolean union. */
  unionPolygons?: readonly (readonly Vec2Tuple[])[];
  epsilon?: number;
  maximumSegmentPairTests?: number;
  /** Test-only/reference switch that executes the general arrangement path. */
  forceVerticalDecomposition?: boolean;
}

export interface PolygonBooleanAreaMetrics {
  method: typeof POLYGON_BOOLEAN_AREA_METHOD;
  inputParityPolygonCount: number;
  inputUnionPolygonCount: number;
  clippedParityPolygonCount: number;
  clippedUnionPolygonCount: number;
  skippedPolygonCount: number;
  segmentCount: number;
  segmentPairTests: number;
  segmentIntersectionCount: number;
  xEventCount: number;
  slabCount: number;
  yIntervalTestCount: number;
  parityArea: number;
  unionArea: number;
  combinedArea: number;
  unionInputAreaSum: number;
  unionOverlapArea: number;
  parityUnionOverlapArea: number;
}

export interface PolygonBooleanAreaResult {
  area: number;
  metrics: PolygonBooleanAreaMetrics;
}

interface Segment2 {
  a: Vec2Tuple;
  b: Vec2Tuple;
}

const DEFAULT_MAXIMUM_SEGMENT_PAIR_TESTS = 250_000;

export class PolygonBooleanAreaBudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PolygonBooleanAreaBudgetError';
  }
}

function finite(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function sanitizeRectangle(value: PolygonBooleanRectangle): PolygonBooleanRectangle {
  const rectangle = {
    minimumX: finite(value.minimumX),
    maximumX: finite(value.maximumX),
    minimumY: finite(value.minimumY),
    maximumY: finite(value.maximumY),
  };
  if (!(rectangle.maximumX > rectangle.minimumX) || !(rectangle.maximumY > rectangle.minimumY)) {
    throw new Error('Le rectangle du calcul booléen doit avoir une aire strictement positive.');
  }
  return rectangle;
}

function squaredDistance(a: Vec2Tuple, b: Vec2Tuple): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function cleanPolygon(points: Vec2Tuple[], epsilon: number): Vec2Tuple[] {
  const threshold = epsilon * epsilon;
  const deduplicated: Vec2Tuple[] = [];
  for (const point of points) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
    if (
      deduplicated.length > 0
      && squaredDistance(deduplicated[deduplicated.length - 1], point) <= threshold
    ) continue;
    deduplicated.push([point[0], point[1]]);
  }
  if (
    deduplicated.length > 1
    && squaredDistance(deduplicated[0], deduplicated[deduplicated.length - 1]) <= threshold
  ) deduplicated.pop();

  if (deduplicated.length < 3) return [];
  const simplified: Vec2Tuple[] = [];
  for (let index = 0; index < deduplicated.length; index += 1) {
    const previous = deduplicated[(index + deduplicated.length - 1) % deduplicated.length];
    const current = deduplicated[index];
    const next = deduplicated[(index + 1) % deduplicated.length];
    const cross = (current[0] - previous[0]) * (next[1] - current[1])
      - (current[1] - previous[1]) * (next[0] - current[0]);
    const span = Math.max(
      1,
      Math.hypot(current[0] - previous[0], current[1] - previous[1]),
      Math.hypot(next[0] - current[0], next[1] - current[1]),
    );
    if (Math.abs(cross) <= epsilon * span) continue;
    simplified.push(current);
  }
  return simplified.length >= 3 ? simplified : deduplicated;
}

function clipPolygons(
  polygons: readonly (readonly Vec2Tuple[])[],
  rectangle: PolygonBooleanRectangle,
  epsilon: number,
): { polygons: Vec2Tuple[][]; skipped: number; areaSum: number } {
  const face: AxisAlignedFaceRectangle = {
    axis: 0,
    plane: 0,
    minimumU: rectangle.minimumX,
    maximumU: rectangle.maximumX,
    minimumV: rectangle.minimumY,
    maximumV: rectangle.maximumY,
  };
  const result: Vec2Tuple[][] = [];
  let skipped = 0;
  let areaSum = 0;
  for (const source of polygons) {
    const finiteSource = source.reduce<Vec2Tuple[]>((points, point) => {
      if (Number.isFinite(point[0]) && Number.isFinite(point[1])) {
        points.push([point[0], point[1]]);
      }
      return points;
    }, []);
    const clipped = cleanPolygon(clipPolygonToFaceRectangle(finiteSource, face), epsilon);
    const area = polygonArea2D(clipped);
    if (clipped.length < 3 || !(area > epsilon * epsilon)) {
      skipped += 1;
      continue;
    }
    result.push(clipped);
    areaSum += area;
  }
  return { polygons: result, skipped, areaSum };
}

function polygonCanonicalKey(polygon: readonly Vec2Tuple[], epsilon: number): string {
  const quantized = polygon.map((point) => [
    Math.round(point[0] / epsilon),
    Math.round(point[1] / epsilon),
  ] as const);
  const sequences: string[] = [];
  for (const direction of [quantized, [...quantized].reverse()]) {
    for (let offset = 0; offset < direction.length; offset += 1) {
      const sequence: string[] = [];
      for (let index = 0; index < direction.length; index += 1) {
        const point = direction[(offset + index) % direction.length];
        sequence.push(`${point[0]},${point[1]}`);
      }
      sequences.push(sequence.join(';'));
    }
  }
  sequences.sort();
  return sequences[0] ?? '';
}

function deduplicatePolygons(
  polygons: readonly Vec2Tuple[][],
  epsilon: number,
): Vec2Tuple[][] {
  const keys = new Set<string>();
  const result: Vec2Tuple[][] = [];
  for (const polygon of polygons) {
    const key = polygonCanonicalKey(polygon, epsilon);
    if (keys.has(key)) continue;
    keys.add(key);
    result.push(polygon);
  }
  return result;
}

function polygonAveragePoint(polygon: readonly Vec2Tuple[]): Vec2Tuple {
  let x = 0;
  let y = 0;
  for (const point of polygon) {
    x += point[0];
    y += point[1];
  }
  const denominator = Math.max(1, polygon.length);
  return [x / denominator, y / denominator];
}

function signedPolygonAreaTwice(polygon: readonly Vec2Tuple[]): number {
  let sum = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum;
}

function isConvexPolygon(polygon: readonly Vec2Tuple[], epsilon: number): boolean {
  let sign = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    const c = polygon[(index + 2) % polygon.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1])
      - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) <= epsilon) continue;
    const currentSign = Math.sign(cross);
    if (sign !== 0 && currentSign !== sign) return false;
    sign = currentSign;
  }
  return sign !== 0;
}

function polygonSegments(polygons: readonly Vec2Tuple[][]): Segment2[] {
  const segments: Segment2[] = [];
  for (const polygon of polygons) {
    for (let index = 0; index < polygon.length; index += 1) {
      segments.push({ a: polygon[index], b: polygon[(index + 1) % polygon.length] });
    }
  }
  return segments;
}

function cross2(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

function properIntersectionX(a: Segment2, b: Segment2, epsilon: number): number | null {
  const rx = a.b[0] - a.a[0];
  const ry = a.b[1] - a.a[1];
  const sx = b.b[0] - b.a[0];
  const sy = b.b[1] - b.a[1];
  const denominator = cross2(rx, ry, sx, sy);
  if (Math.abs(denominator) <= epsilon) return null;
  const qpx = b.a[0] - a.a[0];
  const qpy = b.a[1] - a.a[1];
  const t = cross2(qpx, qpy, sx, sy) / denominator;
  const u = cross2(qpx, qpy, rx, ry) / denominator;
  if (t <= epsilon || t >= 1 - epsilon || u <= epsilon || u >= 1 - epsilon) return null;
  return a.a[0] + t * rx;
}

function deduplicateSorted(values: number[], epsilon: number): number[] {
  values.sort((a, b) => a - b);
  const result: number[] = [];
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (result.length === 0 || Math.abs(value - result[result.length - 1]) > epsilon) {
      result.push(value);
    }
  }
  return result;
}

function verticalIntersections(segments: readonly Segment2[], x: number, epsilon: number): number[] {
  const values: number[] = [];
  for (const segment of segments) {
    const dx = segment.b[0] - segment.a[0];
    if (Math.abs(dx) <= epsilon) continue;
    const t = (x - segment.a[0]) / dx;
    if (t <= epsilon || t >= 1 - epsilon) continue;
    values.push(segment.a[1] + (segment.b[1] - segment.a[1]) * t);
  }
  return values;
}

function pointOnSegment(point: Vec2Tuple, a: Vec2Tuple, b: Vec2Tuple, epsilon: number): boolean {
  const cross = (point[0] - a[0]) * (b[1] - a[1])
    - (point[1] - a[1]) * (b[0] - a[0]);
  if (Math.abs(cross) > epsilon) return false;
  const dot = (point[0] - a[0]) * (point[0] - b[0])
    + (point[1] - a[1]) * (point[1] - b[1]);
  return dot <= epsilon;
}

function pointInPolygon(point: Vec2Tuple, polygon: readonly Vec2Tuple[], epsilon: number): boolean {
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

function pointInPolygonStrict(
  point: Vec2Tuple,
  polygon: readonly Vec2Tuple[],
  epsilon: number,
): boolean {
  for (let index = 0; index < polygon.length; index += 1) {
    if (pointOnSegment(point, polygon[index], polygon[(index + 1) % polygon.length], epsilon)) {
      return false;
    }
  }
  return pointInPolygon(point, polygon, epsilon);
}

function findPolygonInteriorPoint(
  polygon: readonly Vec2Tuple[],
  epsilon: number,
): Vec2Tuple | null {
  const orientation = Math.sign(signedPolygonAreaTwice(polygon));
  if (orientation === 0) return null;
  const stepScales = [1e-7, 1e-6, 1e-5, 1e-4];
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (!(length > epsilon)) continue;
    const inwardX = orientation > 0 ? -dy / length : dy / length;
    const inwardY = orientation > 0 ? dx / length : -dx / length;
    const middleX = (a[0] + b[0]) * 0.5;
    const middleY = (a[1] + b[1]) * 0.5;
    for (const scale of stepScales) {
      const step = Math.max(epsilon * 8, length * scale);
      const point: Vec2Tuple = [middleX + inwardX * step, middleY + inwardY * step];
      if (pointInPolygonStrict(point, polygon, epsilon)) return point;
    }
  }
  const average = polygonAveragePoint(polygon);
  return pointInPolygonStrict(average, polygon, epsilon) ? average : null;
}

function polygonsHaveDisjointInteriors(
  polygons: readonly Vec2Tuple[][],
  epsilon: number,
): boolean {
  const interiorPoints = polygons.map((polygon) => findPolygonInteriorPoint(polygon, epsilon));
  if (interiorPoints.some((point) => point === null)) return false;
  for (let left = 0; left < polygons.length; left += 1) {
    for (let right = left + 1; right < polygons.length; right += 1) {
      const a = polygons[left];
      const b = polygons[right];
      if (a.some((point) => pointInPolygonStrict(point, b, epsilon))) return false;
      if (b.some((point) => pointInPolygonStrict(point, a, epsilon))) return false;
      if (pointInPolygonStrict(interiorPoints[left] as Vec2Tuple, b, epsilon)) return false;
      if (pointInPolygonStrict(interiorPoints[right] as Vec2Tuple, a, epsilon)) return false;
    }
  }
  return true;
}

function polygonContainedIn(
  candidate: readonly Vec2Tuple[],
  container: readonly Vec2Tuple[],
  epsilon: number,
): boolean {
  if (!isConvexPolygon(container, epsilon)) return false;
  return candidate.every((point) => pointInPolygon(point, container, epsilon));
}

function regionMembership(
  point: Vec2Tuple,
  parityPolygons: readonly Vec2Tuple[][],
  unionPolygons: readonly Vec2Tuple[][],
  epsilon: number,
): { parity: boolean; union: boolean; combined: boolean } {
  let parityCount = 0;
  for (const polygon of parityPolygons) {
    if (pointInPolygon(point, polygon, epsilon)) parityCount += 1;
  }
  const parity = parityCount % 2 === 1;
  const union = unionPolygons.some((polygon) => pointInPolygon(point, polygon, epsilon));
  return { parity, union, combined: parity || union };
}

/**
 * Computes the area of `(evenOdd(parityPolygons) OR union(unionPolygons))`
 * inside an axis-aligned rectangle. The vertical decomposition is exact for
 * linear simple polygon boundaries up to floating-point tolerance: every
 * polygon vertex and proper segment intersection is an x-event, so boundary
 * ordering is stable inside each slab and the cross-section length is linear.
 */
export function measurePolygonBooleanArea(
  request: PolygonBooleanAreaRequest,
): PolygonBooleanAreaResult {
  const rectangle = sanitizeRectangle(request.rectangle);
  const scale = Math.max(
    rectangle.maximumX - rectangle.minimumX,
    rectangle.maximumY - rectangle.minimumY,
    1,
  );
  const epsilon = Math.max(1e-12, Math.abs(finite(request.epsilon, 1e-9)) * scale);
  const maximumSegmentPairTests = Math.max(
    0,
    Math.round(finite(request.maximumSegmentPairTests, DEFAULT_MAXIMUM_SEGMENT_PAIR_TESTS)),
  );
  const inputParity = request.parityPolygons ?? [];
  const inputUnion = request.unionPolygons ?? [];
  const useExactFastPaths = request.forceVerticalDecomposition !== true;
  const clippedParity = clipPolygons(inputParity, rectangle, epsilon);
  const clippedUnion = clipPolygons(inputUnion, rectangle, epsilon);
  const uniqueUnionPolygons = deduplicatePolygons(clippedUnion.polygons, epsilon);
  const allPolygons = [...clippedParity.polygons, ...uniqueUnionPolygons];
  const segments = polygonSegments(allPolygons);
  const rectangleArea = (rectangle.maximumX - rectangle.minimumX)
    * (rectangle.maximumY - rectangle.minimumY);

  const directResult = (
    parityArea: number,
    unionArea: number,
    combinedArea: number,
  ): PolygonBooleanAreaResult => {
    const boundedParityArea = Math.max(0, Math.min(rectangleArea, parityArea));
    const boundedUnionArea = Math.max(0, Math.min(rectangleArea, unionArea));
    const boundedCombinedArea = Math.max(0, Math.min(rectangleArea, combinedArea));
    return {
      area: boundedCombinedArea,
      metrics: {
        method: POLYGON_BOOLEAN_AREA_METHOD,
        inputParityPolygonCount: inputParity.length,
        inputUnionPolygonCount: inputUnion.length,
        clippedParityPolygonCount: clippedParity.polygons.length,
        clippedUnionPolygonCount: clippedUnion.polygons.length,
        skippedPolygonCount: clippedParity.skipped + clippedUnion.skipped,
        segmentCount: segments.length,
        segmentPairTests: 0,
        segmentIntersectionCount: 0,
        xEventCount: 0,
        slabCount: 0,
        yIntervalTestCount: 0,
        parityArea: boundedParityArea,
        unionArea: boundedUnionArea,
        combinedArea: boundedCombinedArea,
        unionInputAreaSum: clippedUnion.areaSum,
        unionOverlapArea: Math.max(0, clippedUnion.areaSum - boundedUnionArea),
        parityUnionOverlapArea: Math.max(
          0,
          boundedParityArea + boundedUnionArea - boundedCombinedArea,
        ),
      },
    };
  };

  // The common face-reference case contains a single clipped contour and no
  // coplanar patch. Its even/odd area is exactly the polygon area; running a
  // full segment arrangement would only add quadratic bookkeeping. The same
  // applies to a single coplanar polygon with no contour contribution.
  if (useExactFastPaths && clippedParity.polygons.length === 0 && uniqueUnionPolygons.length === 0) {
    return directResult(0, 0, 0);
  }
  if (useExactFastPaths && clippedParity.polygons.length === 1 && uniqueUnionPolygons.length === 0) {
    const area = polygonArea2D(clippedParity.polygons[0]);
    return directResult(area, 0, area);
  }
  if (useExactFastPaths && clippedParity.polygons.length === 0 && uniqueUnionPolygons.length === 1) {
    const area = polygonArea2D(uniqueUnionPolygons[0]);
    return directResult(0, area, area);
  }

  const xEvents = [rectangle.minimumX, rectangle.maximumX];
  for (const polygon of allPolygons) {
    for (const point of polygon) {
      if (point[0] > rectangle.minimumX + epsilon && point[0] < rectangle.maximumX - epsilon) {
        xEvents.push(point[0]);
      }
    }
  }

  let segmentPairTests = 0;
  let segmentIntersectionCount = 0;
  for (let left = 0; left < segments.length; left += 1) {
    for (let right = left + 1; right < segments.length; right += 1) {
      segmentPairTests += 1;
      if (segmentPairTests > maximumSegmentPairTests) {
        throw new PolygonBooleanAreaBudgetError(
          `Budget d’union polygonale dépassé : plus de ${maximumSegmentPairTests.toLocaleString('fr-FR')} tests segment/segment.`,
        );
      }
      const intersectionX = properIntersectionX(segments[left], segments[right], epsilon);
      if (
        intersectionX !== null
        && intersectionX > rectangle.minimumX + epsilon
        && intersectionX < rectangle.maximumX - epsilon
      ) {
        xEvents.push(intersectionX);
        segmentIntersectionCount += 1;
      }
    }
  }

  if (
    useExactFastPaths
    && segmentIntersectionCount === 0
    && polygonsHaveDisjointInteriors(uniqueUnionPolygons, epsilon)
  ) {
    const unionArea = uniqueUnionPolygons.reduce(
      (sum, polygon) => sum + polygonArea2D(polygon),
      0,
    );
    if (clippedParity.polygons.length === 0) {
      const result = directResult(0, unionArea, unionArea);
      result.metrics.segmentPairTests = segmentPairTests;
      return result;
    }
    if (
      clippedParity.polygons.length === 1
      && uniqueUnionPolygons.every((polygon) => polygonContainedIn(
        polygon,
        clippedParity.polygons[0],
        epsilon,
      ))
    ) {
      const parityArea = polygonArea2D(clippedParity.polygons[0]);
      const result = directResult(parityArea, unionArea, parityArea);
      result.metrics.segmentPairTests = segmentPairTests;
      result.metrics.parityUnionOverlapArea = Math.min(parityArea, unionArea);
      return result;
    }
  }

  const sortedX = deduplicateSorted(xEvents, epsilon);
  let parityArea = 0;
  let unionArea = 0;
  let combinedArea = 0;
  let slabCount = 0;
  let yIntervalTestCount = 0;

  for (let slab = 0; slab + 1 < sortedX.length; slab += 1) {
    const x0 = sortedX[slab];
    const x1 = sortedX[slab + 1];
    const width = x1 - x0;
    if (!(width > epsilon)) continue;
    slabCount += 1;
    const x = (x0 + x1) * 0.5;
    const yEvents = deduplicateSorted([
      rectangle.minimumY,
      rectangle.maximumY,
      ...verticalIntersections(segments, x, epsilon),
    ], epsilon);
    let parityLength = 0;
    let unionLength = 0;
    let combinedLength = 0;
    for (let interval = 0; interval + 1 < yEvents.length; interval += 1) {
      const y0 = Math.max(rectangle.minimumY, yEvents[interval]);
      const y1 = Math.min(rectangle.maximumY, yEvents[interval + 1]);
      const height = y1 - y0;
      if (!(height > epsilon)) continue;
      yIntervalTestCount += 1;
      const membership = regionMembership(
        [x, (y0 + y1) * 0.5],
        clippedParity.polygons,
        uniqueUnionPolygons,
        epsilon,
      );
      if (membership.parity) parityLength += height;
      if (membership.union) unionLength += height;
      if (membership.combined) combinedLength += height;
    }
    parityArea += parityLength * width;
    unionArea += unionLength * width;
    combinedArea += combinedLength * width;
  }

  parityArea = Math.max(0, Math.min(rectangleArea, parityArea));
  unionArea = Math.max(0, Math.min(rectangleArea, unionArea));
  combinedArea = Math.max(0, Math.min(rectangleArea, combinedArea));

  return {
    area: combinedArea,
    metrics: {
      method: POLYGON_BOOLEAN_AREA_METHOD,
      inputParityPolygonCount: inputParity.length,
      inputUnionPolygonCount: inputUnion.length,
      clippedParityPolygonCount: clippedParity.polygons.length,
      clippedUnionPolygonCount: clippedUnion.polygons.length,
      skippedPolygonCount: clippedParity.skipped + clippedUnion.skipped,
      segmentCount: segments.length,
      segmentPairTests,
      segmentIntersectionCount,
      xEventCount: sortedX.length,
      slabCount,
      yIntervalTestCount,
      parityArea,
      unionArea,
      combinedArea,
      unionInputAreaSum: clippedUnion.areaSum,
      unionOverlapArea: Math.max(0, clippedUnion.areaSum - unionArea),
      parityUnionOverlapArea: Math.max(0, parityArea + unionArea - combinedArea),
    },
  };
}
