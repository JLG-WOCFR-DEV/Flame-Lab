/// <reference lib="webworker" />
import { voxelizeObstacles } from './voxelize.ts';
import type { ObstacleRequest, ObstacleResponse } from './contracts.ts';
import { OBSTACLE_LIMITS, validateObstacleGrid } from './contracts.ts';
import { buildCollapseLayout } from '../sim/collapse.ts';
import { woodBoxOf } from '../sim/solidFuel.ts';
import { rasterizeSolids } from '../sim/solids.ts';

const scope = self as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<ObstacleRequest>) => {
  try {
    validateObstacleGrid(data.grid, data.floorCenter);
    const { grid, floorCenter, recipe } = data;
    if (!recipe) {
      const mask = voxelizeObstacles(data);
      scope.postMessage({ mask } satisfies ObstacleResponse, [mask.buffer]);
      return;
    }
    const { solids, collapse: spec } = recipe;
    if (data.meshes.length || solids.length > 64 || spec?.groups.some(group => group.debris.length > 64)) {
      throw new RangeError('Limite de solides de recette dépassée.');
    }
    const limit = OBSTACLE_LIMITS.candidateTests;
    const collapse = spec ? buildCollapseLayout(grid, solids, spec.groups, spec.woodLoad, limit) : null;
    const mask = collapse?.occupancy ?? rasterizeSolids(grid, floorCenter, solids, limit);
    const combustible = solids.filter(solid => solid.combustible === true);
    const woodBox = collapse?.box ?? (combustible.length
      ? woodBoxOf(grid.dims, rasterizeSolids(grid, floorCenter, combustible, limit)) : null);
    const transfers = [mask.buffer];
    if (woodBox) transfers.push(woodBox.occupancy.buffer);
    if (collapse) transfers.push(collapse.groups.buffer, collapse.initialSupport.buffer);
    scope.postMessage({ mask, fuel: { woodBox, collapse } } satisfies ObstacleResponse, transfers);
  } catch (cause) {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    scope.postMessage({ error: error.message, name: error.name } satisfies ObstacleResponse);
  }
};
