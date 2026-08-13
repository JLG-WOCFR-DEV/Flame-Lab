/**
 * MacCormack limiter behavior tests (pure CPU mirror of the GPU formula).
 * The correction must never leave the sampling-neighborhood bounds, must
 * reduce to the forward value under perfect reversibility, and must keep
 * non-negative fields non-negative when the neighborhood is non-negative.
 */
import assert from 'node:assert/strict';
import {
  MACCORMACK_DYE_METHOD,
  maccormackCorrectedScalar,
} from '../src/volume/maccormackAdvection.ts';

assert.equal(MACCORMACK_DYE_METHOD, 'maccormack-dye-neighborhood-clamped-v1');

// Perfect reversibility (backward == decayed source) → correction is a no-op.
assert.equal(maccormackCorrectedScalar(0.4, 0.7, 0.7, [0.1, 0.9]), 0.4);

// Second-order correction applies inside the bounds.
assert.equal(maccormackCorrectedScalar(0.4, 0.8, 0.6, [0, 1]), 0.5);

// Overshoot above the neighborhood max is clamped (the limiter's raison d'être).
assert.equal(maccormackCorrectedScalar(0.9, 1.4, 0.2, [0.1, 0.95]), 0.95);

// Undershoot below the neighborhood min is clamped (no negative densities).
assert.equal(maccormackCorrectedScalar(0.05, 0.0, 0.6, [0.0, 0.4]), 0.0);

// Property sweep: corrected value always lands inside [min, max] of the
// neighborhood, for randomized inputs (deterministic LCG seed).
let seed = 42;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
for (let trial = 0; trial < 10_000; trial += 1) {
  const neighborhood = Array.from({ length: 8 }, () => random() * 4);
  const forward = random() * 4;
  const source = random() * 4;
  const backward = random() * 4;
  const corrected = maccormackCorrectedScalar(forward, source, backward, neighborhood);
  const low = Math.min(...neighborhood);
  const high = Math.max(...neighborhood);
  assert.ok(
    corrected >= low - 1e-12 && corrected <= high + 1e-12,
    `trial ${trial}: ${corrected} outside [${low}, ${high}]`,
  );
  assert.ok(Number.isFinite(corrected), `trial ${trial}: non-finite`);
}

// Degenerate neighborhood falls back to the forward value.
assert.equal(maccormackCorrectedScalar(0.3, 0.9, 0.1, []), 0.3);

console.log('[maccormack:behavior] no-op reversibility, in-bounds correction and neighborhood clamping verified (CPU mirror, not a TSL compilation proof).');
