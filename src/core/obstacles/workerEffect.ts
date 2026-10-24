import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { runScopedTask } from '../async/runScopedTask.ts';
import type { ObstacleRequest } from './contracts.ts';

export class ObstacleWorkerError extends Data.TaggedError('ObstacleWorkerError')<{
  readonly stage: 'create' | 'transport' | 'response' | 'worker';
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Own the module Worker until success, error or interruption; no GPU access. */
export function runObstacleWorker(request: ObstacleRequest, signal?: AbortSignal): Promise<Uint8Array> {
  return runScopedTask(Effect.gen(function* () {
    const worker = yield* Effect.acquireRelease(
      Effect.try({
        try: () => new Worker(new URL('./obstacle.worker.ts', import.meta.url), { type: 'module' }),
        catch: (cause) => new ObstacleWorkerError({ stage: 'create', message: 'Création du Worker obstacle impossible.', cause }),
      }),
      (worker) => Effect.sync(() => {
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
        worker.terminate();
      }),
    );
    return yield* Effect.callback<Uint8Array, ObstacleWorkerError>((resume) => {
      // Acquisition registers its finalizer without interruption. Recheck before
      // dispatch in case the external signal fired during Worker construction.
      if (signal?.aborted) { resume(Effect.interrupt); return; }
      const fail = (stage: ObstacleWorkerError['stage'], message: string, cause?: unknown) =>
        resume(Effect.fail(new ObstacleWorkerError({ stage, message, cause })));
      worker.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (!data || typeof data !== 'object') {
          fail('response', 'Réponse obstacle invalide.');
        } else if ('error' in data && typeof data.error === 'string') {
          const cause = new Error(data.error);
          if ('name' in data && typeof data.name === 'string') cause.name = data.name;
          fail('worker', data.error, cause);
        } else if ('mask' in data && data.mask instanceof Uint8Array && data.mask.length === request.grid.cellCount) {
          resume(Effect.succeed(data.mask));
        } else fail('response', 'Réponse obstacle invalide.');
      };
      worker.onerror = (event) => {
        event.preventDefault();
        fail('worker', event.message || 'Échec du Worker obstacle.');
      };
      worker.onmessageerror = () => fail('transport', 'Réponse du Worker obstacle illisible.');
      try {
        worker.postMessage(request, request.meshes.map((snapshot) => snapshot.triangles.buffer));
      } catch (cause) {
        fail('transport', cause instanceof Error ? cause.message : 'Transfert obstacle impossible.', cause);
      }
    });
  }), signal);
}
