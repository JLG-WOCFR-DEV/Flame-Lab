/// <reference lib="webworker" />
import { voxelizeObstacles } from './voxelize.ts';
import type { ObstacleRequest, ObstacleResponse } from './contracts.ts';

const scope = self as DedicatedWorkerGlobalScope;
scope.onmessage = ({ data }: MessageEvent<ObstacleRequest>) => {
  try {
    const mask = voxelizeObstacles(data);
    scope.postMessage({ mask } satisfies ObstacleResponse, [mask.buffer]);
  } catch (cause) {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    scope.postMessage({ error: error.message, name: error.name } satisfies ObstacleResponse);
  }
};
