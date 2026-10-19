/** C22 image-only detector. No application markers or browser objects. */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
// Reuse the PNG codec shipped with the pinned Playwright; no new dependency.
export const { PNG } = require(join(dirname(require.resolve('playwright-core/package.json')), 'lib/utilsBundle.js'));
export const DETECTOR = Object.freeze({ luminance: 80, red: 140, redBlueDifference: 60,
  redGreenRatio: 1.05, greenBlueRatio: 1.1, coverage: 0.2, stableFrames: 3, minimumMaskPixels: 25,
  referenceMs: 10000, referenceToleranceMs: 250 });
export function warm(data, i, p = DETECTOR) {
  const r = data[i], g = data[i + 1], b = data[i + 2];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b >= p.luminance && r >= p.red
    && r - b >= p.redBlueDifference && r >= p.redGreenRatio * g && g >= p.greenBlueRatio * b;
}
export function referenceMask(image, p = DETECTOR, roi = [0, 0, image.width, image.height]) {
  const indices = [];
  for (let y = roi[1]; y < roi[3]; y++) for (let x = roi[0]; x < roi[2]; x++) {
    const i = (y * image.width + x) * 4;
    if (warm(image.data, i, p)) indices.push(i);
  }
  return indices;
}
export function coverage(image, mask, p = DETECTOR) {
  if (!mask.length) return null;
  let count = 0;
  for (const i of mask) if (warm(image.data, i, p)) count++;
  return count / mask.length;
}
export function firstStable(frames, p = DETECTOR) {
  for (let i = 0; i <= frames.length - p.stableFrames; i++) {
    if (frames.slice(i, i + p.stableFrames).every((f) => Number.isFinite(f.coverage) && f.coverage >= p.coverage)) return i;
  }
  return null;
}
export function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const m = sorted.length >> 1;
  return { count: sorted.length, median: sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2,
    min: sorted[0], max: sorted.at(-1) };
}
// Fumée's faint red visual source is below the bright-flame threshold.
// The cool grey/blue plume remains excluded by the warm-channel differences.
export function detectorFor(preset) {
  return preset === 'fumee' ? { ...DETECTOR, luminance: 25, red: 55, redBlueDifference: 15,
    redGreenRatio: 1.25, greenBlueRatio: 0.9 } : DETECTOR;
}
