/** C44 inter-engine thresholds. Freeze in Git BEFORE the first wasm campaign.
 * No dispersion multiplier, pixel floor or post-measurement widening.
 * C37's edge lengths/contact flags stay diagnostic; the parity gate compares
 * the prescribed counts of ceiling frames, not those extra per-frame metrics.
 */
export const PARITY = Object.freeze({
  method: 'C44-inter-engine-parity-v1', referenceEngine: 'tsl',
  areaRelative: 0.05, topPixels: 8, halfAreaSeconds: 0.1,
  driftAbsolute: 0.05, ceilingFrames: 1, bluePresence: 0, flameLoss: 0,
});
export const PARITY_FRAME_KEYS = Object.freeze(['hotArea', 'flameTop', 'smokeArea', 'blueArea', 'bluePresent']);
export function parityReference(reference, key) {
  const centre = reference.centre;
  let allowance;
  if (['hotArea', 'smokeArea', 'blueArea', 'meanHotAreaLate'].includes(key)) allowance = Math.abs(centre ?? 0) * PARITY.areaRelative;
  else if (['flameTop', 'meanFlameTopLate', 'flameRise'].includes(key)) allowance = PARITY.topPixels;
  else if (key === 'timeToHalfArea') allowance = PARITY.halfAreaSeconds;
  else if (['hotAreaDrift', 'smokeAreaDrift'].includes(key)) allowance = PARITY.driftAbsolute;
  else if (['ceilingFrames', 'ceilingHotFrames'].includes(key)) allowance = PARITY.ceilingFrames;
  else if (['bluePresent', 'blueFramesLate'].includes(key)) allowance = PARITY.bluePresence;
  else throw new Error(`Indicateur de parité non défini : ${key}`);
  return { centre, allowance: centre === null ? 0 : allowance };
}
