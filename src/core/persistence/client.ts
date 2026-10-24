/** Lightweight synchronous compatibility edge; no Effect, storage or navigator access at import. */
import { saveAutosave, loadAutosave, clearAutosave, type SceneStorage } from './autosave.ts';
import { validateSceneDocument } from './sceneDocument.ts';
import { createShareUrl, readSceneFromUrl } from './share.ts';

type Runtime = typeof import('./sceneEffects.ts');
export type ClipboardOutcome = { readonly ok: true } | { readonly ok: false; readonly cause: unknown };
export type ShareResult = { readonly copied: true; readonly url: string }
  | { readonly copied: false; readonly url: string; readonly message: string };
export interface ShareOptions {
  readonly baseUrl?: string;
  readonly signal?: AbortSignal;
  /** Getter is deferred until the gesture; may throw on blocked origins. */
  readonly clipboard?: () => Pick<Clipboard, 'writeText'>;
}

export function createScenePersistence(loadRuntime: () => Promise<Runtime> = () => import('./sceneEffects.ts')) {
  let runtime: Runtime | undefined;
  let preparing: Promise<boolean> | undefined;
  const prepare = (): Promise<boolean> => preparing ??= Promise.resolve().then(loadRuntime).then((value) => { runtime = value; return true; }, () => {
    preparing = undefined;
    return false;
  });
  return {
    prepare,
    // All writes finish before return, even during a slow/unavailable chunk.
    // Loading must never queue a stale write or resurrect a cleared autosave.
    validate: (document: unknown) => runtime ? runtime.validate(document) : validateSceneDocument(document),
    save: (document: unknown, storage?: SceneStorage) => runtime ? runtime.save(document, storage) : saveAutosave(document, storage),
    load: (storage?: SceneStorage) => runtime ? runtime.load(storage) : loadAutosave(storage),
    clear: (storage?: SceneStorage) => runtime ? runtime.clear(storage) : clearAutosave(storage),
    readShared: (url: string) => runtime ? runtime.readShared(url) : readSceneFromUrl(url),
    async share(document: unknown, options: ShareOptions = {}): Promise<ShareResult> {
      const { signal } = options;
      signal?.throwIfAborted();
      const base = options.baseUrl ?? globalThis.location.href;
      const url = runtime ? runtime.shareUrl(document, base) : createShareUrl(document, base);
      // No await/import before writeText: WebKit requires the original activation.
      let pending: Promise<ClipboardOutcome>;
      try {
        const clipboard = (options.clipboard ?? (() => navigator.clipboard))();
        pending = Promise.resolve(clipboard.writeText(url)).then(() => ({ ok: true as const }), (cause: unknown) => ({ ok: false as const, cause }));
      } catch (cause) { pending = Promise.resolve({ ok: false, cause }); }
      // Observe the native Promise immediately, including while the chunk loads.
      // Import failure keeps sharing usable; no second clipboard attempt/retry.
      // A cold/hanging chunk must not delay feedback from an already completed
      // native copy. Preparation only changes the backend of future operations.
      if (!runtime) await Promise.race([prepare(), pending]);
      if (runtime) {
        signal?.throwIfAborted();
        return runtime.finishShare(url, pending, signal);
      }
      const outcome = await pending;
      signal?.throwIfAborted();
      return outcome.ok ? { copied: true, url }
        : { copied: false, url, message: 'Copie automatique indisponible. Sélectionnez et copiez le lien.' };
    },
  };
}

/** Immutable runtime code is cached per page; scene documents/storage are never cached. */
export const scenePersistence = createScenePersistence();
