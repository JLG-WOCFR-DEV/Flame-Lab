import { Group } from 'three';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import type { GridSpec } from '../../core/sim/gridSpec.ts';
import { runScopedTask } from '../../core/async/runScopedTask.ts';
import { disposeDecor } from './disposeDecor.ts';
import type { StudioScene } from './catalogue.ts';
import type { SceneDependencies } from './session.ts';

export class DecorLoadError extends Data.TaggedError('DecorLoadError')<{
  readonly stage: 'load' | 'assemble' | 'mask';
  readonly message: string;
  readonly cause: unknown;
}> {}

const failure = (stage: DecorLoadError['stage'], cause: unknown) => new DecorLoadError({
  stage, cause, message: cause instanceof Error ? cause.message : String(cause),
});

interface DecorLoad {
  readonly scene: StudioScene;
  readonly grid: GridSpec;
  readonly dependencies: SceneDependencies;
  readonly current: () => boolean;
  readonly commit: (root: Group, mask: Uint8Array) => void;
}

/** The scope owns pending resources; a successful commit transfers them to the session. */
export function loadDecorEffect(input: DecorLoad, signal: AbortSignal): Promise<boolean> {
  const { scene, grid, dependencies, current, commit } = input;
  return runScopedTask(Effect.gen(function* () {
    const owned = yield* Effect.acquireRelease(
      // Acquisition is uninterruptible: a loader that ignores cancellation must
      // finish before its late GLTF resources can be registered and released.
      // The external signal still aborts fetch and is checked by the real loader.
      Effect.tryPromise({
        try: () => dependencies.load(scene.asset, signal).then((root) => ({ root, retained: false })),
        catch: (cause) => failure('load', cause),
      }),
      (owned) => Effect.sync(() => { if (!owned.retained) disposeDecor(owned.root); }),
    );
    if (!current()) return false;
    const { assembleDecor } = yield* Effect.tryPromise({
      try: () => import('./decor.ts'), catch: (cause) => failure('assemble', cause),
    });
    if (!current()) return false;
    const assembled = yield* Effect.try({
      try: () => {
        const model = owned.root;
        const root = new Group();
        root.add(model);
        // Register the container before assembly can allocate props or fail.
        owned.root = root;
        return assembleDecor(model, scene, root);
      },
      catch: (cause) => failure('assemble', cause),
    });
    owned.root = assembled.root;
    const mask = yield* Effect.tryPromise({
      try: () => dependencies.mask(grid, [0, 0, 0], assembled.meshes, signal),
      catch: (cause) => failure('mask', cause),
    });
    if (!current()) return false;
    yield* Effect.sync(() => { commit(owned.root, mask); owned.retained = true; });
    return true;
  }), signal);
}
