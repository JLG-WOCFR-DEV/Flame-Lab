/**
 * C79: square export view. Pure CPU geometry, no Three.js, no DOM.
 *
 * « Feu entier » keeps the current viewing direction and moves the export
 * camera back or forward, centred on the simulation box, until all eight
 * corners of the box fit the square image with a small margin. The studio
 * camera itself never moves.
 */
export type Vec3 = readonly [number, number, number];
export type SheetFraming = 'fit' | 'view';

/** Margin around the box, as a fraction of the half image. */
export const SHEET_FRAME_MARGIN = 0.04;

export interface ExportView {
  readonly position: Vec3;
  /** Unit viewing direction; the export keeps world up as the image's up. */
  readonly forward: Vec3;
  /** Vertical (and, the image being square, horizontal) field of view in degrees. */
  readonly fov: number;
  readonly near: number;
  readonly far: number;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => { const n = Math.hypot(...v); return [v[0] / n, v[1] / n, v[2] / n]; };

/** Image axes of a view looking along `forward` with world up (+Y). */
export function viewAxes(forward: Vec3): { right: Vec3; up: Vec3; forward: Vec3 } {
  const f = unit(forward);
  let right = cross(f, [0, 1, 0]);
  // Looking straight up or down: any horizontal right axis will do.
  if (Math.hypot(...right) < 1e-6) right = cross(f, [0, 0, -1]);
  right = unit(right);
  return { right, up: cross(right, f), forward: f };
}

/**
 * Camera of « Feu entier »: same direction and field of view as `view`,
 * centred on the box, at the smallest distance where every corner lies
 * inside the square frustum shrunk by `margin`. Near and far cover the box.
 */
export function fitBoxView(view: ExportView, boxMin: Vec3, boxMax: Vec3, margin = SHEET_FRAME_MARGIN): ExportView {
  const values = [...view.position, ...view.forward, view.fov, view.near, view.far, ...boxMin, ...boxMax, margin];
  if (!values.every(Number.isFinite)) throw new RangeError('Cadrage : valeur non finie.');
  if (!(view.fov > 0 && view.fov < 180) || !(margin >= 0 && margin < 1) || Math.hypot(...view.forward) < 1e-9
    || boxMax.some((v, i) => !(v > boxMin[i]))) throw new RangeError('Cadrage : vue ou boîte invalide.');
  const { right, up, forward } = viewAxes(view.forward);
  const centre: Vec3 = [(boxMin[0] + boxMax[0]) / 2, (boxMin[1] + boxMax[1]) / 2, (boxMin[2] + boxMax[2]) / 2];
  const slope = Math.tan(view.fov * Math.PI / 360) * (1 - margin);
  let distance = 0, nearest = Infinity, farthest = -Infinity;
  for (let corner = 0; corner < 8; corner += 1) {
    const offset: Vec3 = [0, 1, 2].map((axis) => ((corner >> axis) & 1 ? boxMax[axis] : boxMin[axis]) - centre[axis]) as unknown as Vec3;
    const x = dot(offset, right), y = dot(offset, up), z = dot(offset, forward);
    // |x| ≤ slope · (distance + z), and the same for y.
    distance = Math.max(distance, Math.max(Math.abs(x), Math.abs(y)) / slope - z);
    nearest = Math.min(nearest, z);
    farthest = Math.max(farthest, z);
  }
  const near = Math.min(view.near, (distance + nearest) / 2);
  return {
    position: [centre[0] - forward[0] * distance, centre[1] - forward[1] * distance, centre[2] - forward[2] * distance],
    forward, fov: view.fov, near, far: Math.max(view.far, 2 * (distance + farthest)),
  };
}
