/// <reference lib="webworker" />
import { voxelizeObstacles } from './voxelize.ts';
import type { ObstacleRequest, ObstacleResponse } from './contracts.ts';
import { OBSTACLE_LIMITS, validateObstacleGrid } from './contracts.ts';
import { rasterizeSolids, type SolidShape } from '../sim/solids.ts';

const scope = self as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<ObstacleRequest & { solids?: readonly SolidShape[] }>) => {
  try {
    validateObstacleGrid(data.grid, data.floorCenter);
    if (data.solids && (data.meshes.length || data.solids.length > 64)) throw new RangeError('Limite de solides de recette dépassée.');
    const mask = data.solids ? rasterizeSolids(data.grid, data.floorCenter, data.solids, OBSTACLE_LIMITS.candidateTests) : voxelizeObstacles(data);
    scope.postMessage({ mask } satisfies ObstacleResponse, [mask.buffer]);
  } catch (cause) {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    scope.postMessage({ error: error.message, name: error.name } satisfies ObstacleResponse);
  }
};
