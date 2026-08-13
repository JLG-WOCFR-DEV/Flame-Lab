/// <reference lib="webworker" />

import {
  buildGeometricFaceFractionField,
  type GeometricFaceFractionRequest,
} from './geometricFaceFractions.ts';

interface BuildMessage {
  type: 'build';
  id: number;
  request: GeometricFaceFractionRequest;
}

interface DisposeMessage {
  type: 'dispose';
}

type IncomingMessage = BuildMessage | DisposeMessage;

const workerScope = self as DedicatedWorkerGlobalScope;

workerScope.onmessage = (event: MessageEvent<IncomingMessage>) => {
  const message = event.data;
  if (message.type === 'dispose') {
    workerScope.close();
    return;
  }
  try {
    const result = buildGeometricFaceFractionField(message.request);
    workerScope.postMessage(
      { type: 'result', id: message.id, result },
      [result.openX.buffer, result.openY.buffer, result.openZ.buffer],
    );
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      id: message.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
