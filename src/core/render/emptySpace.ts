/** Pure CPU mirrors of the renderer's coarse occupancy and ray traversal.
 * Visual thresholds only; no solver state or GPU access.
 */
import { sharpenOccupancyScale } from './flameShading.ts';
export const OCCUPANCY_BLOCK = 4;
export const SOOT_VISIBILITY_EPSILON = 1e-4;
export const BLUE_VISIBILITY_EPSILON = 1e-4;
export const CELL_EXIT_EPSILON = 1e-5; // in coarse-cell units
export const PARALLEL_EPSILON = 1e-8;
// noise.xyz − 0.5 displaces by at most amplitude/2 fine cells. Add half
// a cell for trilinear support: a single coarse halo covers up to 7 cells.
export const MAX_SKIP_DETAIL_AMPLITUDE = 2 * OCCUPANCY_BLOCK - 1;
type V3 = readonly [number, number, number];
/** `sharpen` (C76, absent = 0): the criterion keeps the margin of the sharpened peak. */
export interface VisibilityParams { sootExtinction: number; heatFloor: number; blueStrength: number; sharpen?: number }

export function cellVisible(heat: number, soot: number, reaction: number, h: number, p: VisibilityParams): boolean {
  const boost = sharpenOccupancyScale(p.sharpen ?? 0);
  return Math.max(0, soot) * boost * p.sootExtinction * h > SOOT_VISIBILITY_EPSILON
    || heat * boost > p.heatFloor || Math.max(0, reaction) * p.blueStrength > BLUE_VISIBILITY_EPSILON;
}
export function skipSupportsDetail(amplitude: number): boolean {
  return Number.isFinite(amplitude) && Math.abs(amplitude) <= MAX_SKIP_DETAIL_AMPLITUDE;
}
export function occupancyDims(dims: V3): [number, number, number] {
  return dims.map((n) => Math.ceil(n / OCCUPANCY_BLOCK)) as [number, number, number];
}
/** Upper bound on cells crossed by a ray (L1 diagonal, including edge ties). */
export function maxCoarseCrossings(dims: V3): number { return dims[0] + dims[1] + dims[2]; }
const index = (d: V3, x: number, y: number, z: number) => x + d[0] * (y + d[1] * z);

/** RGBA scalar layout: fuel, heat, soot, reaction. Obstacles must stop rays
 * even when their visual scalar fields are empty. No input is mutated. */
export function buildOccupancy(scalars: ArrayLike<number>, dims: V3, h: number, p: VisibilityParams, solid?: ArrayLike<number>): Float32Array {
  const coarse = occupancyDims(dims);
  const out = new Float32Array(coarse[0] * coarse[1] * coarse[2]);
  for (let z = 0; z < dims[2]; z++) for (let y = 0; y < dims[1]; y++) for (let x = 0; x < dims[0]; x++) {
    const i = index(dims, x, y, z), s = i * 4;
    if ((solid?.[i] ?? 0) > 0 || cellVisible(scalars[s + 1], scalars[s + 2], scalars[s + 3], h, p)) {
      out[index(coarse, Math.floor(x / OCCUPANCY_BLOCK), Math.floor(y / OCCUPANCY_BLOCK), Math.floor(z / OCCUPANCY_BLOCK))] = 1;
    }
  }
  return out;
}
export function dilateOccupancy(input: Float32Array, dims: V3): Float32Array {
  const out = new Float32Array(input.length);
  for (let z = 0; z < dims[2]; z++) for (let y = 0; y < dims[1]; y++) for (let x = 0; x < dims[0]; x++) {
    let value = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const c = [x + dx, y + dy, z + dz].map((v, a) => Math.max(0, Math.min(dims[a] - 1, v)));
      value = Math.max(value, input[index(dims, c[0], c[1], c[2])]);
    }
    out[index(dims, x, y, z)] = value;
  }
  return out;
}
/** Position in coarse-cell units, direction in coarse cells per world metre.
 * Parallel axes contribute infinity, including at an exact boundary. */
export function cellExitDistance(position: V3, direction: V3): number {
  return Math.max(0, Math.min(...position.map((p, a) => {
    const d = direction[a];
    if (Math.abs(d) < PARALLEL_EPSILON) return 1e30;
    const boundary = Math.floor(p) + (d > 0 ? 1 : 0);
    return (boundary - p) / d;
  })));
}
/** Preserve the original jittered sample lattice after crossing empty space. */
export function skippedSamples(distance: number, ds: number, coarseCellSize: number): number {
  return Math.max(1, Math.ceil((distance + CELL_EXIT_EPSILON * coarseCellSize) / ds));
}
