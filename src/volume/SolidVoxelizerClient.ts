import {
  voxelizeTriangleSoup,
  type SolidVoxelizationRequest,
  type SolidVoxelizationResult,
} from './solidVoxelizer.ts';
import {
  computeSolidVoxelizationCacheKey,
  SolidVoxelizationCache,
  type SolidVoxelizationCacheStats,
} from './SolidVoxelizationCache.ts';

export interface SolidVoxelizationWorkerResult extends SolidVoxelizationResult {
  buildMilliseconds: number;
  cacheHit: boolean;
  cacheKey: string;
  hashMilliseconds: number;
  cacheRestoreMilliseconds: number;
  cacheStats: SolidVoxelizationCacheStats;
}

interface PendingRequest {
  resolve: (result: SolidVoxelizationWorkerResult) => void;
  reject: (error: Error) => void;
}

function cloneRequestForFallback(request: SolidVoxelizationRequest): SolidVoxelizationRequest {
  return {
    ...request,
    triangles: request.triangles.slice(),
    dimensions: [...request.dimensions] as [number, number, number],
    worldMinimum: [...request.worldMinimum] as [number, number, number],
    worldMaximum: [...request.worldMaximum] as [number, number, number],
  };
}

export class SolidVoxelizerClient {
  private worker: Worker | null = null;
  private nextRequestId = 1;
  private pending = new Map<number, PendingRequest>();
  private disposed = false;
  private generation = 0;
  private readonly cache: SolidVoxelizationCache;

  constructor(options: { cacheByteBudget?: number } = {}) {
    this.cache = new SolidVoxelizationCache(options.cacheByteBudget);
  }

  private ensureWorker(): Worker | null {
    if (this.disposed || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./solidVoxelizer.worker.ts', import.meta.url), {
      type: 'module',
      name: 'flame-lab-solid-voxelizer',
    });
    worker.onmessage = (event) => {
      const message = event.data;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.type === 'result') pending.resolve(message.result);
      else pending.reject(new Error(message.error || 'La voxelisation a échoué.'));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Le worker de voxelisation a échoué.');
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      worker.terminate();
      if (this.worker === worker) this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  async voxelize(request: SolidVoxelizationRequest): Promise<SolidVoxelizationWorkerResult> {
    if (this.disposed) throw new Error('Le client de voxelisation est détruit.');
    const hashStarted = performance.now();
    const cacheKey = computeSolidVoxelizationCacheKey(request);
    const hashMilliseconds = performance.now() - hashStarted;
    const cacheRestoreStarted = performance.now();
    const cached = this.cache.get(cacheKey);
    const cacheRestoreMilliseconds = performance.now() - cacheRestoreStarted;
    if (cached) {
      return {
        ...cached,
        buildMilliseconds: 0,
        cacheHit: true,
        cacheKey,
        hashMilliseconds,
        cacheRestoreMilliseconds,
        cacheStats: this.cache.getStats(),
      };
    }

    const generation = this.generation;
    const worker = this.ensureWorker();
    if (!worker) {
      const fallbackRequest = cloneRequestForFallback(request);
      const start = performance.now();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (generation !== this.generation || this.disposed) {
        throw new DOMException('Voxelisation annulée.', 'AbortError');
      }
      const result = voxelizeTriangleSoup(fallbackRequest);
      const buildMilliseconds = performance.now() - start;
      this.cache.set(cacheKey, result);
      return {
        ...result,
        buildMilliseconds,
        cacheHit: false,
        cacheKey,
        hashMilliseconds,
        cacheRestoreMilliseconds,
        cacheStats: this.cache.getStats(),
      };
    }

    const id = this.nextRequestId;
    this.nextRequestId += 1;
    const transferredTriangles = request.triangles.slice();
    const promise = new Promise<SolidVoxelizationWorkerResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    worker.postMessage(
      {
        type: 'voxelize',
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
    const result = await promise;
    this.cache.set(cacheKey, result);
    return {
      ...result,
      cacheHit: false,
      cacheKey,
      hashMilliseconds,
      cacheRestoreMilliseconds,
      cacheStats: this.cache.getStats(),
    };
  }

  clearCache(): void {
    this.cache.clear();
  }

  getCacheStats(): SolidVoxelizationCacheStats {
    return this.cache.getStats();
  }

  setCacheByteBudget(byteBudget: number): void {
    this.cache.setByteBudget(byteBudget);
  }

  cancel(reason = 'Voxelisation remplacée par une requête plus récente.'): void {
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
    this.cancel('Client de voxelisation détruit.');
  }
}
