/// <reference lib="webworker" />

import {
  voxelizeTriangleSoup,
  type SolidVoxelizationRequest,
} from './solidVoxelizer';

interface VoxelizeMessage {
  type: 'voxelize';
  id: number;
  request: SolidVoxelizationRequest;
}

interface DisposeMessage {
  type: 'dispose';
}

type IncomingMessage = VoxelizeMessage | DisposeMessage;

const workerScope = self as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<IncomingMessage>) => {
  const message = event.data;
  if (message.type === 'dispose') {
    workerScope.close();
    return;
  }

  const start = performance.now();
  try {
    const result = voxelizeTriangleSoup(message.request);
    const buildMilliseconds = performance.now() - start;
    workerScope.postMessage(
      {
        type: 'result',
        id: message.id,
        result: {
          ...result,
          buildMilliseconds,
        },
      },
      [result.packedField.buffer, result.packedGeometry.buffer, result.packedApertures.buffer],
    );
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      id: message.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
