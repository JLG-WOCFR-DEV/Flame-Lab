import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { runScopedTask } from '../async/runScopedTask.ts';
import type { StillCaptureOptions, StillCaptureTarget } from './captureStill.ts';

export class StillCaptureError extends Data.TaggedError('StillCaptureError')<{
  readonly stage: 'render' | 'encode';
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** The callback scope ignores late encodes and drains an in-flight render on cancellation. */
export function captureStillEffect(target: StillCaptureTarget, options: StillCaptureOptions): Promise<Blob> {
  const { signal } = options;
  return runScopedTask(Effect.gen(function* () {
    const pending = yield* Effect.acquireRelease(
      Effect.sync(() => ({ active: true, rendering: undefined as Promise<void> | undefined })),
      (pending) => Effect.promise(async () => {
        pending.active = false;
        // Rendering can use the existing GPU renderer. Never settle cancellation
        // while a non-abortable render Promise is still touching that renderer.
        await pending.rendering?.catch(() => {});
      }),
    );
    return yield* Effect.callback<Blob, StillCaptureError>((resume) => {
      const finish = (effect: Effect.Effect<Blob, StillCaptureError>) => {
        if (!pending.active || signal?.aborted) return;
        pending.active = false;
        resume(effect);
      };
      const fail = (stage: StillCaptureError['stage'], message: string, cause?: unknown) =>
        finish(Effect.fail(new StillCaptureError({ stage, message, cause })));
      const encode = () => {
        if (!pending.active || signal?.aborted) return;
        try {
          target.canvas.toBlob((blob) => {
            if (!blob || blob.size === 0) fail('encode', 'Photo impossible : encodage de l’image échoué.');
            else finish(Effect.succeed(blob));
          }, options.type ?? 'image/png', options.quality);
        } catch (cause) {
          fail('encode', 'Photo impossible : accès au canevas ou encodage refusé.', cause);
        }
      };
      if (signal?.aborted) { resume(Effect.interrupt); return; }
      try {
        const frame = target.renderFrame();
        if (frame) {
          pending.rendering = Promise.resolve(frame);
          void pending.rendering.then(encode, (cause) => fail('render', 'Photo impossible : rendu de la scène échoué.', cause));
        } else {
          // No Effect yield or Promise hop between the composed draw and toBlob.
          encode();
        }
      } catch (cause) {
        fail('render', 'Photo impossible : rendu de la scène échoué.', cause);
      }
      return Effect.sync(() => { pending.active = false; });
    });
  }), signal);
}
