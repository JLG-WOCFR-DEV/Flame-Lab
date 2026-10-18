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
}

/**
 * Occupancy 0…255 per cell (x fastest). A cell is solid where the shape
 * covers its centre; one-cell anti-aliasing keeps the renderer's filtered
 * mask smooth.
 */
export function rasterizeSolids(
  grid: GridSpec,
  floorCenter: Vec3,
  solids: readonly SolidShape[],
): Uint8Array {
  const [nx, ny, nz] = grid.dims;
  const out = new Uint8Array(grid.cellCount);
  if (solids.length === 0) return out;
  const h = grid.cellSize;
  const origin = [floorCenter[0] - grid.worldSize[0] / 2, floorCenter[1], floorCenter[2] - grid.worldSize[2] / 2];
  const probes = solids.map((solid, index) => createBrush(`solid-${index}`, { ...solid, softness: h }));
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const p: Vec3 = [origin[0] + (x + 0.5) * h, origin[1] + (y + 0.5) * h, origin[2] + (z + 0.5) * h];
    let distance = Infinity;
    for (const probe of probes) distance = Math.min(distance, brushSignedDistance(probe, p));
    const coverage = Math.min(1, Math.max(0, 0.5 - distance / h));
    out[x + nx * (y + ny * z)] = Math.round(coverage * 255);
  }
  return out;
}
