import assert from 'node:assert/strict';
import { DETECTOR, detectorFor, PNG, warm, referenceMask, coverage, firstStable, stats } from './first-pixel-analysis.mjs';
const png = new PNG({ width: 6, height: 1 });
[[255, 160, 40, 255], [12, 11, 14, 255], [180, 180, 180, 255], [40, 90, 255, 255], [255, 220, 120, 255], [100, 30, 20, 255]].forEach((p, i) => png.data.set(p, i * 4));
const decoded = PNG.sync.read(PNG.sync.write(png));
assert.deepEqual(referenceMask(decoded), [0, 16]);
assert.equal(warm(decoded.data, 0), true);
assert.equal(coverage(decoded, [0, 4, 8, 12, 16]), 0.4);
assert.equal(coverage(decoded, []), null);
// Geometry/ground outside the calibrated ROI must not enter its denominator.
assert.deepEqual(referenceMask(decoded, DETECTOR, [0, 0, 1, 1]), [0]);
assert.deepEqual(referenceMask(decoded, DETECTOR, [1, 0, 4, 1]), []);
assert.equal(warm(Uint8Array.from([80, 40, 40, 255]), 0), false);
assert.equal(warm(Uint8Array.from([80, 40, 40, 255]), 0, detectorFor('fumee')), true);
assert.equal(warm(Uint8Array.from([60, 60, 60, 255]), 0, detectorFor('fumee')), false);
assert.equal(warm(Uint8Array.from([40, 50, 70, 255]), 0, detectorFor('fumee')), false);
// A flash and two passing frames must not be accepted. First of three, not confirmation time.
const frames = [0, 0.3, 0, 0.3, 0.4, 0, 0.2, 0.3, 0.5].map((coverage, i) => ({ coverage, navigationMs: i * 20 }));
assert.equal(firstStable(frames), 6);
assert.equal(firstStable(frames.slice(0, 8)), null);
assert.equal(firstStable([{ coverage: null }, { coverage: 1 }, { coverage: 1 }]), null);
assert.equal(firstStable([0.2, 0.2, 0.2].map((coverage) => ({ coverage }))), 0);
assert.equal(DETECTOR.referenceMs, 10000);
assert.deepEqual(stats([30, 10, 20]), { count: 3, median: 20, min: 10, max: 30 });
assert.equal(stats([]), null);
console.log('[C22] PASS : codec PNG, couleurs négatives, source rouge faible, ROI, couverture, flash rejeté et stabilité sur trois images.');
