import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  clampPlanarRoi,
  planarResolutionForRoiScale,
  zoomPlanarRoiAt,
  panPlanarRoi,
  PLANAR_BASE_RESOLUTION,
  PLANAR_FOCUS_RESOLUTION,
  PLANAR_CLOSE_RESOLUTION,
} = await import(pathToFileURL(join(root, 'src/simulation/planarViewRoi.ts')).href);

assert.equal(planarResolutionForRoiScale(1), PLANAR_BASE_RESOLUTION);
assert.equal(planarResolutionForRoiScale(1.5), PLANAR_FOCUS_RESOLUTION);
assert.equal(planarResolutionForRoiScale(2), PLANAR_CLOSE_RESOLUTION);
// Cap densify at 1024² to avoid GPU OOM mid-zoom (no 1280/1536 band).
assert.equal(planarResolutionForRoiScale(3), PLANAR_FOCUS_RESOLUTION);
assert.equal(PLANAR_FOCUS_RESOLUTION, 1024);

const zoomed = zoomPlanarRoiAt({ centerU: 0.5, centerV: 0.3, scale: 1 }, 2, 0.55, 0.35);
assert.ok(zoomed.scale > 1.9 && zoomed.scale < 2.1, 'scale ~2');
// Cursor UV should stay near the same domain point under the new ROI.
const span = 1 / zoomed.scale;
const u0 = zoomed.centerU - span * 0.5;
const v0 = zoomed.centerV - span * 0.5;
// Cursor was at 0.55,0.35 — after zoom-to-point it should remain inside ROI and near center offset.
assert.ok(zoomed.centerU > 0.4 && zoomed.centerU < 0.7, 'center tracks cursor u');
assert.ok(zoomed.centerV > 0.2 && zoomed.centerV < 0.5, 'center tracks cursor v');
assert.ok(u0 >= -1e-6 && u0 + span <= 1 + 1e-6, 'roi stays in domain u');
assert.ok(v0 >= -1e-6 && v0 + span <= 1 + 1e-6, 'roi stays in domain v');

const panned = panPlanarRoi(zoomed, 0.2, -0.1);
const clamped = clampPlanarRoi(panned);
assert.ok(clamped.centerU <= 1 - 0.5 / clamped.scale + 1e-6);

console.log('[planar-view-roi] placement zoom + resolution bands verified.');
