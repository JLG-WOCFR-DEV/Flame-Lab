import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const folder = 'artifacts/ray-pair-quadrature-2026-10-14/pilot-r1';
const reportBytes = await readFile(join(folder, 'report.json')), r = JSON.parse(reportBytes);
const reviewBytes = await readFile(join(folder, 'review.json')), review = JSON.parse(reviewBytes);
assert.equal(review.status, 'pass-scoped-shader-numeric-and-receipt'); assert.equal(review.reportSha256, sha256(reportBytes));
assert.equal(review.readerSha256, sha256(await readFile('scripts/review-ray-pair.mjs')));
const images = new Map();
for (const p of r.result.records) { const m = p.shots[0].png, bytes = await readFile(join(folder, m.file));
  const png = utilsBundle.PNG.sync.read(bytes); assert.equal(sha256(bytes), m.sha256); assert.equal(sha256(png.data), m.pixelSha256); images.set(p.mode, png); }
const comparisons = [];
for (const [a, b] of [['matched-double', 'midpoint-pair'], ['matched-double', 'gauss-pair'], ['double', 'gauss-pair'], ['original', 'double']]) {
  const left = images.get(a), right = images.get(b); assert.equal(left.data.length, right.data.length);
  let changedPixels = 0, greaterThanOnePixels = 0, maxCode = 0, sum = 0;
  for (let i = 0; i < left.data.length; i += 4) { let changed = false, above = false;
    for (let c = 0; c < 3; c++) { const d = Math.abs(left.data[i + c] - right.data[i + c]); sum += d;
      maxCode = Math.max(maxCode, d); if (d) changed = true; if (d > 1) above = true; }
    if (changed) changedPixels++; if (above) greaterThanOnePixels++; }
  comparisons.push({ a, b, changedPixels, greaterThanOnePixels, maxRgbCodeDelta: maxCode,
    meanAbsoluteRgbCodeDelta: sum / (left.width * left.height * 3), qualityScoreClaimed: false });
}
const result = { method: 'received-equal-budget-ray-pair-pixel-comparison-v1', status: 'pass-derived-pixel-differences',
  reportSha256: sha256(reportBytes), reviewSha256: sha256(reviewBytes), readerSha256: sha256(await readFile(import.meta.filename)),
  comparisons, scope: { perceptualEquivalenceQualified: false, performanceQualified: false, physicalQualification: false } };
await writeFile(join(folder, 'pixel-comparison.json'), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result));
