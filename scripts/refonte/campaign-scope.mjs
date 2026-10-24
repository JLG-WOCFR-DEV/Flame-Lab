/** Node-only Effect scopes around browser resources, outside measurement windows. */
import { AsyncLocalStorage } from 'node:async_hooks';
import * as Cause from 'effect/Cause';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Scope from 'effect/Scope';

const currentSignal = new AsyncLocalStorage();
export class CampaignResourceError extends Data.TaggedError('CampaignResourceError') {}
const failure = (stage, resource, cause) => new CampaignResourceError({
  stage, resource, cause, message: `${resource} (${stage}): ${cause instanceof Error ? cause.message : String(cause)}`,
});

/**
 * Promise facade for existing sequential harnesses. Acquisition registers its
 * finalizer before returning; close/detach/remove run once in reverse order.
 * Playwright Promises cannot generally be aborted: drain the current callback
 * before cleanup, checking the shared signal before any further acquisition.
 * Keep native Playwright deadlines; no retry, timing change or parallel GPU run.
 */
export async function withCampaignScope(action, { signal: suppliedSignal, events = process } = {}) {
  const inherited = suppliedSignal ?? currentSignal.getStore();
  const controller = inherited ? undefined : new AbortController();
  const signal = inherited ?? controller.signal;
  const interrupt = (name) => controller.abort(new DOMException(`Campagne interrompue (${name}).`, 'AbortError'));
  const onInt = () => interrupt('SIGINT'), onTerm = () => interrupt('SIGTERM'), onHup = () => interrupt('SIGHUP');
  const cleanupErrors = new Set();
  const releases = new Map();
  let open = true;
  if (controller) { events.on('SIGINT', onInt); events.on('SIGTERM', onTerm); events.on('SIGHUP', onHup); }
  try {
    signal.throwIfAborted();
    const exit = await currentSignal.run(signal, () => Effect.runPromiseExit(Effect.scoped(Effect.gen(function* () {
      const scope = yield* Effect.scope;
      const resources = {
        signal,
        check: () => signal.throwIfAborted(),
        async acquire(label, acquire, release) {
          if (!open) throw new Error('Campaign scope already closed.');
          signal.throwIfAborted();
          const acquired = Effect.acquireRelease(
            Effect.tryPromise({ try: acquire, catch: (cause) => failure('acquire', label, cause) }),
            (value) => Effect.promise(async () => {
              try { await resources.release(value); } catch (error) { cleanupErrors.add(error); }
            }),
          ).pipe(Effect.tap((value) => Effect.sync(() => {
            let released;
            releases.set(value, () => released ??= Promise.resolve().then(() => release(value))
              .catch((cause) => { throw failure('release', label, cause); }));
          })), Effect.provideService(Scope.Scope, scope));
          const result = await Effect.runPromiseExit(acquired);
          if (Exit.isFailure(result)) throw Cause.squash(result.cause);
          signal.throwIfAborted();
          return result.value;
        },
        async release(value) {
          const release = releases.get(value);
          if (!release) throw new Error('Resource is not owned by this campaign scope.');
          return release();
        },
      };
      return yield* Effect.uninterruptible(Effect.tryPromise({
        try: async () => {
          try { const result = await action(resources); signal.throwIfAborted(); return result; }
          finally { open = false; }
        },
        catch: (cause) => cause,
      }));
    }))));
    const errors = [...cleanupErrors];
    if (Exit.isFailure(exit)) errors.unshift(Cause.squash(exit.cause));
    const unique = [...new Set(errors)];
    if (unique.length > 1) throw new AggregateError(unique, 'Campagne échouée ; voir les erreurs et finalisations.');
    if (unique.length) throw unique[0];
    return exit.value;
  } finally {
    open = false;
    if (controller) { events.off('SIGINT', onInt); events.off('SIGTERM', onTerm); events.off('SIGHUP', onHup); }
  }
}

// The enclosing scope owns process signals. Playwright's default SIGINT
// handler can exit the process before our profile/CDP finalizers have drained.
export const campaignLaunchOptions = (options) => ({
  ...options, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
});

/** A fresh profile/process per case, closed before the next GPU case starts. */
export async function withPersistentBrowser(directory, browserType, options, action) {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  return withCampaignScope(async (resources) => {
    const profile = await resources.acquire('browser profile', () => mkdtemp(join(directory, '.profile-')),
      (profile) => rm(profile, { recursive: true, force: true }));
    const context = await resources.acquire('browser context', () => browserType.launchPersistentContext(profile, campaignLaunchOptions(options)),
      (context) => context.close());
    return action(context, resources, profile);
  });
}

/** Observe rejections immediately, but drain every accepted frame before returning. */
export function createCaptureWrites() {
  const pending = [], errors = [];
  return {
    add(promise) { pending.push(Promise.resolve(promise).catch((error) => { errors.push(error); })); },
    async flush() {
      await Promise.all(pending);
      if (errors.length) throw new AggregateError(errors, 'Écriture des captures échouée.');
    },
  };
}

/** Stop, unsubscribe, then drain writes even if one cleanup fails. CDP stays with its parent scope. */
export function withScreencast(cdp, onFrame, flush, action) {
  return withCampaignScope(async (resources) => {
    await resources.acquire('capture writes', () => Promise.resolve(Symbol()), flush);
    await resources.acquire('screencast listener', async () => {
      cdp.on('Page.screencastFrame', onFrame); return onFrame;
    }, (listener) => cdp.off('Page.screencastFrame', listener));
    // Register stop before start: a transport failure may follow a partial start.
    await resources.acquire('screencast', () => Promise.resolve(Symbol()), () => cdp.send('Page.stopScreencast'));
    await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 1280, maxHeight: 900, everyNthFrame: 1 });
    return action();
  });
}
