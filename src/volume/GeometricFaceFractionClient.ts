import {
  buildGeometricFaceFractionField,
  type GeometricFaceFractionField,
  type GeometricFaceFractionRequest,
} from './geometricFaceFractions.ts';

interface PendingRequest {
  resolve: (result: GeometricFaceFractionField) => void;
  reject: (error: Error) => void;
}

function cloneRequest(request: GeometricFaceFractionRequest): GeometricFaceFractionRequest {
  return {
    ...request,
    triangles: request.triangles.slice(),
    dimensions: [...request.dimensions] as [number, number, number],
    worldMinimum: [...request.worldMinimum] as [number, number, number],
    worldMaximum: [...request.worldMaximum] as [number, number, number],
  };
}

export class GeometricFaceFractionClient {
  private worker: Worker | null = null;
  private pending = new Map<number, PendingRequest>();
  private nextRequestId = 1;
  private generation = 0;
  private disposed = false;

  private ensureWorker(): Worker | null {
    if (this.disposed || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./geometricFaceFractions.worker.ts', import.meta.url), {
      type: 'module',
      name: 'flame-lab-geometric-face-fractions',
    });
    worker.onmessage = (event) => {
      const message = event.data;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.type === 'result') pending.resolve(message.result);
      else pending.reject(new Error(message.error || 'La référence géométrique a échoué.'));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Le worker de fractions géométriques a échoué.');
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      worker.terminate();
      if (this.worker === worker) this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  async build(request: GeometricFaceFractionRequest): Promise<GeometricFaceFractionField> {
    if (this.disposed) throw new Error('Le client de fractions géométriques est détruit.');
    const generation = this.generation;
    const worker = this.ensureWorker();
    if (!worker) {
      const fallbackRequest = cloneRequest(request);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (this.disposed || generation !== this.generation) {
        throw new DOMException('Référence géométrique annulée.', 'AbortError');
      }
      return buildGeometricFaceFractionField(fallbackRequest);
    }

    const id = this.nextRequestId;
    this.nextRequestId += 1;
    const transferredTriangles = request.triangles.slice();
    const promise = new Promise<GeometricFaceFractionField>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    worker.postMessage(
      {
        type: 'build',
        id,
        request: {
          ...request,
          triangles: transferredTriangles,
          dimensions: [...request.dimensions],
          worldMinimum: [...request.worldMinimum],
          worldMaximum: [...request.worldMaximum],
        },
      },
      [transferredTriangles.buffer],
    );
    return await promise;
  }

  cancel(reason = 'Référence géométrique remplacée par une requête plus récente.'): void {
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
    this.cancel('Client de fractions géométriques détruit.');
  }
}
