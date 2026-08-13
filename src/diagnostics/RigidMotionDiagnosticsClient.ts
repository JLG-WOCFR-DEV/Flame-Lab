import {
  computeRigidMotionBoundaryDiagnostic,
  type RigidMotionBoundaryDiagnosticInput,
  type VolumeRigidMotionBoundaryDiagnosticReport,
} from '../volume/rigidMotionBoundaryDiagnostics.ts';

interface PendingRequest {
  resolve: (result: VolumeRigidMotionBoundaryDiagnosticReport) => void;
  reject: (error: Error) => void;
}

function cloneInput(
  input: RigidMotionBoundaryDiagnosticInput,
): RigidMotionBoundaryDiagnosticInput {
  return {
    ...input,
    velocity: {
      ...input.velocity,
      grid: [...input.velocity.grid] as [number, number, number],
      data: input.velocity.data.slice(0),
    },
    dye: {
      ...input.dye,
      grid: [...input.dye.grid] as [number, number, number],
      data: input.dye.data.slice(0),
    },
    divergence: {
      ...input.divergence,
      grid: [...input.divergence.grid] as [number, number, number],
      data: input.divergence.data.slice(0),
    },
    solidField: input.solidField.slice(),
    solidGeometry: input.solidGeometry.slice(),
    collisionGrid: [...input.collisionGrid] as [number, number, number],
    domainWorldSize: [...input.domainWorldSize] as [number, number, number],
    domainCenter: [...input.domainCenter] as [number, number, number],
    referencePose: {
      position: [...input.referencePose.position],
      quaternion: [...input.referencePose.quaternion],
      uniformScale: input.referencePose.uniformScale,
      center: [...input.referencePose.center],
    },
    currentPose: {
      position: [...input.currentPose.position],
      quaternion: [...input.currentPose.quaternion],
      uniformScale: input.currentPose.uniformScale,
      center: [...input.currentPose.center],
    },
    linearVelocity: [...input.linearVelocity],
    angularVelocity: [...input.angularVelocity],
  };
}

export class RigidMotionDiagnosticsClient {
  private worker: Worker | null = null;
  private nextRequestId = 1;
  private pending = new Map<number, PendingRequest>();
  private disposed = false;
  private generation = 0;

  private ensureWorker(): Worker | null {
    if (this.disposed || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./rigidMotionDiagnostics.worker.ts', import.meta.url), {
      type: 'module',
      name: 'flame-lab-rigid-motion-diagnostics',
    });
    worker.onmessage = (event) => {
      const message = event.data;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.type === 'result') pending.resolve(message.result);
      else pending.reject(new Error(message.error || 'Le diagnostic de paroi mobile a échoué.'));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Le Worker de diagnostic de paroi mobile a échoué.');
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      worker.terminate();
      if (this.worker === worker) this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  async measure(
    input: RigidMotionBoundaryDiagnosticInput,
  ): Promise<VolumeRigidMotionBoundaryDiagnosticReport> {
    if (this.disposed) {
      throw new Error('Le client de diagnostic de paroi mobile est détruit.');
    }
    const generation = this.generation;
    const worker = this.ensureWorker();
    if (!worker) {
      const fallbackInput = cloneInput(input);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (this.disposed || generation !== this.generation) {
        throw new DOMException('Diagnostic de paroi mobile annulé.', 'AbortError');
      }
      return computeRigidMotionBoundaryDiagnostic(fallbackInput);
    }

    const id = this.nextRequestId;
    this.nextRequestId += 1;
    const transferableInput = cloneInput(input);
    const promise = new Promise<VolumeRigidMotionBoundaryDiagnosticReport>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    worker.postMessage(
      { type: 'measure', id, input: transferableInput },
      [
        transferableInput.velocity.data,
        transferableInput.dye.data,
        transferableInput.divergence.data,
        transferableInput.solidField.buffer as ArrayBuffer,
        transferableInput.solidGeometry.buffer as ArrayBuffer,
      ],
    );
    return await promise;
  }

  cancel(reason = 'Diagnostic de paroi mobile remplacé par une requête plus récente.'): void {
    this.generation += 1;
    const error = new DOMException(reason, 'AbortError');
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancel('Client de diagnostic de paroi mobile détruit.');
  }
}
