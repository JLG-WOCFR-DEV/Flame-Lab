/**
 * Frame-interval governor, in milliseconds. Pure immutable state: no DOM,
 * wall clock, GPU timing or tier mutation. Feed visible rAF intervals only.
 * A 500 ms mean tracks the frame budget, including regularly missed frames;
 * a direction must persist for 2 s. The median is exposed for the HUD.
 * Recipe/user settings are ceilings, restored gradually when headroom returns.
 */
import { lowerGridTier, type GridTier } from './sim/gridSpec.ts';

export interface QualitySettings {
  readonly raySteps: number;
  readonly renderScale: number;
  readonly pressureCycles: 1 | 2;
}

export interface QualityState extends QualitySettings {
  readonly tier: GridTier;
  readonly ceiling: QualitySettings;
  readonly suggestedTier: GridTier | null;
  readonly medianIntervalMs: number;
  readonly elapsedMs: number;
  readonly lastChangeMs: number;
  readonly trend: -1 | 0 | 1;
  readonly trendMs: number;
  readonly samples: readonly number[];
}

export const QUALITY_HYSTERESIS_MS = 2000;
export const QUALITY_CHANGE_INTERVAL_MS = 1000;
const WINDOW_MS = 500;
const MAX_SAMPLES = 512;
const SLOW_MS = 1000 / 55;
const FAST_MS = 1000 / 59;

function bounded(value: number | undefined, fallback: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value!)) : fallback;
}

export function createQualityState(tier: GridTier, settings: Partial<QualitySettings> = {}): QualityState {
  const ceiling: QualitySettings = {
    raySteps: Math.round(bounded(settings.raySteps, 96, 48, 128)),
    renderScale: bounded(settings.renderScale, 0.75, 0.5, 1),
    pressureCycles: bounded(settings.pressureCycles, 1, 1, 2) >= 2 ? 2 : 1,
  };
  return {
    ...ceiling, ceiling, tier, suggestedTier: null, medianIntervalMs: 0,
    elapsedMs: 0, lastChangeMs: -Infinity, trend: 0, trendMs: 0, samples: [],
  };
}

/** Preserve quality, discard pause/stall history (also used on stop/start). */
export function resetQualityTiming(state: QualityState): QualityState {
  return { ...state, samples: [], trend: 0, trendMs: 0, medianIntervalMs: 0 };
}

function adjusted(state: QualityState, direction: -1 | 1): QualitySettings {
  const { raySteps, renderScale, pressureCycles, ceiling } = state;
  if (direction === -1) {
    if (pressureCycles > 1) return { raySteps, renderScale, pressureCycles: 1 };
    if (renderScale > 0.5) return { raySteps, renderScale: Math.max(0.5, Math.round((renderScale - 0.1) * 100) / 100), pressureCycles };
    return { raySteps: Math.max(48, raySteps - 16), renderScale, pressureCycles };
  }
  if (raySteps < ceiling.raySteps) return { raySteps: Math.min(ceiling.raySteps, raySteps + 16), renderScale, pressureCycles };
  if (renderScale < ceiling.renderScale) return { raySteps, renderScale: Math.min(ceiling.renderScale, Math.round((renderScale + 0.1) * 100) / 100), pressureCycles };
  return { raySteps, renderScale, pressureCycles: ceiling.pressureCycles };
}

/** Consume a series, or one interval per call; chunking has no effect. */
export function updateQuality(state: QualityState, intervalsMs: readonly number[]): QualityState {
  let next = state;
  for (const interval of intervalsMs) next = advance(next, interval);
  return next;
}

function advance(state: QualityState, interval: number): QualityState {
  // Long gaps are visibility/suspension events, never performance evidence.
  if (!Number.isFinite(interval) || interval <= 0 || interval > 250) return resetQualityTiming(state);
  const samples = [...state.samples, interval].slice(-MAX_SAMPLES);
  let span = samples.reduce((sum, value) => sum + value, 0);
  while (samples.length > 1 && span - samples[0] >= WINDOW_MS) span -= samples.shift()!;
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const medianIntervalMs = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  const meanIntervalMs = span / samples.length;
  const trend = span < WINDOW_MS ? 0 : meanIntervalMs > SLOW_MS ? -1 : meanIntervalMs < FAST_MS ? 1 : 0;
  const trendMs = trend === 0 ? 0 : trend === state.trend ? state.trendMs + interval : interval;
  const elapsedMs = state.elapsedMs + interval;
  const next: QualityState = { ...state, samples, medianIntervalMs, trend, trendMs, elapsedMs };
  if (trend === 0 || trendMs < QUALITY_HYSTERESIS_MS || elapsedMs - state.lastChangeMs < QUALITY_CHANGE_INTERVAL_MS) return next;

  const settings = adjusted(next, trend);
  const atFloor = settings.raySteps === 48 && settings.renderScale === 0.5 && settings.pressureCycles === 1;
  // Suggest only after the floor itself has been observed for a full window.
  const alreadyAtFloor = state.raySteps === 48 && state.renderScale === 0.5 && state.pressureCycles === 1;
  const lowerTier = lowerGridTier(state.tier);
  const suggestedTier = trend === -1 && atFloor && alreadyAtFloor && lowerTier !== state.tier ? lowerTier : null;
  if (settings.raySteps === state.raySteps && settings.renderScale === state.renderScale
    && settings.pressureCycles === state.pressureCycles && suggestedTier === state.suggestedTier) return next;
  return { ...next, ...settings, suggestedTier, lastChangeMs: elapsedMs, samples: [], trend: 0, trendMs: 0 };
}
