import type { GridTier } from '../core/sim/gridSpec.ts';
import type { SceneStorage } from '../core/persistence/index.ts';

/** Marks the first visit as done, even when the user never edits (no autosave). */
export const STARTUP_TIER_KEY = 'flame-core:startup-tier:v1';

function storageOrDefault(storage?: Pick<SceneStorage, 'getItem'> | Pick<SceneStorage, 'setItem'>) {
  return storage ?? globalThis.localStorage;
}

/** Tier chosen on the first visit, or null when none was recorded or storage is unreadable. */
export function loadStartupTier(storage?: Pick<SceneStorage, 'getItem'>): 'S' | 'M' | null {
  try {
    const value = (storageOrDefault(storage) as Pick<SceneStorage, 'getItem'>).getItem(STARTUP_TIER_KEY);
    return value === 'S' || value === 'M' ? value : null;
  } catch { return null; }
}

/** Best effort: a blocked or full storage only means detection runs again next time. */
export function saveStartupTier(tier: 'S' | 'M', storage?: Pick<SceneStorage, 'setItem'>): void {
  try { (storageOrDefault(storage) as Pick<SceneStorage, 'setItem'>).setItem(STARTUP_TIER_KEY, tier); } catch { /* ignored */ }
}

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

/** A light TSL profile keeps the studio’s WebGPU error and manual approximate option accessible. */
export function startupRenderProfile(tier: 'S' | 'M', hasWebGpu: boolean): 'fluid' | 'balanced' {
  return tier === 'S' || !hasWebGpu ? 'fluid' : 'balanced';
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
