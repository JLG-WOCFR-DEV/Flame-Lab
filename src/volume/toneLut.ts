/**
 * One-slider contrast/lift: historical pre-ACES order, display-referred AgX.
 *
 * 0 = lifted blacks / compressed highlights, 0.5 = identity,
 * 1 = punchier contrast. Applied after the beauty composite — it does not
 * change Beer–Lambert absorption, ray steps, or the fluid solve.
 */

export const TONE_LUT_METHOD = 'aces-contrast-lift-v1' as const;

export function clampToneLut(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0.5;
  return Math.min(1, Math.max(0, numeric));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Contrast around mid-grey. Identity at 0.5. */
export function toneLutContrast(value: unknown): number {
  const t = clampToneLut(value);
  return t <= 0.5
    ? lerp(0.82, 1, t / 0.5)
    : lerp(1, 1.28, (t - 0.5) / 0.5);
}

/** Additive lift. Identity at 0.5. */
export function toneLutLift(value: unknown): number {
  const t = clampToneLut(value);
  return t <= 0.5
    ? lerp(0.06, 0, t / 0.5)
    : lerp(0, -0.02, (t - 0.5) / 0.5);
}

export function toneLutLabel(value: unknown): string {
  const t = clampToneLut(value);
  if (t < 0.33) return 'Doux';
  if (t > 0.67) return 'Contrasté';
  return 'Neutre';
}
