export type CartesianAxis = 0 | 1 | 2;
export type Vec2Tuple = readonly [number, number];
export type Vec3Tuple = readonly [number, number, number];
export type Triangle3 = readonly [Vec3Tuple, Vec3Tuple, Vec3Tuple];

export const GEOMETRIC_FACE_CLIPPING_STATUS = {
  exactCutCellAperture: false,
  closedContourAssembly: false,
  runtimeSolverIntegration: false,
  purpose: 'CPU reference staging for future geometric face-fraction validation',
} as const;

export interface AxisAlignedFaceRectangle {
  axis: CartesianAxis;
  plane: number;
  minimumU: number;
  maximumU: number;
  minimumV: number;
  maximumV: number;
}

export type TriangleFaceIntersection =
  | { kind: 'none' }
  | { kind: 'segment'; start: Vec2Tuple; end: Vec2Tuple; length: number }
  | { kind: 'coplanar-polygon'; vertices: Vec2Tuple[]; area: number };

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function projectToFace(point: Vec3Tuple, axis: CartesianAxis): Vec2Tuple {
  if (axis === 0) return [finite(point[1]), finite(point[2])];
  if (axis === 1) return [finite(point[0]), finite(point[2])];
  return [finite(point[0]), finite(point[1])];
}

function axisCoordinate(point: Vec3Tuple, axis: CartesianAxis): number {
  return finite(point[axis]);
}

function interpolate3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function squaredDistance2(a: Vec2Tuple, b: Vec2Tuple): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function deduplicate2(points: Vec2Tuple[], epsilon: number): Vec2Tuple[] {
  const threshold = epsilon * epsilon;
  const unique: Vec2Tuple[] = [];
  for (const point of points) {
    if (unique.some((candidate) => squaredDistance2(candidate, point) <= threshold)) continue;
    unique.push(point);
  }
  return unique;
}

function clipPolygonHalfPlane(
  polygon: Vec2Tuple[],
  inside: (point: Vec2Tuple) => boolean,
  intersect: (a: Vec2Tuple, b: Vec2Tuple) => Vec2Tuple,
): Vec2Tuple[] {
  if (polygon.length === 0) return [];
  const output: Vec2Tuple[] = [];
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const previous = polygon[(index + polygon.length - 1) % polygon.length];
    const currentInside = inside(current);
    const previousInside = inside(previous);
    if (currentInside) {
      if (!previousInside) output.push(intersect(previous, current));
      output.push(current);
    } else if (previousInside) {
      output.push(intersect(previous, current));
    }
  }
  return output;
}

function interpolateAtAxis(
  a: Vec2Tuple,
  b: Vec2Tuple,
  axis: 0 | 1,
  coordinate: number,
): Vec2Tuple {
  const denominator = b[axis] - a[axis];
  const t = Math.abs(denominator) <= 1e-15 ? 0 : (coordinate - a[axis]) / denominator;
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
}

export function clipPolygonToFaceRectangle(
  polygon: Vec2Tuple[],
  face: AxisAlignedFaceRectangle,
): Vec2Tuple[] {
  let output = [...polygon];
  output = clipPolygonHalfPlane(
    output,
    (point) => point[0] >= face.minimumU,
    (a, b) => interpolateAtAxis(a, b, 0, face.minimumU),
  );
  output = clipPolygonHalfPlane(
    output,
    (point) => point[0] <= face.maximumU,
    (a, b) => interpolateAtAxis(a, b, 0, face.maximumU),
  );
  output = clipPolygonHalfPlane(
    output,
    (point) => point[1] >= face.minimumV,
    (a, b) => interpolateAtAxis(a, b, 1, face.minimumV),
  );
  output = clipPolygonHalfPlane(
    output,
    (point) => point[1] <= face.maximumV,
    (a, b) => interpolateAtAxis(a, b, 1, face.maximumV),
  );
  return output;
}

export function polygonArea2D(polygon: Vec2Tuple[]): number {
  if (polygon.length < 3) return 0;
  let twiceArea = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const current = polygon[index];
    const next = polygon[(index + 1) % polygon.length];
    twiceArea += current[0] * next[1] - next[0] * current[1];
  }
  return Math.abs(twiceArea) * 0.5;
}

/** Liang–Barsky clipping of a segment against the 2D face rectangle. */
export function clipSegmentToFaceRectangle(
  start: Vec2Tuple,
  end: Vec2Tuple,
  face: AxisAlignedFaceRectangle,
  epsilon = 1e-12,
): readonly [Vec2Tuple, Vec2Tuple] | null {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  let t0 = 0;
  let t1 = 1;
  const constraints: readonly [number, number][] = [
    [-dx, start[0] - face.minimumU],
    [dx, face.maximumU - start[0]],
    [-dy, start[1] - face.minimumV],
    [dy, face.maximumV - start[1]],
  ];
  for (const [p, q] of constraints) {
    if (Math.abs(p) <= epsilon) {
      if (q < 0) return null;
      continue;
    }
    const ratio = q / p;
    if (p < 0) t0 = Math.max(t0, ratio);
    else t1 = Math.min(t1, ratio);
    if (t0 - t1 > epsilon) return null;
  }
  return [
    [start[0] + dx * t0, start[1] + dy * t0],
    [start[0] + dx * t1, start[1] + dy * t1],
  ];
}

/**
 * Precursor for exact geometric face fractions. It computes the triangle/face
 * intersection primitive, clipped to the rectangular Cartesian face. It does
 * not assemble closed contours or classify the open side of the face.
 */
export function intersectTriangleWithFaceRectangle(
  triangle: Triangle3,
  face: AxisAlignedFaceRectangle,
  epsilon = 1e-9,
): TriangleFaceIntersection {
  const distances = triangle.map(
    (point) => axisCoordinate(point, face.axis) - finite(face.plane),
  ) as [number, number, number];
  const coplanar = distances.every((distance) => Math.abs(distance) <= epsilon);
  if (coplanar) {
    const polygon = clipPolygonToFaceRectangle(
      triangle.map((point) => projectToFace(point, face.axis)),
      face,
    );
    const area = polygonArea2D(polygon);
    return area > epsilon * epsilon
      ? { kind: 'coplanar-polygon', vertices: polygon, area }
      : { kind: 'none' };
  }
  if (distances.every((distance) => distance > epsilon)) return { kind: 'none' };
  if (distances.every((distance) => distance < -epsilon)) return { kind: 'none' };

  const intersections: Vec2Tuple[] = [];
  for (let edge = 0; edge < 3; edge += 1) {
    const next = (edge + 1) % 3;
    const a = triangle[edge];
    const b = triangle[next];
    const da = distances[edge];
    const db = distances[next];
    if (Math.abs(da) <= epsilon) intersections.push(projectToFace(a, face.axis));
    if ((da < -epsilon && db > epsilon) || (da > epsilon && db < -epsilon)) {
      const t = da / (da - db);
      intersections.push(projectToFace(interpolate3(a, b, t), face.axis));
    }
  }
  const unique = deduplicate2(intersections, epsilon);
  if (unique.length < 2) return { kind: 'none' };

  let start = unique[0];
  let end = unique[1];
  let maximumDistance = squaredDistance2(start, end);
  for (let left = 0; left < unique.length; left += 1) {
    for (let right = left + 1; right < unique.length; right += 1) {
      const distance = squaredDistance2(unique[left], unique[right]);
      if (distance > maximumDistance) {
        maximumDistance = distance;
        start = unique[left];
        end = unique[right];
      }
    }
  }
  const clipped = clipSegmentToFaceRectangle(start, end, face, epsilon);
  if (!clipped) return { kind: 'none' };
  const length = Math.sqrt(squaredDistance2(clipped[0], clipped[1]));
  return length > epsilon
    ? { kind: 'segment', start: clipped[0], end: clipped[1], length }
    : { kind: 'none' };
}
