/// <reference lib="webworker" />

import {
  runSmallCellConservationStudy,
  type SmallCellStudyOptions,
} from './smallCellStateRedistribution.ts';

interface RunMessage {
  type: 'run';
  id: number;
  request: {
    packedApertures: Uint8Array;
    dimensions: readonly [number, number, number];
    options: SmallCellStudyOptions;
  };
}

interface DisposeMessage {
  type: 'dispose';
}

type IncomingMessage = RunMessage | DisposeMessage;
const workerScope = self as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<IncomingMessage>) => {
  const message = event.data;
  if (message.type === 'dispose') {
    workerScope.close();
    return;
  }
  try {
    const report = runSmallCellConservationStudy(
      message.request.packedApertures,
      message.request.dimensions,
      message.request.options,
    );
    workerScope.postMessage({ type: 'result', id: message.id, report });
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      id: message.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
