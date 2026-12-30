/**
 * Frame-interval governor, in milliseconds. Pure immutable state: no DOM,
 * wall clock, GPU timing or tier mutation. Feed visible rAF intervals only.
 * A 500 ms mean tracks the frame budget, including regularly missed frames;
 * the default hold is 2 s. The median is exposed for the HUD.
 * Recipe/user settings are ceilings, restored gradually when headroom returns.
 *
 * Degradation order: simulation sub-steps 2 → 1 first (a late frame no longer
 * triggers a double step, which locked overloaded scenes at 30 fps; the
 * simulation may then run slightly slower than real time), then pressure
 * cycles, the second detail octave (C83, Ultra), render scale, ray steps.
 * Recovery restores in the reverse order.
 *
 * C83: a degradation that immediately follows a recovery returns to the level
 * the recovery left, which held the cadence, instead of taking a new (possibly
 * proportional) step; the level that failed is then retried only after a hold
 * that doubles on each failure (4 s up to 16 s), so a recovery into an
 * unaffordable level (the second octave of Ultra) does not oscillate faster or
 * wider than the 0.1 render-scale steps of before.
 *
 * C83 second review: after three consecutive failed retries of the second octave,
 * that octave is no longer retried for the scene (other settings still recover);
 * `rearmQualityRetries` (scene reset) or a new state (recipe, grid, profile) re-arms it.
 * C83 third review: a suspended octave is probed again once the cadence has held without
 * any degradation for 60 s, then 120, 240 s… after each failed probe (capped at 16 min),
 * so an overload that passes (another tab, a compilation) no longer costs it for good,
 * while a GPU that never holds it pays one short overload per doubling hold.
 * `withOctaveCeiling` changes the octave ceiling alone, keeping the governed values.
 */
import { lowerGridTier, type GridTier } from './sim/gridSpec.ts';
import type { RenderProfileId } from './renderProfiles.ts';

export interface QualitySettings {
  readonly raySteps: number;
  readonly renderScale: number;
  readonly pressureCycles: 1 | 2;
  /** Fixed simulation steps allowed per frame (catch-up budget). */
  readonly maxSubsteps: 1 | 2;
  /**
   * C83: detail-noise octaves of the raymarch. The governor only ever drops 2 → 1;
   * Brasier can shed its last octave at the floor. The default ceiling is 1.
   */
  readonly detailOctaves: 0 | 1 | 2;
}

export interface QualityBounds {
  readonly minRaySteps: number;
  readonly maxRaySteps: number;
  readonly minRenderScale: number;
}

export const DEFAULT_QUALITY_BOUNDS: QualityBounds = Object.freeze({
  minRaySteps: 48,
  maxRaySteps: 128,
  minRenderScale: 0.5,
});

/** Governor floors and ceilings aligned with each render profile. */
export const PROFILE_QUALITY_BOUNDS: Readonly<Record<RenderProfileId, QualityBounds>> = Object.freeze({
  approx: Object.freeze({ minRaySteps: 32, maxRaySteps: 128, minRenderScale: 0.38 }),
  fluid: Object.freeze({ minRaySteps: 32, maxRaySteps: 128, minRenderScale: 0.45 }),
  balanced: DEFAULT_QUALITY_BOUNDS,
  detailed: Object.freeze({ minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 }),
  ultra: Object.freeze({ minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 }),
});

export function qualityBoundsForProfile(profile?: RenderProfileId): QualityBounds {
  return profile ? PROFILE_QUALITY_BOUNDS[profile] : DEFAULT_QUALITY_BOUNDS;
}

export interface QualityState extends QualitySettings {
  readonly tier: GridTier;
  readonly ceiling: QualitySettings;
  readonly bounds: QualityBounds;
  readonly suggestedTier: GridTier | null;
  readonly medianIntervalMs: number;
  readonly elapsedMs: number;
  readonly lastChangeMs: number;
  readonly trend: -1 | 0 | 1;
  readonly trendMs: number;
  readonly samples: readonly number[];
  /** C83: direction of the last change (0 before any). */
  readonly lastDirection: -1 | 0 | 1;
  /** C83: settings the last recovery left, which held the cadence. */
  readonly stable: QualitySettings | null;
  /** C83: level a recovery reached and had to leave, retried after `retryAtMs`. */
  readonly failed: QualitySettings | null;
  readonly retryAtMs: number;
  readonly retryHoldMs: number;
  /** C83: consecutive failed retries of the second octave; at the maximum it is no longer retried. */
  readonly octaveFailures: number;
  /** C83 third review: time of the last degradation; a suspended octave is probed after a long stable hold. */
  readonly lastDropMs: number;
}

export const QUALITY_HYSTERESIS_MS = 2000;
export const QUALITY_CHANGE_INTERVAL_MS = 1000;
/** C83: first and longest hold before retrying a level that failed right after a recovery. */
export const QUALITY_RETRY_MIN_MS = 4000;
export const QUALITY_RETRY_MAX_MS = 16000;
/** C83: a slowdown this soon after a recovery is blamed on that recovery. */
export const QUALITY_REVERT_WINDOW_MS = 2 * QUALITY_HYSTERESIS_MS;
/** C83: consecutive failed retries after which the second octave is no longer retried. */
export const QUALITY_OCTAVE_MAX_FAILURES = 3;
/** C83 third review: stable hold before probing a suspended octave, doubled on each failed probe, and its cap. */
export const QUALITY_OCTAVE_PROBE_MS = 60000;
export const QUALITY_OCTAVE_PROBE_MAX_MS = 960000;
const WINDOW_MS = 500;
const MAX_SAMPLES = 512;
const SLOW_MS = 1000 / 55;
const BUDGET_MS = 1000 / 60;
const FAST_MS = 1000 / 59;

// A vsynced 60 Hz screen gives no timing headroom signal at 60 fps. For the
// expensive Brasier profiles, retreat promptly but probe a higher level only
// after a longer uninterrupted run at refresh rate.
const DEFAULT_QUALITY_POLICY = {
  slowMs: SLOW_MS, dropMs: QUALITY_HYSTERESIS_MS, recoverMs: QUALITY_HYSTERESIS_MS, minDetailOctaves: 1,
};
export const BRASIER_60_POLICY = { slowMs: 1000 / 58.5, dropMs: 500, recoverMs: 10000, minDetailOctaves: 0 } as const;

function bounded(value: number | undefined, fallback: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value!)) : fallback;
}

export function createQualityState(
  tier: GridTier,
  settings: Partial<QualitySettings> = {},
  boundsOverride: Partial<QualityBounds> = {},
): QualityState {
  const minRaySteps = Math.round(bounded(boundsOverride.minRaySteps, DEFAULT_QUALITY_BOUNDS.minRaySteps, 16, 128));
  const maxRaySteps = Math.round(bounded(boundsOverride.maxRaySteps, DEFAULT_QUALITY_BOUNDS.maxRaySteps, minRaySteps, 256));
  const minRenderScale = bounded(boundsOverride.minRenderScale, DEFAULT_QUALITY_BOUNDS.minRenderScale, 0.25, 1);
  const bounds: QualityBounds = { minRaySteps, maxRaySteps, minRenderScale };
  const ceiling: QualitySettings = {
    raySteps: Math.round(bounded(settings.raySteps, 96, minRaySteps, maxRaySteps)),
    renderScale: bounded(settings.renderScale, 0.75, minRenderScale, 1),
    pressureCycles: bounded(settings.pressureCycles, 1, 1, 2) >= 2 ? 2 : 1,
    maxSubsteps: bounded(settings.maxSubsteps, 2, 1, 2) >= 2 ? 2 : 1,
    detailOctaves: Math.round(bounded(settings.detailOctaves, 1, 0, 2)) as 0 | 1 | 2,
  };
  return {
    ...ceiling, ceiling, bounds, tier, suggestedTier: null, medianIntervalMs: 0,
    elapsedMs: 0, lastChangeMs: -Infinity, trend: 0, trendMs: 0, samples: [],
    lastDirection: 0, stable: null, failed: null, retryAtMs: -Infinity, retryHoldMs: 0, octaveFailures: 0, lastDropMs: 0,
  };
}

/** C83: a scene reset re-arms the second-octave retries; governed values are kept. */
export function rearmQualityRetries(state: QualityState): QualityState {
  return state.octaveFailures === 0 ? state : { ...state, octaveFailures: 0 };
}

/**
 * C83: a new octave ceiling alone (look patch). The governed scale, steps, sub-steps,
 * pressure and the bounds are kept; the octave is set to the new ceiling at once. The
 * recovery memory, which records octave levels, is cleared and the retries re-armed.
 */
export function withOctaveCeiling(state: QualityState, detailOctaves: number): QualityState {
  const octaves = Math.round(bounded(detailOctaves, state.ceiling.detailOctaves, 0, 2)) as 0 | 1 | 2;
  return {
    ...state, detailOctaves: octaves, ceiling: { ...state.ceiling, detailOctaves: octaves },
    stable: null, failed: null, retryAtMs: -Infinity, retryHoldMs: 0, octaveFailures: 0,
  };
}

/** Preserve quality, discard pause/stall history (also used on stop/start). */
export function resetQualityTiming(state: QualityState): QualityState {
  return { ...state, samples: [], trend: 0, trendMs: 0, medianIntervalMs: 0 };
}

function settingsOf(q: QualitySettings): QualitySettings {
  return { raySteps: q.raySteps, renderScale: q.renderScale, pressureCycles: q.pressureCycles, maxSubsteps: q.maxSubsteps, detailOctaves: q.detailOctaves };
}

function sameSettings(a: QualitySettings, b: QualitySettings): boolean {
  return a.raySteps === b.raySteps && a.renderScale === b.renderScale && a.pressureCycles === b.pressureCycles
    && a.maxSubsteps === b.maxSubsteps && a.detailOctaves === b.detailOctaves;
}

/**
 * C83 third review: the second octave may be restored while it is not suspended, or, once
 * suspended, after the cadence has held without degradation for 60 s · 2^(failures − 3).
 */
export function octaveProbeHoldMs(octaveFailures: number): number {
  if (octaveFailures < QUALITY_OCTAVE_MAX_FAILURES) return 0;
  return Math.min(QUALITY_OCTAVE_PROBE_MAX_MS, QUALITY_OCTAVE_PROBE_MS * 2 ** (octaveFailures - QUALITY_OCTAVE_MAX_FAILURES));
}

function octaveRetryAllowed(state: QualityState): boolean {
  return state.octaveFailures < QUALITY_OCTAVE_MAX_FAILURES || state.elapsedMs - state.lastDropMs >= octaveProbeHoldMs(state.octaveFailures);
}

function adjusted(state: QualityState, direction: -1 | 1, minDetailOctaves: number): QualitySettings {
  const { ceiling, bounds } = state;
  const q = settingsOf(state);
  if (direction === -1) {
    if (q.maxSubsteps > 1) return { ...q, maxSubsteps: 1 };
    if (q.pressureCycles > 1) return { ...q, pressureCycles: 1 };
    if (q.detailOctaves > 1) return { ...q, detailOctaves: 1 };
    if (q.renderScale > bounds.minRenderScale) {
      return { ...q, renderScale: Math.max(bounds.minRenderScale, Math.round((q.renderScale - renderScaleDrop(state)) * 100) / 100) };
    }
    if (q.raySteps > bounds.minRaySteps) return { ...q, raySteps: Math.max(bounds.minRaySteps, q.raySteps - 16) };
    if (minDetailOctaves === 0 && q.detailOctaves === 1) return { ...q, detailOctaves: 0 };
    return q;
  }
  if (q.detailOctaves === 0 && ceiling.detailOctaves > 0) return { ...q, detailOctaves: 1 };
  if (q.raySteps < ceiling.raySteps) return { ...q, raySteps: Math.min(ceiling.raySteps, q.raySteps + 16) };
  if (q.renderScale < ceiling.renderScale) return { ...q, renderScale: Math.min(ceiling.renderScale, Math.round((q.renderScale + 0.1) * 100) / 100) };
  if (q.detailOctaves < ceiling.detailOctaves && octaveRetryAllowed(state)) return { ...q, detailOctaves: ceiling.detailOctaves };
  if (q.pressureCycles < ceiling.pressureCycles) return { ...q, pressureCycles: ceiling.pressureCycles };
  return { ...q, maxSubsteps: ceiling.maxSubsteps };
}

/**
 * C83: render-scale step of one degradation. 0.1 near the budget, as before; under
 * a heavy overload the pixel count is cut in proportion to it, the raymarch being
 * roughly linear in pixels: scale · (1 − √(budget / mean)), rounded to 0.05 and
 * bounded to [0.1, 0.3]. Same hysteresis and 1 Hz limit; recovery stays at +0.1.
 */
export const RENDER_SCALE_STEP = 0.1;
export const RENDER_SCALE_MAX_STEP = 0.3;
export function renderScaleDrop(state: Pick<QualityState, 'renderScale' | 'samples'>): number {
  const span = state.samples.reduce((sum, value) => sum + value, 0);
  const mean = state.samples.length ? span / state.samples.length : 0;
  if (!(mean > SLOW_MS)) return RENDER_SCALE_STEP;
  const proportional = Math.round(state.renderScale * (1 - Math.sqrt(BUDGET_MS / mean)) * 20) / 20;
  return Math.min(RENDER_SCALE_MAX_STEP, Math.max(RENDER_SCALE_STEP, proportional));
}

/** Consume a series, or one interval per call; chunking has no effect. */
export function updateQuality(state: QualityState, intervalsMs: readonly number[], policy = DEFAULT_QUALITY_POLICY): QualityState {
  let next = state;
  for (const interval of intervalsMs) next = advance(next, interval, policy);
  return next;
}

function advance(state: QualityState, interval: number, policy: typeof DEFAULT_QUALITY_POLICY): QualityState {
  // Long gaps are visibility/suspension events, never performance evidence.
  if (!Number.isFinite(interval) || interval <= 0 || interval > 250) return resetQualityTiming(state);
  const samples = [...state.samples, interval].slice(-MAX_SAMPLES);
  let span = samples.reduce((sum, value) => sum + value, 0);
  while (samples.length > 1 && span - samples[0] >= WINDOW_MS) span -= samples.shift()!;
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const medianIntervalMs = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  const meanIntervalMs = span / samples.length;
  const trend = span < WINDOW_MS ? 0 : meanIntervalMs > policy.slowMs ? -1 : meanIntervalMs < FAST_MS ? 1 : 0;
  const trendMs = trend === 0 ? 0 : trend === state.trend ? state.trendMs + interval : interval;
  const elapsedMs = state.elapsedMs + interval;
  const next: QualityState = { ...state, samples, medianIntervalMs, trend, trendMs, elapsedMs };
  const holdMs = trend < 0 ? policy.dropMs : policy.recoverMs;
  if (trend === 0 || trendMs < holdMs || elapsedMs - state.lastChangeMs < QUALITY_CHANGE_INTERVAL_MS) return next;

  // C83: a slowdown right after a recovery returns to the level that held, and that
  // recovery is retried after a doubling hold; any other slowdown clears the memory.
  const revert = trend === -1 && state.lastDirection === 1 && state.stable !== null
    && elapsedMs - state.lastChangeMs <= QUALITY_REVERT_WINDOW_MS;
  const settings = revert ? state.stable! : adjusted(next, trend, policy.minDetailOctaves);
  if (trend === 1 && state.failed && sameSettings(settings, state.failed) && elapsedMs < state.retryAtMs) return next;
  const floor = (q: QualitySettings) => q.raySteps <= state.bounds.minRaySteps && q.renderScale <= state.bounds.minRenderScale
    && q.pressureCycles === 1 && q.maxSubsteps === 1 && q.detailOctaves <= policy.minDetailOctaves;
  const atFloor = floor(settings);
  // Suggest only after the floor itself has been observed for a full window.
  const alreadyAtFloor = floor(state);
  const lowerTier = lowerGridTier(state.tier);
  const suggestedTier = trend === -1 && atFloor && alreadyAtFloor && lowerTier !== state.tier ? lowerTier : null;
  if (sameSettings(settings, state) && suggestedTier === state.suggestedTier) return next;
  const retryHoldMs = revert ? Math.min(QUALITY_RETRY_MAX_MS, Math.max(QUALITY_RETRY_MIN_MS, state.retryHoldMs * 2)) : state.retryHoldMs;
  // C83: the last change restored the second octave. Reverted, it is one more consecutive
  // failure; followed by any other change, it held, and the count starts over.
  const octaveRetried = state.lastDirection === 1 && state.stable !== null && state.detailOctaves === 2 && state.stable.detailOctaves === 1;
  const octaveFailures = octaveRetried ? (revert ? state.octaveFailures + 1 : 0) : state.octaveFailures;
  const memory = trend === 1
    ? { stable: settingsOf(state), failed: state.failed, retryAtMs: state.retryAtMs, retryHoldMs }
    : revert
      ? { stable: null, failed: settingsOf(state), retryAtMs: elapsedMs + retryHoldMs, retryHoldMs }
      : { stable: null, failed: null, retryAtMs: -Infinity, retryHoldMs: 0 };
  return { ...next, ...settings, suggestedTier, lastChangeMs: elapsedMs, samples: [], trend: 0, trendMs: 0, lastDirection: trend, ...memory, octaveFailures,
    lastDropMs: trend === -1 ? elapsedMs : state.lastDropMs };
}
