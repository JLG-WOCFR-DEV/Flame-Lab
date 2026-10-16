import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const folder = process.argv[2], bytes = await readFile(join(folder, 'report.json')), r = JSON.parse(bytes);
const source = '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.status, 'received-review-pending'); assert.deepEqual(r.errors, []);
assert.equal(r.sourceBefore.value, source); assert.equal(r.sourceAfter.value, source);
assert.equal((await fingerprintRuntimeSource(process.cwd())).value, source);
for (const p of r.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
const referenceBytes = await readFile(r.reference.path); assert.equal(sha256(referenceBytes), r.reference.sha256);
const ref = JSON.parse(referenceBytes), prior = ref.cases[0], s = r.result;
assert.equal(r.quality, 'safe'); assert.equal(prior.quality, 'safe'); assert.equal(r.recipe, 'animated-jet');
assert.deepEqual(r.prepared.document, prior.prepared.document); assert.deepEqual(s.grid, [64, 64, 128]);
assert.equal(s.target, 3); assert(Math.abs(s.clock - 3) < 1e-8); assert.deepEqual(s.camera, prior.prepared.camera);
assert(s.threshold > 0 && s.bypassThreshold > s.maxDensity && s.maxDensity > s.threshold);
assert.deepEqual(s.fieldHashesBefore, s.fieldHashesAfter); assert.deepEqual(s.fieldHashesBefore, prior.series[0].fieldHashesBefore);
assert.equal(Object.keys(s.fieldHashesBefore).length, 7); assert.deepEqual(s.errors, []);
for (const k of ['nodesPreserved', 'thresholdRestored', 'controlsRestored', 'loopRestored']) assert.equal(s.status[k], true);
assert.equal(s.status.probeBuffersDestroyed, 3); assert.equal(s.status.probePassesDisposed, 3);
assert.deepEqual(s.samplers.map(x => x.mode), ['original', 'unwarped', 'return']);
let changedTemperatureSamples = 0, opticalPairs = 0, samplerReturnPairs = 0, maxTemperatureDelta = 0;
assert.equal(s.samplers[0].values.length, 32);
for (let i = 0; i < 32; i++) {
  const [original, unwarped, returned] = s.samplers.map(x => x.values[i]);
  assert.deepEqual(original.position, unwarped.position); assert.deepEqual(original, returned); samplerReturnPairs++;
  for (const record of [original, unwarped, returned]) {
    assert.equal(record.volume.length, 4); assert.equal(record.optical.length, 2);
    assert(record.volume.every(Number.isFinite) && record.optical.every(Number.isFinite));
  }
  assert.deepEqual(original.optical, unwarped.optical); opticalPairs++;
  const delta = Math.abs(original.volume[1] - unwarped.volume[1]);
  if (delta > 0) changedTemperatureSamples++; maxTemperatureDelta = Math.max(maxTemperatureDelta, delta);
}
assert(changedTemperatureSamples > 0, 'Vacuous temperature sampling comparison');
let pngCount = 0, aaPairs = 0, returnPairs = 0, referencePairs = 0;
const names = new Set(), effects = [];
assert.equal(s.records.length, 6);
for (const [budgetIndex, budget] of [128, 40].entries()) {
  const records = s.records.slice(budgetIndex * 3, budgetIndex * 3 + 3);
  assert.deepEqual(records.map(x => x.mode), ['original', 'unwarped', 'return']);
  const images = [];
  for (const record of records) {
    assert.equal(record.rayBudget, budget); assert.equal(record.threshold, record.mode === 'unwarped' ? s.bypassThreshold : s.threshold);
    assert.equal(record.optics.active, true);
    assert.deepEqual(record.budget, { requested: budget, effective: budget, material: budget, scale: .42 });
    assert.equal(record.shots.length, 2);
    for (const shot of record.shots) {
      const m = shot.png; assert.equal(basename(m.file), m.file); assert(!names.has(m.file)); names.add(m.file);
      const b = await readFile(join(folder, m.file)), p = utilsBundle.PNG.sync.read(b);
      assert.equal(b.length, m.bytes); assert.equal(sha256(b), m.sha256); assert.equal(sha256(p.data), m.pixelSha256);
      assert.deepEqual([p.width, p.height], [879, 779]); assert(shot.calls >= 3); pngCount++;
      if (shot === record.shots[0]) images.push(p.data);
    }
    assert(record.shots[1].frame > record.shots[0].frame);
    assert.equal(record.shots[0].png.pixelSha256, record.shots[1].png.pixelSha256); aaPairs++;
  }
  const hash = records[0].shots[0].png.pixelSha256;
  assert.equal(hash, records[2].shots[0].png.pixelSha256); returnPairs++;
  assert.equal(hash, prior.series[0].records.find(x => x.mode === 'original' && x.rayBudget === budget).shots[0].png.pixelSha256); referencePairs++;
  let changedPixels = 0, maxRgbCodeDelta = 0;
  for (let i = 0; i < images[0].length; i += 4) {
    let changed = false;
    for (let a = 0; a < 3; a++) { const delta = Math.abs(images[0][i + a] - images[1][i + a]);
      maxRgbCodeDelta = Math.max(maxRgbCodeDelta, delta); if (delta) changed = true; }
    if (changed) changedPixels++;
  }
  assert(changedPixels > 0); effects.push({ rayBudget: budget, changedPixels, maxRgbCodeDelta });
}
assert.deepEqual(r.cleanup, { disposed: true, deviceDestroyed: true });
const review = { method: 'received-safe-lifetime-spatial-sampling-review-v1', status: 'pass-scoped-sampling-and-receipt',
  sourceSha256: source, reportSha256: sha256(bytes), readerSha256: sha256(await readFile(import.meta.filename)),
  counts: { pngCount, aaPairs, returnPairs, referencePairs, fieldPairs: 7, opticalPairs, samplerReturnPairs,
    changedTemperatureSamples }, maxTemperatureDelta, effects, scope: r.scope };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts, maxTemperatureDelta, effects }));
