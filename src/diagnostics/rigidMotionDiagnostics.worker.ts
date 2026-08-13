/// <reference lib="webworker" />

import {
  computeRigidMotionBoundaryDiagnostic,
  type RigidMotionBoundaryDiagnosticInput,
} from '../volume/rigidMotionBoundaryDiagnostics.ts';

type WorkerScope = DedicatedWorkerGlobalScope;
const workerScope = self as unknown as WorkerScope;

workerScope.onmessage = (event: MessageEvent<{
  type: 'measure';
  id: number;
  input: RigidMotionBoundaryDiagnosticInput;
}>) => {
  if (event.data.type !== 'measure') return;
  const { id, input } = event.data;
  try {
    const result = computeRigidMotionBoundaryDiagnostic(input);
    workerScope.postMessage({ type: 'result', id, result });
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
