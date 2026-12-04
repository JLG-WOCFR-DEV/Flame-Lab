import type { GridSpec } from '../sim/gridSpec.ts';
import type { Vec3 } from '../sim/emitters.ts';
import type { CollapseGroup, CollapseLayout } from '../sim/collapse.ts';
import type { WoodBox } from '../sim/solidFuel.ts';
import type { SolidShape } from '../sim/solids.ts';

/** Hard limits, shared by extraction and the Worker; no silent truncation. */
export const OBSTACLE_LIMITS = Object.freeze({
  meshes: 1024,
  triangles: 250_000,
  voxels: 8_388_608,
  dimension: 512,
  candidateTests: 80_000_000,
  scanlineHits: 2_000_000,
  voxelWrites: 80_000_000,
});

export interface ObstacleMeshSnapshot {
  /** Unindexed local-space triangles. Owned copy, transferred to the Worker. */
  readonly triangles: Float64Array;
  readonly matrixWorld: readonly number[];
}

export interface ObstacleRequest {
  readonly grid: GridSpec;
  readonly floorCenter: Vec3;
  readonly meshes: readonly ObstacleMeshSnapshot[];
  readonly recipe?: {
    readonly solids: readonly SolidShape[];
    readonly collapse?: { groups: readonly CollapseGroup[]; woodLoad: number };
  };
}

export interface PreparedFuel {
  readonly woodBox: WoodBox | null;
  readonly collapse: CollapseLayout | null;
}

export interface BuiltObstacles {
  readonly mask: Uint8Array;
  readonly fuel?: PreparedFuel;
}

export type ObstacleResponse =
  | BuiltObstacles
  | { readonly error: string; readonly name: string };

/** Validate before copying geometry or allocating a mask; repeat in Worker. */
export function validateObstacleGrid(grid: GridSpec, floorCenter: Vec3): void {
  const { dims, cellSize, worldSize, cellCount } = grid;
  if (dims.length !== 3 || !dims.every((n) => Number.isSafeInteger(n) && n > 0 && n <= OBSTACLE_LIMITS.dimension)
    || !Number.isSafeInteger(cellCount) || cellCount !== dims[0] * dims[1] * dims[2]
    || cellCount > OBSTACLE_LIMITS.voxels) {
    throw new RangeError('Grille obstacle invalide ou limite de voxels dépassée.');
  }
  if (!Number.isFinite(cellSize) || cellSize <= 0 || worldSize.length !== 3
    || !worldSize.every((s, i) => Number.isFinite(s) && s > 0 && Math.abs(s / cellSize - dims[i]) < 1e-6)
    || floorCenter.length !== 3 || !floorCenter.every(Number.isFinite)) {
    throw new RangeError('Domaine obstacle fini à cellules cubiques requis.');
  }
  const origin = [floorCenter[0] - worldSize[0] / 2, floorCenter[1], floorCenter[2] - worldSize[2] / 2];
  if (!origin.every((o, i) => Number.isFinite(o) && o + cellSize > o && Number.isFinite(o + worldSize[i]))) {
    throw new RangeError('Origine obstacle non représentable à cette résolution.');
  }
}
