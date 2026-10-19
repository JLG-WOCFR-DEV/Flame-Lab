import type { GridTier } from '../core/sim/gridSpec.ts';

/** Optional, privacy-filtered hints. Unknown GPU names never imply a tier. */
export interface StartupSignals {
  readonly adapter?: {
    readonly info?: { readonly isFallbackAdapter?: boolean };
    /** Older WebGPU implementations expose this on the adapter itself. */
    readonly isFallbackAdapter?: boolean;
  } | null;
  readonly deviceMemory?: number;
  readonly coarsePointer?: boolean;
  readonly screen?: { readonly width: number; readonly height: number };
}

/** First-visit budget, not a GPU benchmark. Missing/invalid hints are neutral. */
export function chooseStartupTier(signals: StartupSignals = {}): Extract<GridTier, 'S' | 'M'> {
  const memory = signals.deviceMemory;
  const screen = signals.screen;
  const smallScreen = screen && Number.isFinite(screen.width) && Number.isFinite(screen.height)
    && screen.width > 0 && screen.height > 0 && Math.min(screen.width, screen.height) <= 600;
  return signals.adapter?.info?.isFallbackAdapter === true || signals.adapter?.isFallbackAdapter === true
    || (Number.isFinite(memory) && memory! > 0 && memory! <= 4)
    || signals.coarsePointer === true || smallScreen ? 'S' : 'M';
}

/** Metadata only: no device, renderer, GPU allocation or field readback. */
export async function detectStartupTier(signal: AbortSignal): Promise<'S' | 'M'> {
  signal.throwIfAborted();
  const hints: StartupSignals = {
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    screen: { width: window.screen.width, height: window.screen.height },
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Same power preference as the core renderer. The optional hint must not
    // hold up initialization if adapter discovery is slow or denied.
    const adapter = await Promise.race([
      navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 500); }),
    ]);
    signal.throwIfAborted();
    return chooseStartupTier({ ...hints, adapter });
  } catch {
    signal.throwIfAborted();
    return chooseStartupTier(hints);
  } finally {
    clearTimeout(timer);
  }
}
