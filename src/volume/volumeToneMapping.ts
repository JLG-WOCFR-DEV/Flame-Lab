/** Additive scene control: old or malformed documents retain ACES. */
export type VolumeToneMapper = 'aces' | 'agx';
export function sanitizeToneMapper(value: unknown): VolumeToneMapper {
  return value === 'agx' ? 'agx' : 'aces';
}
