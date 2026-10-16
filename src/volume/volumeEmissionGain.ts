/** Artistic volume emission multiplier; missing historical values stay at one. */
export function sanitizeVolumeEmissionGain(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(64, Math.max(1, value)) : 1;
}
