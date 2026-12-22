/**
 * C182: observational cold-smoke and plume coverage indicators, plus temporal highlight/edge stats.
 * Pure image oracle. Does not modify C37 FRAME_KEYS, DERIVED_KEYS or historical indicators().
 */
import assert from 'node:assert/strict';
import { DETECTION } from './analysis.mjs';
import { detectorFor, warm } from '../refonte/first-pixel-analysis.mjs';
import { VIEWPORT } from './config.mjs';

export const COOL_SMOKE_DETECTION = Object.freeze({
  // Saturated/emissive blue flame (Bougie, Torche, Chalumeau) vs cold-lit smoke (C178 RIM_TINT [0.8, 1.0, 1.4]).
  blueFlameMinBlue: 40,
  blueFlameRedDiff: 12,
  blueFlameGreenDiff: 8,
  blueFlameHighSaturation: 0.48,
  blueFlameStrongBlue: 120,
  blueFlameStrongRedDiff: 48,
  blueFlameStrongGreenDiff: 24,
  // Cold rim-lit smoke: cooler than warm (b > r), not strongly magenta (g >= r - 4), low-to-medium saturation,
  // not a white flash core, and visibly distinct from background.
  coolMaxSaturation: 0.48,
  coolMaxRedAboveGreen: 4,
  flashMinChannel: 220,
  clippedChannel: 253,
  slices: 4,
});

const inRect = (x, y, [x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1;
const luminance = (data, i) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];

/** Distinguishes emissive blue flame (Bougie, Torche, Chalumeau) from cool rim-lit smoke. */
export function blueFlame(data, i) {
  const r = data[i], g = data[i + 1], b = data[i + 2];
  if (b < COOL_SMOKE_DETECTION.blueFlameMinBlue) return false;
  const br = b - r, bg = b - g;
  if (br < COOL_SMOKE_DETECTION.blueFlameRedDiff || bg < COOL_SMOKE_DETECTION.blueFlameGreenDiff) return false;
  return (br / b > COOL_SMOKE_DETECTION.blueFlameHighSaturation)
    || (b >= COOL_SMOKE_DETECTION.blueFlameStrongBlue && br >= COOL_SMOKE_DETECTION.blueFlameStrongRedDiff && bg >= COOL_SMOKE_DETECTION.blueFlameStrongGreenDiff);
}

/**
 * Computes neutral, warm and cold-lit smoke coverage, plume height, 4 horizontal width slices,
 * edge luminance contrast and clipped highlights fraction.
 */
export function coolSmokeIndicators(image, background, id, calibration) {
  for (const im of [image, background]) {
    assert.equal(im.width, VIEWPORT.width);
    assert.equal(im.height, VIEWPORT.height);
    assert.equal(im.data.length, im.width * im.height * 4);
  }
  const { roi, smokeRoi } = calibration;
  const w = image.width, h = image.height;
  const data = image.data, bg = background.data;
  const detector = detectorFor(id);

  // Exclude static warm accessories (same 2 px dilation as analysis.mjs).
  const accessories = new Uint8Array(w * h);
  const radius = DETECTION.backgroundHotMaskRadius;
  for (let y = Math.max(0, roi[1] - radius); y < Math.min(h, roi[3] + radius); y++) {
    for (let x = Math.max(0, roi[0] - radius); x < Math.min(w, roi[2] + radius); x++) {
      if (!warm(bg, 4 * (y * w + x), detector)) continue;
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) accessories[(y + dy) * w + x + dx] = 1;
      }
    }
  }

  const plumeMask = new Uint8Array(w * h);
  let neutralSmokeArea = 0, warmSmokeArea = 0, coolSmokeArea = 0;
  let plumeTop = null, plumeBottom = null;
  let clippedCount = 0, roiCount = 0;

  for (let y = roi[1]; y < roi[3]; y++) {
    for (let x = roi[0]; x < roi[2]; x++) {
      const p = y * w + x, i = p * 4;
      roiCount++;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
      if (maxC >= COOL_SMOKE_DETECTION.clippedChannel) clippedCount++;
      if (!inRect(x, y, smokeRoi)) continue;
      const isHot = !accessories[p] && warm(data, i, detector);
      const isBlueFlame = blueFlame(data, i);
      const isFlash = minC >= COOL_SMOKE_DETECTION.flashMinChannel;
      const contrast = Math.max(Math.abs(r - bg[i]), Math.abs(g - bg[i + 1]), Math.abs(b - bg[i + 2]));
      const lum = luminance(data, i);
      if (isHot || isBlueFlame || isFlash || contrast < DETECTION.smokeContrast || lum < DETECTION.smokeLuminance) continue;

      const chroma = maxC - minC;
      const sat = maxC > 0 ? chroma / maxC : 0;
      let hit = false;
      if (chroma <= DETECTION.smokeChroma) {
        neutralSmokeArea++;
        hit = true;
      } else if (r >= g && g >= b) {
        warmSmokeArea++;
        hit = true;
      } else if (b > r && g >= r - COOL_SMOKE_DETECTION.coolMaxRedAboveGreen && sat <= COOL_SMOKE_DETECTION.coolMaxSaturation) {
        coolSmokeArea++;
        hit = true;
      }
      if (hit) {
        plumeMask[p] = 1;
        if (plumeTop === null || y < plumeTop) plumeTop = y;
        if (plumeBottom === null || y > plumeBottom) plumeBottom = y;
      }
    }
  }

  const plumeArea = neutralSmokeArea + warmSmokeArea + coolSmokeArea;
  const smokeW = Math.max(1, smokeRoi[2] - smokeRoi[0]);
  const smokeH = Math.max(1, smokeRoi[3] - smokeRoi[1]);
  const plumeCoverage = plumeArea / (smokeW * smokeH);
  const plumeHeight = plumeTop === null ? 0 : plumeBottom - plumeTop + 1;

  // 4 horizontal width slices over the active plume (or 0 when empty).
  const widthSlices = [0, 0, 0, 0];
  if (plumeHeight > 0) {
    const counts = [0, 0, 0, 0];
    const rows = [0, 0, 0, 0];
    for (let y = plumeTop; y <= plumeBottom; y++) {
      const s = Math.min(3, Math.floor(((y - plumeTop) / plumeHeight) * 4));
      rows[s]++;
      let rowSum = 0;
      for (let x = smokeRoi[0]; x < smokeRoi[2]; x++) rowSum += plumeMask[y * w + x];
      counts[s] += rowSum;
    }
    for (let s = 0; s < 4; s++) widthSlices[s] = rows[s] > 0 ? Number((counts[s] / rows[s]).toFixed(2)) : 0;
  }

  // Mean luminance gradient magnitude across boundary pixels of the plume mask.
  let edgeSum = 0, edgeCount = 0;
  for (let y = Math.max(1, smokeRoi[1]); y < Math.min(h - 1, smokeRoi[3]); y++) {
    for (let x = Math.max(1, smokeRoi[0]); x < Math.min(w - 1, smokeRoi[2]); x++) {
      const p = y * w + x;
      if (!plumeMask[p]) continue;
      const isBorder = !plumeMask[p - 1] || !plumeMask[p + 1] || !plumeMask[p - w] || !plumeMask[p + w];
      if (!isBorder) continue;
      const lumC = luminance(data, p * 4);
      const gx = Math.abs(luminance(data, (p + 1) * 4) - luminance(data, (p - 1) * 4));
      const gy = Math.abs(luminance(data, (p + w) * 4) - luminance(data, (p - w) * 4));
      edgeSum += Math.hypot(gx, gy) * 0.5 + Math.abs(lumC - luminance(bg, p * 4)) * 0;
      edgeCount++;
    }
  }
  const edgeContrast = edgeCount > 0 ? Number((edgeSum / edgeCount).toFixed(3)) : 0;
  const clippedHighlights = roiCount > 0 ? Number((clippedCount / roiCount).toFixed(6)) : 0;

  return {
    neutralSmokeArea,
    warmSmokeArea,
    coolSmokeArea,
    plumeArea,
    plumeCoverage: Number(plumeCoverage.toFixed(6)),
    plumeTop,
    plumeBottom,
    plumeHeight,
    widthSlices,
    edgeContrast,
    clippedHighlights,
  };
}

/** Compares plume pixel area against a reference mask count; fails above maxRelativeError (default 10%). */
export function comparePlumeCoverage(actual, reference, maxRelativeError = 0.10) {
  const act = typeof actual === 'number' ? actual : actual.plumeArea;
  const ref = typeof reference === 'number' ? reference : reference.plumeArea;
  if (ref === 0) return { pass: act === 0, actual: act, reference: ref, relativeError: act === 0 ? 0 : Infinity, maxRelativeError };
  const relativeError = Math.abs(act - ref) / ref;
  return { pass: relativeError <= maxRelativeError + 1e-12, actual: act, reference: ref, relativeError: Number(relativeError.toFixed(6)), maxRelativeError };
}
