/**
 * CPU mirror of the T2.1 MacCormack dye correction (pure module, Node-testable).
 *
 * The GPU pass (`volume/maccormack-correct-dye` in VolumeFireEngine) applies,
 * per channel (density, temperature):
 *
 *   corrected = clamp(forward + 0.5 * (decayedSource - backward),
 *                     min(neighborhood), max(neighborhood))
 *
 * where `forward` is the semi-Lagrangian result, `backward` is the forward
 * result re-advected along the reversed velocity, `decayedSource` is the
 * pre-advection value with the same dissipation/cooling decay the forward
 * pass applied, and `neighborhood` is the decayed source sampled at the 8
 * texels surrounding the backtraced position (Selle et al. 2008 limiter —
 * without it the second-order correction oscillates and overshoots).
 *
 * This mirror validates the formula's invariants in pure JS; it does not
 * prove the TSL compiles to identical arithmetic (see AGENTS.md honesty
 * invariants for GPU claims).
 */

export const MACCORMACK_DYE_METHOD = 'maccormack-dye-neighborhood-clamped-v1' as const;

/** Second-order corrected value, clamped to the sampling neighborhood. */
export function maccormackCorrectedScalar(
  forward: number,
  decayedSource: number,
  backward: number,
  neighborhood: readonly number[],
): number {
  if (neighborhood.length === 0) return forward;
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const value of neighborhood) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  const corrected = forward + 0.5 * (decayedSource - backward);
  return Math.min(Math.max(corrected, low), high);
}
