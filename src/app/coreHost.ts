import type { FlameEngine, FlameCoreOptions } from '../core/engine/FlameEngine.ts';
import { ENGINE_PREFERENCE, selectEngine } from '../core/engine/select.ts';

/** Select before creating either device. Non-default engines stay behind import(). */
export async function createStudioEngine(options: FlameCoreOptions): Promise<FlameEngine> {
  options.signal?.throwIfAborted();
  const requested = options.renderProfile === 'approx'
    ? 'approx'
    : selectEngine(location.search, import.meta.env.DEV, () => localStorage.getItem(ENGINE_PREFERENCE), options.preset ?? 'bois');
  const factory = requested === 'approx'
    ? (await import('../core/approx/ApproxFlameEngine.ts')).ApproxFlameEngine
    : requested === 'wasm'
      ? (await import('../core/wasm/WasmFlameEngine.ts')).WasmFlameEngine
      : (await import('../core/FlameCore.ts')).FlameCore;
  options.signal?.throwIfAborted();
  return factory.create(options);
}

/** Serialise full GPU lifetimes, including cancelled async creation in StrictMode. */
export interface HostedCore {
  start(): void;
  stop(): void;
  warmup(): Promise<void>;
  dispose(): void;
}

let lifetimeTail: Promise<void> = Promise.resolve();

export function createCoreHost<C extends HostedCore>(
  create: (signal: AbortSignal) => Promise<C>,
  onReady: (core: C) => void,
  onError: (error: unknown) => void,
) {
  const abort = new AbortController();
  let core: C | null = null;
  let busy = false;
  let transition: Promise<void> = Promise.resolve();
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  const settled = lifetimeTail.then(async () => {
    if (abort.signal.aborted) return;
    try {
      core = await create(abort.signal);
      if (abort.signal.aborted) return;
      onReady(core);
      await released;
    } catch (error) {
      if (!abort.signal.aborted) onError(error);
    } finally {
      core?.dispose();
      // dispose() defers resource release while warmup owns the GPU graphs.
      await transition.catch(() => {});
      core = null;
    }
  });
  lifetimeTail = settled.catch(() => {});

  return {
    get current(): C | null { return abort.signal.aborted ? null : core; },
    settled,
    /** No rebuild can overlap another warmup or start after unmount. */
    rebuild(change: (current: C) => void): Promise<boolean> {
      const current = core;
      if (!current || busy || abort.signal.aborted) return Promise.resolve(false);
      busy = true;
      transition = (async () => {
        current.stop();
        change(current);
        await current.warmup();
        if (!abort.signal.aborted) current.start();
      })();
      return transition.then(() => !abort.signal.aborted).catch((error: unknown) => {
        current.dispose();
        if (!abort.signal.aborted) onError(error);
        return false;
      }).finally(() => { busy = false; });
    },
    dispose(): void {
      if (abort.signal.aborted) return;
      abort.abort();
      core?.dispose();
      release();
    },
  };
}
