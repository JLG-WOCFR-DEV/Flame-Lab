/**
 * Coarse max-density occupancy for empty-space early reject in the volume raymarch.
 *
 * Max-pooling is exact for emptiness: a coarse cell is empty iff every fine
 * voxel in its block is empty. That lets the raymarch skip fine dye samples
 * (and detail noise) in large empty regions without missing non-empty wisps
 * inside a non-empty block.
 *
 * Method id is versioned for reports / agent dumps.
 */

export const COARSE_DENSITY_OCCUPANCY_METHOD = 'coarse-max-density-occupancy-v1' as const;

/** Fine voxels per coarse axis. 4 keeps the coarse grid small on Safe (64³→16³). */
export const COARSE_DENSITY_BLOCK = 4;

export interface CoarseDensityGrid {
  method: typeof COARSE_DENSITY_OCCUPANCY_METHOD;
  fine: readonly [number, number, number];
  coarse: readonly [number, number, number];
  block: number;
  coarseCellCount: number;
}

export function coarseDensityDimensions(
  fineX: number,
  fineY: number,
  fineZ: number,
  block = COARSE_DENSITY_BLOCK,
): CoarseDensityGrid {
  const b = Math.max(2, Math.min(8, Math.round(block)));
  const cx = Math.max(1, Math.ceil(fineX / b));
  const cy = Math.max(1, Math.ceil(fineY / b));
  const cz = Math.max(1, Math.ceil(fineZ / b));
  return {
    method: COARSE_DENSITY_OCCUPANCY_METHOD,
    fine: [fineX, fineY, fineZ],
    coarse: [cx, cy, cz],
    block: b,
    coarseCellCount: cx * cy * cz,
  };
}

/**
 * CPU oracle: max-pool density (and optional temperature) into coarse cells.
 * Used by behavioral tests; GPU path mirrors the same neighborhood policy.
 */
export function maxPoolDensityField(input: {
  density: Float32Array | number[];
  temperature?: Float32Array | number[] | null;
  fine: readonly [number, number, number];
  block?: number;
}): {
  grid: CoarseDensityGrid;
  densityMax: Float32Array;
  temperatureMax: Float32Array;
} {
  const [nx, ny, nz] = input.fine;
  const grid = coarseDensityDimensions(nx, ny, nz, input.block);
  const [cx, cy, cz] = grid.coarse;
  const block = grid.block;
  const densityMax = new Float32Array(grid.coarseCellCount);
  const temperatureMax = new Float32Array(grid.coarseCellCount);
  const hasTemp = Boolean(input.temperature);

  for (let cz0 = 0; cz0 < cz; cz0 += 1) {
    for (let cy0 = 0; cy0 < cy; cy0 += 1) {
      for (let cx0 = 0; cx0 < cx; cx0 += 1) {
        let maxD = 0;
        let maxT = 0;
        const x0 = cx0 * block;
        const y0 = cy0 * block;
        const z0 = cz0 * block;
        for (let dz = 0; dz < block; dz += 1) {
          const z = z0 + dz;
          if (z >= nz) break;
          for (let dy = 0; dy < block; dy += 1) {
            const y = y0 + dy;
            if (y >= ny) break;
            for (let dx = 0; dx < block; dx += 1) {
              const x = x0 + dx;
              if (x >= nx) break;
              const fineIndex = x + nx * (y + ny * z);
              const d = Number(input.density[fineIndex] ?? 0);
              if (Number.isFinite(d) && d > maxD) maxD = d;
              if (hasTemp) {
                const t = Number(input.temperature![fineIndex] ?? 0);
                if (Number.isFinite(t) && t > maxT) maxT = t;
              }
            }
          }
        }
        const coarseIndex = cx0 + cx * (cy0 + cy * cz0);
        densityMax[coarseIndex] = maxD;
        temperatureMax[coarseIndex] = maxT;
      }
    }
  }

  return { grid, densityMax, temperatureMax };
}

/** Empty-reject uses a fraction of the fine empty-space detail threshold. */
export function coarseEmptyRejectThreshold(fineDetailThreshold: number): number {
  const fine = Number.isFinite(fineDetailThreshold) ? Math.max(0, fineDetailThreshold) : 0.0005;
  // Slightly above zero to absorb half-float noise; still << visible density.
  return Math.max(1e-5, fine * 0.5);
}
