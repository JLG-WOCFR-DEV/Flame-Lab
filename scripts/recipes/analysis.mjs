/** Pure image oracle. No browser or engine import. All distances are pixels. */
import assert from 'node:assert/strict';
import { detectorFor, warm, PNG } from '../refonte/first-pixel-analysis.mjs';
import { PARITY_FRAME_KEYS, parityReference } from './parity.mjs';
import { TIMES, VIEWPORT } from './config.mjs';
export { PNG };
export { COOL_SMOKE_DETECTION, blueFlame, coolSmokeIndicators, comparePlumeCoverage } from './cool-smoke.mjs';
export const DETECTION = { c22: { flame: detectorFor('bois'), fumee: detectorFor('fumee') },
  smokeContrast: 6, smokeChroma: 16, smokeLuminance: 4,
  // C75: smoke lit by the fire leaves the neutral detector without losing density.
  // warmSmokeArea counts it (warm ordering, same contrast and luminance floors);
  // smokeAreaHigh keeps a neutral witness in the upper half of the smoke zone.
  warmSmokeOrder: 'r>=g>=b', smokeHighFraction: 0.5,
  backgroundHotMaskRadius: 2,
  blueMinimum: 40, blueRedDifference: 12, blueGreenDifference: 8,
  bluePresencePixels: 3, topRowPixels: 3, ceilingMinRun: 12, ceilingFlatness: 2 };
export const FRAME_KEYS = ['hotArea', 'flameTop', 'smokeArea', 'warmSmokeArea', 'smokeAreaHigh', 'blueArea', 'bluePresent',
  'ceilingRun', 'ceilingHotRun', 'ceilingContact'];
export const DERIVED_KEYS = ['timeToHalfArea', 'meanHotAreaLate', 'meanFlameTopLate',
  'hotAreaDrift', 'flameRise', 'smokeAreaDrift', 'ceilingFrames', 'ceilingHotFrames', 'blueFramesLate'];
const inRect = (x, y, [x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1;
const luminance = (data, i) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
export const blue = (data, i) => data[i + 2] >= DETECTION.blueMinimum
  && data[i + 2] - data[i] >= DETECTION.blueRedDifference && data[i + 2] - data[i + 1] >= DETECTION.blueGreenDifference;
export const mean = (values) => values.every(Number.isFinite) ? values.reduce((a, b) => a + b, 0) / values.length : null;
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function flatCeilingRun(mask, width, roi, ceiling) {
  // Look for a flat foreground onset in the projected top-face band, not
  // merely a high flame tip. Require foreground below and empty pixels above.
  let longest = 0;
  const [x0, , x1] = roi;
  for (let y = ceiling[0]; y <= ceiling[1]; y++) {
    let run = 0;
    for (let x = x0; x < x1; x++) {
      let found = false;
      for (let dy = -DETECTION.ceilingFlatness; dy <= DETECTION.ceilingFlatness; dy++) {
        const edge = y + dy;
        const above = mask[(edge - 5) * width + x] + mask[(edge - 3) * width + x];
        const below = mask[(edge + 2) * width + x] + mask[(edge + 4) * width + x] + mask[(edge + 6) * width + x];
        if (above === 0 && below >= 2) { found = true; break; }
      }
      run = found ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
  }
  return longest;
}

export function indicators(image, background, id, calibration) {
  for (const im of [image, background]) {
    assert.equal(im.width, VIEWPORT.width); assert.equal(im.height, VIEWPORT.height);
    assert.equal(im.data.length, im.width * im.height * 4);
  }
  const { roi, smokeRoi, blueRoi, ceiling } = calibration;
  const hot = new Uint8Array(image.width * image.height), visible = new Uint8Array(hot.length);
  const rows = new Uint32Array(image.height);
  let hotArea = 0, smokeArea = 0, warmSmokeArea = 0, smokeAreaHigh = 0, blueArea = blueRoi ? 0 : null;
  const highBottom = smokeRoi[1] + (smokeRoi[3] - smokeRoi[1]) * DETECTION.smokeHighFraction;
  const data = image.data, bg = background.data;
  // Static warm accessories are not flame. Dilate the zero-time C22 mask by
  // two pixels to include antialiased edges; blue is measured independently.
  const accessories = new Uint8Array(hot.length), detector = detectorFor(id);
  const radius = DETECTION.backgroundHotMaskRadius;
  for (let y = Math.max(0, roi[1] - radius); y < Math.min(image.height, roi[3] + radius); y++) {
    for (let x = Math.max(0, roi[0] - radius); x < Math.min(image.width, roi[2] + radius); x++) {
      if (!warm(bg, 4 * (y * image.width + x), detector)) continue;
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        if (x + dx >= 0 && x + dx < image.width && y + dy >= 0 && y + dy < image.height) accessories[(y + dy) * image.width + x + dx] = 1;
      }
    }
  }
  for (let y = roi[1]; y < roi[3]; y++) for (let x = roi[0]; x < roi[2]; x++) {
    const p = y * image.width + x, i = p * 4;
    const isHot = !accessories[p] && warm(data, i, detector);
    const isBlue = blue(data, i);
    const contrast = Math.max(Math.abs(data[i] - bg[i]), Math.abs(data[i + 1] - bg[i + 1]), Math.abs(data[i + 2] - bg[i + 2]));
    const chroma = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    const lit = inRect(x, y, smokeRoi) && !isHot && !isBlue && contrast >= DETECTION.smokeContrast
      && luminance(data, i) >= DETECTION.smokeLuminance;
    const isSmoke = lit && chroma <= DETECTION.smokeChroma;
    // C75: coloured, not flame, warm ordering: smoke lit by the fire (and the halo around it).
    const isWarmSmoke = lit && !isSmoke && data[i] >= data[i + 1] && data[i + 1] >= data[i + 2];
    if (isHot) { hotArea++; rows[y]++; hot[p] = 1; }
    if (isSmoke) { smokeArea++; if (y < highBottom) smokeAreaHigh++; }
    if (isWarmSmoke) warmSmokeArea++;
    if (isHot || isSmoke || isWarmSmoke) visible[p] = 1;
    if (blueRoi && inRect(x, y, blueRoi) && isBlue) blueArea++;
  }
  const top = rows.findIndex((count) => count >= DETECTION.topRowPixels);
  const ceilingRun = flatCeilingRun(visible, image.width, roi, ceiling);
  const ceilingHotRun = flatCeilingRun(hot, image.width, roi, ceiling);
  return { hotArea, flameTop: top < 0 ? null : top, smokeArea, warmSmokeArea, smokeAreaHigh, blueArea,
    bluePresent: blueArea === null ? null : Number(blueArea >= DETECTION.bluePresencePixels),
    ceilingRun, ceilingHotRun, ceilingContact: Number(ceilingRun >= DETECTION.ceilingMinRun) };
}

export function derived(frames) {
  assert.deepEqual(frames.map((f) => f.time), TIMES, 'Les douze instants sont requis.');
  const early = frames.filter((f) => f.time === 12 || f.time === 20);
  const late = frames.filter((f) => f.time >= 40);
  const avg = (selected, key) => mean(selected.map((f) => f.metrics[key]));
  const area = avg(late, 'hotArea'), initial = avg(early, 'hotArea');
  const top = avg(late, 'flameTop'), earlyTop = avg(early, 'flameTop');
  let timeToHalfArea = null, halfAreaBracket = null;
  if (area > 0) {
    const i = frames.findIndex((f) => f.metrics.hotArea >= area / 2);
    if (i >= 0) {
      const before = i > 0 ? frames[i - 1] : { time: 0, metrics: { hotArea: 0 } }, after = frames[i];
      timeToHalfArea = before.time + (after.time - before.time) * (area / 2 - before.metrics.hotArea)
        / (after.metrics.hotArea - before.metrics.hotArea);
      halfAreaBracket = [before.time, after.time];
    }
  }
  return { timeToHalfArea, halfAreaBracket, meanHotAreaLate: area, meanFlameTopLate: top,
    hotAreaDrift: (area - initial) / Math.max(1, initial),
    flameRise: top === null || earlyTop === null ? null : earlyTop - top,
    smokeAreaDrift: (avg(late, 'smokeArea') - avg(early, 'smokeArea')) / Math.max(1, avg(early, 'smokeArea')),
    ceilingFrames: frames.reduce((sum, f) => sum + f.metrics.ceilingContact, 0),
    ceilingHotFrames: frames.filter((f) => f.metrics.ceilingHotRun >= DETECTION.ceilingMinRun).length,
    blueFramesLate: late[0].metrics.bluePresent === null ? null : late.reduce((sum, f) => sum + f.metrics.bluePresent, 0) };
}

// Dispersion measured at the same simulated instant across exactly 3 runs.
// Floors express pixel/threshold resolution; they do not claim cross-GPU parity.
export function resolutionFloor(key, centre) {
  if (key === 'blueArea') return 3;
  if (key === 'timeToHalfArea') return 1 / 60;
  if (key.includes('Area') && !key.includes('Drift')) return Math.max(12, Math.abs(centre) * 0.01);
  if (key.endsWith('Drift')) return 0.02;
  if (key.includes('Top') || key === 'flameRise' || key.endsWith('Run')) return 2;
  return 0; // Presence/contact and counts have no invented allowance.
}
export function tolerance(samples, key) {
  assert.equal(samples.length, 3);
  if (samples.every((x) => x === null)) return { samples, centre: null, min: null, max: null, spread: null, allowance: 0 };
  assert.ok(samples.every(Number.isFinite), `Indicateur ${key} instable entre absence et présence : calibration requise.`);
  const centre = median(samples), min = Math.min(...samples), max = Math.max(...samples), spread = max - min;
  return { samples, centre, min, max, spread, allowance: Math.max(resolutionFloor(key, centre), 2 * spread) };
}
export function compareValue(actual, reference) {
  if (reference.centre === null) return actual === null;
  return Number.isFinite(actual) && Math.abs(actual - reference.centre) <= reference.allowance + 1e-9;
}
export function compareRun(run, baseline, { parity = false } = {}) {
  assert.deepEqual(run.frames.map((f) => f.time), TIMES);
  const failures = [];
  const compare = (actual, reference, key, time) => {
    if (parity) reference = parityReference(reference, key);
    if (!compareValue(actual, reference)) failures.push({ key, time, actual, expected: reference.centre, tolerance: reference.allowance });
  };
  for (let i = 0; i < TIMES.length; i++) for (const key of (parity ? PARITY_FRAME_KEYS : FRAME_KEYS)) compare(run.frames[i].metrics[key], baseline.frames[i].metrics[key], key, TIMES[i]);
  for (const key of DERIVED_KEYS) compare(run.derived[key], baseline.derived[key], key, null);
  if (parity) for (let i = 0; i < TIMES.length; i++) {
    if (baseline.frames[i].metrics.hotArea.centre > 0 && !(run.frames[i].metrics.hotArea > 0)) {
      failures.push({ key: 'flameLoss', time: TIMES[i], actual: 1, expected: 0, tolerance: 0 });
    }
  }
  return failures;
}
