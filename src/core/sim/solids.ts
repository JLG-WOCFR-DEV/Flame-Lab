/**
 * Analytic obstacles (logs, wick, bowl…) rasterised once into the solver's
 * R8 occupancy mask. Same signed distances as the brushes. Pure CPU,
 * bounded by the grid cell count; never runs per frame.
 */
import { brushSignedDistance, createBrush, type BrushShape, type Vec3 } from './emitters.ts';
import type { GridSpec } from './gridSpec.ts';

export interface SolidShape {
  readonly shape: BrushShape;
  readonly a: Vec3;
  readonly b: Vec3;
  readonly radius: number;
  /** C52: wood reserve that heats, burns and chars (solidFuel.ts). */
  readonly combustible?: boolean;
  /** C53: name used by collapse groups (members, supports). */
  readonly tag?: string;
}

/**
 * Occupancy 0…255 per cell (x fastest). A cell is solid where the shape
 * covers its centre; one-cell anti-aliasing keeps the renderer's filtered
 * mask smooth. Each shape only visits the cells of its bounds grown by one
 * cell (coverage is zero beyond half a cell); the per-cell maximum of the
 * rounded coverages equals the rounded coverage of the nearest shape.
 */
export function rasterizeSolids(
  grid: GridSpec,
  floorCenter: Vec3,
  solids: readonly SolidShape[],
  candidateLimit = Infinity,
): Uint8Array {
  const [nx, ny] = grid.dims;
  const out = new Uint8Array(grid.cellCount);
  if (solids.length === 0) return out;
  const h = grid.cellSize;
  const origin = [floorCenter[0] - grid.worldSize[0] / 2, floorCenter[1], floorCenter[2] - grid.worldSize[2] / 2];
  const p: [number, number, number] = [0, 0, 0];
  let candidates = 0;
  solids.forEach((solid, index) => {
    const probe = createBrush(`solid-${index}`, { ...solid, softness: h });
    const [lo, hi] = shapeBounds(solid);
    const first = [0, 1, 2].map((axis) => Math.max(0, Math.floor((lo[axis] - h - origin[axis]) / h)));
    const last = [0, 1, 2].map((axis) => Math.min(grid.dims[axis] - 1, Math.ceil((hi[axis] + h - origin[axis]) / h)));
    candidates += last.reduce((count, end, axis) => count * Math.max(0, end - first[axis] + 1), 1);
    if (candidates > candidateLimit) throw new RangeError('Budget de voxelisation des solides dépassé.');
    for (let z = first[2]; z <= last[2]; z += 1) for (let y = first[1]; y <= last[1]; y += 1) for (let x = first[0]; x <= last[0]; x += 1) {
      p[0] = origin[0] + (x + 0.5) * h;
      p[1] = origin[1] + (y + 0.5) * h;
      p[2] = origin[2] + (z + 0.5) * h;
      const coverage = Math.min(1, Math.max(0, 0.5 - brushSignedDistance(probe, p) / h));
      const value = Math.round(coverage * 255);
      const i = x + nx * (y + ny * z);
      if (value > out[i]) out[i] = value;
    }
  });
  return out;
}

/** Occupancy of the combustible solids only (C52 wood reserve). */
export function rasterizeCombustible(grid: GridSpec, floorCenter: Vec3, solids: readonly SolidShape[]): Uint8Array {
  return rasterizeSolids(grid, floorCenter, solids.filter((solid) => solid.combustible === true));
}

/** World bounds of a shape's surface (capsule/sphere radius and box rounding included). */
function shapeBounds(solid: SolidShape): [Vec3, Vec3] {
  const r = solid.radius;
  if (solid.shape === 'sphere') {
    return [[solid.a[0] - r, solid.a[1] - r, solid.a[2] - r], [solid.a[0] + r, solid.a[1] + r, solid.a[2] + r]];
  }
  if (solid.shape === 'capsule') {
    return [
      [Math.min(solid.a[0], solid.b[0]) - r, Math.min(solid.a[1], solid.b[1]) - r, Math.min(solid.a[2], solid.b[2]) - r],
      [Math.max(solid.a[0], solid.b[0]) + r, Math.max(solid.a[1], solid.b[1]) + r, Math.max(solid.a[2], solid.b[2]) + r],
    ];
  }
  return [
    [solid.a[0] - solid.b[0] - r, solid.a[1] - solid.b[1] - r, solid.a[2] - solid.b[2] - r],
    [solid.a[0] + solid.b[0] + r, solid.a[1] + solid.b[1] + r, solid.a[2] + solid.b[2] + r],
  ];
}
