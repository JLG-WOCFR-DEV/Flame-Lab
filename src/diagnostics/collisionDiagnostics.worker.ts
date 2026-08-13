/// <reference lib="webworker" />

import {
  computeCollisionBoundaryDiagnostics,
  type CollisionBoundaryDiagnosticsInput,
} from './collisionBoundaryDiagnostics.ts';

type WorkerScope = DedicatedWorkerGlobalScope;
const workerScope = self as unknown as WorkerScope;

workerScope.onmessage = (event: MessageEvent<{
  type: 'measure';
  id: number;
  input: CollisionBoundaryDiagnosticsInput;
}>) => {
  const { id, input } = event.data;
  if (event.data.type !== 'measure') return;
  try {
    const result = computeCollisionBoundaryDiagnostics(input);
    workerScope.postMessage({ type: 'result', id, result });
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
