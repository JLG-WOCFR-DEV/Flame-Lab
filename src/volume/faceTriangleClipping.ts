export type Vec3Tuple = readonly [number, number, number];
export type Axis3 = 0 | 1 | 2;

export interface AxisAlignedBox3 {
  minimum: Vec3Tuple;
  maximum: Vec3Tuple;
}

export interface AxisAlignedFaceRectangle {
  axis: Axis3;
  coordinate: number;
  minimum: readonly [number, number];
  maximum: readonly [number, number];
}

export type TrianglePlaneIntersection =
  | { kind: 'none'; points: [] }
  | { kind: 'point'; points: [Vec3Tuple] }
  | { kind: 'segment'; points: [Vec3Tuple, Vec3Tuple] }
  | { kind: 'coplanar'; points: [Vec3Tuple, Vec3Tuple, Vec3Tuple] };

const DEFAULT_EPSILON = 1e-9;

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function sanitizePoint(point: Vec3Tuple): [number, number, number] {
  return [finite(point[0]), finite(point[1]), finite(point[2])];
}

function clonePoint(point: Vec3Tuple): [number, number, number] {
  return [point[0], point[1], point[2]];
}

function distanceSquared(left: Vec3Tuple, right: Vec3Tuple): number {
  const dx = left[0] - right[0];
  const dy = left[1] - right[1];
  const dz = left[2] - right[2];
  return dx * dx + dy * dy + dz * dz;
}

function pointsNear(left: Vec3Tuple, right: Vec3Tuple, epsilon: number): boolean {
  return distanceSquared(left, right) <= epsilon * epsilon;
}

function deduplicatePoints(points: Vec3Tuple[], epsilon: number): Vec3Tuple[] {
  const unique: Vec3Tuple[] = [];
  for (const point of points) {
    if (!unique.some((candidate) => pointsNear(candidate, point, epsilon))) {
      unique.push(clonePoint(point));
    }
  }
  return unique;
}

function interpolateOnPlane(
  a: Vec3Tuple,
  b: Vec3Tuple,
  distanceA: number,
  distanceB: number,
): Vec3Tuple {
  const denominator = distanceA - distanceB;
  const t = Math.abs(denominator) > 1e-20
    ? Math.max(0, Math.min(1, distanceA / denominator))
    : 0.5;
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Intersects a triangle with an axis-aligned plane. Non-coplanar triangles
 * yield a point or a segment. Coplanar triangles are returned unchanged so a
 * later rectangle-clipping stage can compute the covered face area.
 */
export function intersectTriangleWithAxisPlane(
  triangle: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple],
  axis: Axis3,
  coordinate: number,
  epsilon = DEFAULT_EPSILON,
): TrianglePlaneIntersection {
  const points = triangle.map(sanitizePoint) as [
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  const plane = finite(coordinate);
  const tolerance = Math.max(1e-12, Math.abs(finite(epsilon, DEFAULT_EPSILON)));
  const distances = points.map((point) => point[axis] - plane) as [number, number, number];
  const onPlane = distances.map((distance) => Math.abs(distance) <= tolerance);

  if (onPlane.every(Boolean)) {
    return { kind: 'coplanar', points };
  }
  const allPositive = distances.every((distance) => distance > tolerance);
  const allNegative = distances.every((distance) => distance < -tolerance);
  if (allPositive || allNegative) return { kind: 'none', points: [] };

  const intersections: Vec3Tuple[] = [];
  for (let index = 0; index < 3; index += 1) {
    if (onPlane[index]) intersections.push(points[index]);
  }
  const edges = [[0, 1], [1, 2], [2, 0]] as const;
  for (const [indexA, indexB] of edges) {
    const distanceA = distances[indexA];
    const distanceB = distances[indexB];
    if ((distanceA > tolerance && distanceB < -tolerance)
      || (distanceA < -tolerance && distanceB > tolerance)) {
      intersections.push(interpolateOnPlane(
        points[indexA],
        points[indexB],
        distanceA,
        distanceB,
      ));
    }
  }

  const unique = deduplicatePoints(intersections, tolerance * 4);
  if (unique.length === 0) return { kind: 'none', points: [] };
  if (unique.length === 1) return { kind: 'point', points: [unique[0]] };
  if (unique.length === 2) return { kind: 'segment', points: [unique[0], unique[1]] };

  // An edge may be coplanar while the third point is off-plane. Numerical
  // noise can then produce three near-collinear points. Keep the farthest pair.
  let bestPair: [Vec3Tuple, Vec3Tuple] = [unique[0], unique[1]];
  let bestDistance = distanceSquared(unique[0], unique[1]);
  for (let left = 0; left < unique.length; left += 1) {
    for (let right = left + 1; right < unique.length; right += 1) {
      const candidate = distanceSquared(unique[left], unique[right]);
      if (candidate > bestDistance) {
        bestDistance = candidate;
        bestPair = [unique[left], unique[right]];
      }
    }
  }
  return bestDistance <= tolerance * tolerance
    ? { kind: 'point', points: [bestPair[0]] }
    : { kind: 'segment', points: bestPair };
}

function clipPolygonAgainstCoordinate(
  polygon: Vec3Tuple[],
  axis: Axis3,
  coordinate: number,
  keepGreater: boolean,
  epsilon: number,
): Vec3Tuple[] {
  if (polygon.length === 0) return [];
  const output: Vec3Tuple[] = [];
  const inside = (point: Vec3Tuple) => keepGreater
    ? point[axis] >= coordinate - epsilon
    : point[axis] <= coordinate + epsilon;
  const signed = (point: Vec3Tuple) => keepGreater
    ? point[axis] - coordinate
    : coordinate - point[axis];

  let previous = polygon[polygon.length - 1];
  let previousInside = inside(previous);
  for (const current of polygon) {
    const currentInside = inside(current);
    if (currentInside !== previousInside) {
      const distancePrevious = signed(previous);
      const distanceCurrent = signed(current);
      const denominator = distancePrevious - distanceCurrent;
      const t = Math.abs(denominator) > 1e-20
        ? Math.max(0, Math.min(1, distancePrevious / denominator))
        : 0.5;
      output.push([
        previous[0] + (current[0] - previous[0]) * t,
        previous[1] + (current[1] - previous[1]) * t,
        previous[2] + (current[2] - previous[2]) * t,
      ]);
    }
    if (currentInside) output.push(clonePoint(current));
    previous = current;
    previousInside = currentInside;
  }
  return deduplicatePoints(output, epsilon * 4);
}

/** Clips a triangle against an axis-aligned box and returns the remaining polygon. */
export function clipTriangleToAxisAlignedBox(
  triangle: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple],
  box: AxisAlignedBox3,
  epsilon = DEFAULT_EPSILON,
): Vec3Tuple[] {
  const minimum = sanitizePoint(box.minimum);
  const maximum = sanitizePoint(box.maximum);
  const tolerance = Math.max(1e-12, Math.abs(finite(epsilon, DEFAULT_EPSILON)));
  let polygon: Vec3Tuple[] = triangle.map(sanitizePoint);
  for (const axis of [0, 1, 2] as const) {
    const low = Math.min(minimum[axis], maximum[axis]);
    const high = Math.max(minimum[axis], maximum[axis]);
    polygon = clipPolygonAgainstCoordinate(polygon, axis, low, true, tolerance);
    polygon = clipPolygonAgainstCoordinate(polygon, axis, high, false, tolerance);
    if (polygon.length === 0) break;
  }
  return polygon;
}

function faceAxes(axis: Axis3): readonly [Axis3, Axis3] {
  if (axis === 0) return [1, 2];
  if (axis === 1) return [0, 2];
  return [0, 1];
}

/**
 * Clips a polygon known to be coplanar with an axis-aligned face rectangle.
 * The returned polygon remains in 3D and has deterministic vertex ordering.
 */
export function clipCoplanarPolygonToFaceRectangle(
  polygon: readonly Vec3Tuple[],
  face: AxisAlignedFaceRectangle,
  epsilon = DEFAULT_EPSILON,
): Vec3Tuple[] {
  const tolerance = Math.max(1e-12, Math.abs(finite(epsilon, DEFAULT_EPSILON)));
  const [uAxis, vAxis] = faceAxes(face.axis);
  const minimumU = Math.min(finite(face.minimum[0]), finite(face.maximum[0]));
  const maximumU = Math.max(finite(face.minimum[0]), finite(face.maximum[0]));
  const minimumV = Math.min(finite(face.minimum[1]), finite(face.maximum[1]));
  const maximumV = Math.max(finite(face.minimum[1]), finite(face.maximum[1]));
  let clipped = polygon.map((point) => {
    const next = sanitizePoint(point);
    next[face.axis] = finite(face.coordinate);
    return next as Vec3Tuple;
  });
  clipped = clipPolygonAgainstCoordinate(clipped, uAxis, minimumU, true, tolerance);
  clipped = clipPolygonAgainstCoordinate(clipped, uAxis, maximumU, false, tolerance);
  clipped = clipPolygonAgainstCoordinate(clipped, vAxis, minimumV, true, tolerance);
  clipped = clipPolygonAgainstCoordinate(clipped, vAxis, maximumV, false, tolerance);
  return clipped;
}

export function polygonArea3D(polygon: readonly Vec3Tuple[]): number {
  if (polygon.length < 3) return 0;
  const origin = polygon[0];
  let area = 0;
  for (let index = 1; index + 1 < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[index + 1];
    const ux = a[0] - origin[0];
    const uy = a[1] - origin[1];
    const uz = a[2] - origin[2];
    const vx = b[0] - origin[0];
    const vy = b[1] - origin[1];
    const vz = b[2] - origin[2];
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    area += 0.5 * Math.hypot(cx, cy, cz);
  }
  return Number.isFinite(area) ? area : 0;
}

export function coplanarTriangleFaceCoverage(
  triangle: readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple],
  face: AxisAlignedFaceRectangle,
  epsilon = DEFAULT_EPSILON,
): { polygon: Vec3Tuple[]; coveredArea: number; faceArea: number; coveredFraction: number } {
  const clipped = clipCoplanarPolygonToFaceRectangle(triangle, face, epsilon);
  const coveredArea = polygonArea3D(clipped);
  const width = Math.abs(finite(face.maximum[0]) - finite(face.minimum[0]));
  const height = Math.abs(finite(face.maximum[1]) - finite(face.minimum[1]));
  const faceArea = width * height;
  return {
    polygon: clipped,
    coveredArea,
    faceArea,
    coveredFraction: faceArea > 1e-20
      ? Math.max(0, Math.min(1, coveredArea / faceArea))
      : 0,
  };
}
