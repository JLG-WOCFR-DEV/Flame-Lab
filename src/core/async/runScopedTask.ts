import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Scope from 'effect/Scope';

/** Promise boundary for on-demand operations; finalizers finish before settlement. */
export async function runScopedTask<A, E>(
  task: Effect.Effect<A, E, Scope.Scope>,
  signal?: AbortSignal,
): Promise<A> {
  signal?.throwIfAborted();
  const exit = await Effect.runPromiseExit(Effect.scoped(task), { signal });
  if (Exit.isSuccess(exit)) return exit.value;
  if (signal?.aborted) throw signal.reason;
  if (Cause.hasInterrupts(exit.cause)) throw new DOMException('Opération annulée.', 'AbortError');
  // Preserve domain errors at the existing Promise API, without FiberFailure wrappers.
  throw Cause.squash(exit.cause);
}
