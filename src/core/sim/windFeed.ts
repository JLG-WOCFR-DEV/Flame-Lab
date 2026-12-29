/**
 * C248: wind stokes a fire of solid fuel. Air blown on wood and coals makes them
 * give more gas; the wind itself lays the flame down, so it grows longer and
 * livelier while the gust lasts, and stands taller once it drops, the coals being
 * still bright. Visual effect only: the wood reserve lasts as long as before.
 *
 * Processor only: the level multiplies what is already sent to the kernels
 * (rate of the still fuel brushes, fuelYield and vapourChoke of the wood).
 * Without wind, or with `windFeed: 0`, every value sent is the historical one.
 */

/** Wind acceleration (m/s²) that gives half of the full stoking. */
export const WIND_FEED_HALF = 3;
/** Seconds for the coals to brighten, then to fade once the wind drops. */
export const WIND_FEED_RISE = 0.35;
export const WIND_FEED_FALL = 1.3;

/** Stoking asked by a wind, 0 (calm) to 1 (never reached). */
export function windFeedTarget(wind: readonly [number, number, number]): number {
  const force = Math.hypot(wind[0], wind[1], wind[2]);
  return Number.isFinite(force) ? force / (force + WIND_FEED_HALF) : 0;
}

/** Level after `dt` seconds: the coals follow the wind with a delay. */
export function stepWindFeed(level: number, wind: readonly [number, number, number], dt: number): number {
  const target = windFeedTarget(wind);
  if (level === target) return target;
  const next = target + (level - target) * Math.exp(-Math.max(0, dt) / (target > level ? WIND_FEED_RISE : WIND_FEED_FALL));
  return next < 1e-4 && target === 0 ? 0 : next;
}

/** Multiplier of the gas and of the sparks. */
export function windFeedGain(level: number, windFeed: number): number {
  return 1 + Math.max(0, windFeed) * level;
}
