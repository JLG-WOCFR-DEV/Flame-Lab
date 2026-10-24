/** On-demand CPU effects. The strict v1 codec remains the only schema authority. */
import * as Context from 'effect/Context';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Cause from 'effect/Cause';
import { runScopedTask } from '../async/runScopedTask.ts';
import { AUTOSAVE_KEY, type PersistenceResult, type SceneStorage } from './autosave.ts';
import { SceneDocumentError, validateSceneDocument, parseSceneDocument, type SceneDocument } from './sceneDocument.ts';
import { createShareUrl, readSceneFromUrl } from './share.ts';
import type { ClipboardOutcome, ShareResult } from './client.ts';

export class ScenePersistenceError extends Data.TaggedError('ScenePersistenceError')<{
  readonly stage: 'validate' | 'parse' | 'serialize' | 'read' | 'write' | 'remove' | 'share' | 'clipboard';
  readonly message: string;
  readonly cause: unknown;
}> {}

const failure = (stage: ScenePersistenceError['stage'], cause: unknown, message: string) =>
  new ScenePersistenceError({ stage, cause, message: cause instanceof SceneDocumentError ? cause.message : message });

/** Resolve the getter inside the operation, after validation for writes. */
export const SceneStorageAccess = Context.Service<{ readonly resolve: () => SceneStorage }>('flame-core/SceneStorageAccess');
export const validateSceneEffect = (value: unknown) => Effect.try({
  try: () => validateSceneDocument(value),
  catch: (cause) => failure('validate', cause, 'Document de scène illisible.'),
});
export const parseSceneEffect = (json: string) => Effect.try({
  try: () => parseSceneDocument(json), catch: (cause) => failure('parse', cause, 'Document de scène illisible.'),
});
export const serializeSceneEffect = (value: unknown) => Effect.gen(function* () {
  const document = yield* validateSceneEffect(value);
  return yield* Effect.try({ try: () => JSON.stringify(document), catch: (cause) => failure('serialize', cause, 'Sérialisation de la scène impossible.') });
});
export const shareUrlEffect = (value: unknown, base: string) => Effect.try({
  try: () => createShareUrl(value, base), catch: (cause) => failure('share', cause, 'Création du lien de scène impossible.'),
});
export const readSharedSceneEffect = (url: string) => Effect.try({
  try: () => readSceneFromUrl(url), catch: (cause) => failure('share', cause, 'Lecture du lien de scène impossible.'),
});
export const saveSceneEffect = (value: unknown) => Effect.gen(function* () {
  const json = yield* serializeSceneEffect(value);
  const storage = yield* SceneStorageAccess;
  yield* Effect.try({
    try: () => storage.resolve().setItem(AUTOSAVE_KEY, json),
    catch: (cause) => failure('write', cause, 'Sauvegarde locale impossible : stockage indisponible ou quota dépassé.'),
  });
});
export const loadSceneEffect = Effect.gen(function* () {
  const storage = yield* SceneStorageAccess;
  const json = yield* Effect.try({
    try: () => storage.resolve().getItem(AUTOSAVE_KEY),
    catch: (cause) => failure('read', cause, 'Lecture de la sauvegarde locale impossible : stockage indisponible.'),
  });
  return json === null ? null : yield* parseSceneEffect(json);
});
export const clearSceneEffect = Effect.gen(function* () {
  const storage = yield* SceneStorageAccess;
  yield* Effect.try({
    try: () => storage.resolve().removeItem(AUTOSAVE_KEY),
    catch: (cause) => failure('remove', cause, 'Suppression de la sauvegarde locale impossible : stockage indisponible.'),
  });
});

function runSync<A>(task: Effect.Effect<A, ScenePersistenceError>): A {
  const exit = Effect.runSyncExit(task);
  if (Exit.isSuccess(exit)) return exit.value;
  throw Cause.squash(exit.cause);
}
function storageResult<A>(task: Effect.Effect<A, ScenePersistenceError, typeof SceneStorageAccess.Identifier>, storage?: SceneStorage): PersistenceResult<A> {
  return runSync(task.pipe(
    Effect.provideService(SceneStorageAccess, { resolve: () => {
      const resolved = storage ?? globalThis.localStorage;
      if (!resolved) throw new Error('Stockage absent.');
      return resolved;
    } }),
    Effect.map((value): PersistenceResult<A> => ({ ok: true, value })),
    Effect.catchTag('ScenePersistenceError', (error) => Effect.succeed({ ok: false as const, message: error.message })),
  ));
}
// Promise/throwing boundaries preserve the existing public contracts.
export const validate = (value: unknown): SceneDocument => runSync(validateSceneEffect(value));
export const save = (value: unknown, storage?: SceneStorage) => storageResult(saveSceneEffect(value), storage);
export const load = (storage?: SceneStorage) => storageResult(loadSceneEffect, storage);
export const clear = (storage?: SceneStorage) => storageResult(clearSceneEffect, storage);
export const shareUrl = (value: unknown, base: string) => runSync(shareUrlEffect(value, base));
export const readShared = (url: string) => runSync(readSharedSceneEffect(url));

/** Clipboard was started in the user gesture; this scope only observes its result. */
export function finishShare(url: string, pending: Promise<ClipboardOutcome>, signal?: AbortSignal): Promise<ShareResult> {
  return runScopedTask(Effect.gen(function* () {
    const outcome = yield* Effect.promise(() => pending);
    if (!outcome.ok) return yield* Effect.fail(failure('clipboard', outcome.cause, 'Copie automatique indisponible. Sélectionnez et copiez le lien.'));
    return { copied: true as const, url };
  }).pipe(Effect.catchTag('ScenePersistenceError', (error) => Effect.succeed({ copied: false as const, url, message: error.message }))), signal);
}
