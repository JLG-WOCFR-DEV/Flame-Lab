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

/** Privacy-filtered WebGPU adapter info fields inspected for modest/integrated GPUs. */
export interface StartupAdapterInfo {
  readonly isFallbackAdapter?: boolean;
  readonly vendor?: string;
  readonly architecture?: string;
  readonly device?: string;
  readonly description?: string;
}

/** Optional, privacy-filtered hints. Unknown GPU names stay neutral. */
export interface StartupSignals {
  readonly adapter?: {
    readonly info?: StartupAdapterInfo;
    /** Older WebGPU implementations expose this on the adapter itself. */
    readonly isFallbackAdapter?: boolean;
  } | null;
  readonly deviceMemory?: number;
  readonly coarsePointer?: boolean;
  readonly screen?: { readonly width: number; readonly height: number };
}

const MODEST_GPU_PATTERNS: readonly RegExp[] = [
  /\b(swiftshader|llvmpipe|microsoft\s+basic\s+render)\b/i,
  /\bintel\b.*\b(uhd|iris|hd\s*graphics|gma|integrated)\b/i,
  /\b(uhd\s*graphics|iris(?:\((?:r|tm)\))?\s*(?:xe|plus|pro)?\s*graphics|iris\s*xe)\b/i,
  /\bintel\b.*\b(gen-(?:9|11|12lp)|xe-lp(?:g)?)\b/i,
  /\bradeon(?:\(tm\))?\s+graphics\b/i,
  /\bradeon(?:\(tm\))?\s+(?:vega\s*(?:3|6|7|8|9|10|11)\b|r[2-7]\s+graphics\b|(?:610|660|680|740|760|780|840|860|880|890)m\b)/i,
  /\bamd\b.*\b(integrated|apu)\b/i,
  /\b(?:geforce\s+)?mx\s*\d{3}\b/i,
  /\bgeforce\s+gt\s*\d{3,4}\b/i,
  /\bgtx\s*(?:10[567]0|1650|[6789]\d{2})\b/i,
  /\brx\s*(?:4[678]0|5[5678]0)\b/i,
];

function isModestGpuInfo(info?: StartupAdapterInfo): boolean {
  if (!info) return false;
  const text = [info.vendor, info.architecture, info.device, info.description]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' ');
  return text.length > 0 && MODEST_GPU_PATTERNS.some((pattern) => pattern.test(text));
}

/** First-visit budget, not a GPU benchmark. Missing/invalid hints are neutral. */
export function chooseStartupTier(signals: StartupSignals = {}): Extract<GridTier, 'S' | 'M'> {
  const memory = signals.deviceMemory;
  const screen = signals.screen;
  const smallScreen = screen && Number.isFinite(screen.width) && Number.isFinite(screen.height)
    && screen.width > 0 && screen.height > 0 && Math.min(screen.width, screen.height) <= 600;
  return signals.adapter?.info?.isFallbackAdapter === true || signals.adapter?.isFallbackAdapter === true
    || isModestGpuInfo(signals.adapter?.info)
    || (Number.isFinite(memory) && memory! > 0 && memory! <= 4)
    || signals.coarsePointer === true || smallScreen ? 'S' : 'M';
}

/** Without WebGPU, start directly on the approximated engine; modest GPUs start on fluid. */
export function startupRenderProfile(tier: 'S' | 'M', hasWebGpu: boolean): 'approx' | 'fluid' | 'balanced' {
  if (!hasWebGpu) return 'approx';
  return tier === 'S' ? 'fluid' : 'balanced';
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
