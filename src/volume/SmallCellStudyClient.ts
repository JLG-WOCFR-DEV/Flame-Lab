import {
  runSmallCellConservationStudy,
  type SmallCellConservationStudyReport,
  type SmallCellStudyOptions,
} from './smallCellStateRedistribution.ts';

export interface SmallCellStudyRequest {
  packedApertures: Uint8Array;
  dimensions: readonly [number, number, number];
  options?: SmallCellStudyOptions;
}

interface PendingRequest {
  resolve: (report: SmallCellConservationStudyReport) => void;
  reject: (error: Error) => void;
}

export class SmallCellStudyClient {
  private worker: Worker | null = null;
  private nextRequestId = 1;
  private pending = new Map<number, PendingRequest>();
  private generation = 0;
  private disposed = false;

  private ensureWorker(): Worker | null {
    if (this.disposed || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./smallCellStudy.worker.ts', import.meta.url), {
      type: 'module',
      name: 'flame-lab-small-cell-study',
    });
    worker.onmessage = (event) => {
      const message = event.data;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.type === 'result') pending.resolve(message.report);
      else pending.reject(new Error(message.error || 'L’étude petites cellules a échoué.'));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Le Worker petites cellules a échoué.');
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      worker.terminate();
      if (this.worker === worker) this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  async run(request: SmallCellStudyRequest): Promise<SmallCellConservationStudyReport> {
    if (this.disposed) throw new Error('Le client petites cellules est détruit.');
    const generation = this.generation;
    const worker = this.ensureWorker();
    if (!worker) {
      const packedApertures = request.packedApertures.slice();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (this.disposed || generation !== this.generation) {
        throw new DOMException('Étude petites cellules annulée.', 'AbortError');
      }
      return runSmallCellConservationStudy(
        packedApertures,
        request.dimensions,
        request.options,
      );
    }

    const id = this.nextRequestId;
    this.nextRequestId += 1;
    const packedApertures = request.packedApertures.slice();
    const promise = new Promise<SmallCellConservationStudyReport>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    worker.postMessage({
      type: 'run',
      id,
      request: {
        packedApertures,
        dimensions: [...request.dimensions],
        options: request.options ?? {},
      },
    }, [packedApertures.buffer]);
    const report = await promise;
    if (this.disposed || generation !== this.generation) {
      throw new DOMException('Résultat petites cellules obsolète.', 'AbortError');
    }
    return report;
  }

  cancel(reason = 'Étude petites cellules remplacée.') {
    this.generation += 1;
    const error = new DOMException(reason, 'AbortError');
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancel('Client petites cellules détruit.');
  }
}
