/** Artistic gas colour. Ages are simulated seconds, not a chemical clock. */
export interface FlameColorControls {
  emissionGamma: number;
  flameBlueStrength: number;
  sootStrength: number;
}
export const FLAME_BLUE_AGE_END = 0.35;
export const FLAME_SOOT_AGE_START = 0.8;
export const FLAME_SOOT_AGE_END = 2.2;
export const FLAME_SOOT_ABSORPTION = 1.5;
export const FLAME_BLUE_COLOR = '#3a6bff';
export const FLAME_BLUE_RADIANCE = 2;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const smooth = (low: number, high: number, value: number) => {
  const t = clamp((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t);
};
export function sanitizeFlameColorControls(value: unknown): FlameColorControls {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const number = (key: string, fallback: number, low: number, high: number) =>
    typeof source[key] === 'number' && Number.isFinite(source[key]) ? clamp(source[key] as number, low, high) : fallback;
  // Do not inherit the active look when reading a historical document.
  return { emissionGamma: number('emissionGamma', 1, 1, 4),
    flameBlueStrength: number('flameBlueStrength', 0, 0, 1), sootStrength: number('sootStrength', 0, 0, 1) };
}
/** CPU oracle for the bounded gains; this alone does not validate TSL. */
export function flameColorGains(temperatureLook: number, age: number, input: unknown) {
  const controls = sanitizeFlameColorControls(input);
  const t = clamp(Number.isFinite(temperatureLook) ? temperatureLook : 0, 0, 1);
  const seconds = Math.max(0, Number.isFinite(age) ? age : 0);
  const youth = 1 - smooth(0, FLAME_BLUE_AGE_END, seconds);
  const sootMask = smooth(FLAME_SOOT_AGE_START, FLAME_SOOT_AGE_END, seconds) * (1 - t);
  const darkBand = smooth(.15, .4, t) * (1 - smooth(.5, .8, t));
  return { gammaGain: controls.emissionGamma === 1 ? 1 : t ** (controls.emissionGamma - 1),
    blueMask: youth * smooth(.25, .6, t) * controls.flameBlueStrength,
    darkGain: 1 - .4 * youth * darkBand * controls.flameBlueStrength,
    sootMask,
    extinctionGain: 1 + sootMask * controls.sootStrength * FLAME_SOOT_ABSORPTION,
    albedo: [.08, .07, .06].map(dark => 1 + ((.55 + (dark - .55) * sootMask) - 1) * controls.sootStrength) };
}
