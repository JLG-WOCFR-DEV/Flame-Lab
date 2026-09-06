/**
 * Bounded model-temperature response used by the volume fire shader.
 *
 * Simulation temperature is stored in model units over [0, 12]. Feeding it
 * directly to pow() makes the radiance explode (10^2.4 is roughly 251) before
 * exposure and bloom. This rational soft knee preserves ordering and detail
 * while keeping the shading input below one.
 */

export const FIRE_TEMPERATURE_TRANSFER_METHOD = 'soft-knee-rational-v1' as const;
export const FIRE_TEMPERATURE_SOFT_KNEE = 2;

/** CPU mirror of the shader transfer, kept pure for deterministic tests. */
export function normalizeFireTemperature(
  temperature: number,
  softKnee = FIRE_TEMPERATURE_SOFT_KNEE,
): number {
  if (!Number.isFinite(temperature)) return 0;
  const positiveTemperature = Math.max(0, temperature);
  const safeKnee = Number.isFinite(softKnee) && softKnee > 0
    ? softKnee
    : FIRE_TEMPERATURE_SOFT_KNEE;
  return positiveTemperature / (positiveTemperature + safeKnee);
}
