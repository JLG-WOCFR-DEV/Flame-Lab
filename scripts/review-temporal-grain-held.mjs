import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';

const folder = process.argv[2], bytes = await readFile(join(folder, 'report.json')), r = JSON.parse(bytes);
const source = '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.status, 'received-review-pending'); assert.deepEqual(r.errors, []);
assert.equal(r.sourceBefore.value, source); assert.equal(r.sourceAfter.value, source);
assert.equal((await fingerprintRuntimeSource(process.cwd())).value, source);
for (const p of r.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
const refBytes = await readFile(r.reference.path); assert.equal(sha256(refBytes), r.reference.sha256); const reference = JSON.parse(refBytes);
const expected = r.mode === 'pilot' ? ['safe:animated-jet'] : ['safe:torche', 'safe:animated-jet', 'balanced:torche', 'balanced:animated-jet'];
assert.deepEqual(r.cases.map(c => c.quality + ':' + c.recipe), expected);
const cases = [], seenFiles = new Set();
let pngCount = 0, aaPairs = 0, fieldPairs = 0, sequenceFrames = 0;
for (const c of r.cases) {
  const s = c.result, prior = reference.cases.find(p => p.quality === c.quality && p.recipe === c.recipe && p.scheme === 'maccormack' && p.f1);
  assert.deepEqual(c.prepared.document, prior.prepared.document); assert.deepEqual(s.camera, prior.prepared.camera);
  assert.equal(s.target, 3); assert(Math.abs(s.clock - 3) < 1e-8); assert.deepEqual(s.errors, []);
  assert.deepEqual(s.fieldHashesBefore, s.fieldHashesAfter); assert.deepEqual(s.fieldHashesBefore, prior.series.find(p => p.target === 3).fieldHashesBefore);
  assert.equal(Object.keys(s.fieldHashesBefore).length, 7); fieldPairs += 7;
  assert.deepEqual(s.grid, c.quality === 'safe' ? [64, 64, 128] : [80, 80, 160]);
  assert(Object.values(s.restored).every(v => v === true));
  assert.deepEqual(s.cleanup, { temporalNodesDisposed: 6, bloomNodesDisposed: c.quality === 'safe' ? 0 : 10,
    meanDisposedOnce: 4, inputTargetsDisposed: 6, inputMaterialsDisposed: 6 });
  const names = ['original', 'mirror-static', 'static-mean', 'temporal-single', 'temporal-mean', 'temporal-after-image', 'dense-reference', 'return'];
  assert.deepEqual(s.records.map(x => x.mode), names); const images = new Map();
  for (const record of s.records) {
    const steps = record.mode === 'dense-reference' ? 128 : c.quality === 'safe' ? 40 : 56;
    assert.deepEqual(record.budget, { requested: steps, effective: steps, material: steps, scale: c.quality === 'safe' ? .42 : .7 });
    assert.equal(record.shots.length, 2); assert.deepEqual(record.canvas, [879, 779]);
    const sequence = record.moving || record.history !== 'none';
    for (const shot of record.shots) {
      assert.equal(shot.frames.length, sequence ? 64 : 1); assert.equal(shot.calls.length, shot.frames.length);
      assert(shot.calls.every(n => Number.isInteger(n) && n >= 3));
      assert(shot.frames.every((n, i) => Number.isInteger(n) && (!i || n > shot.frames[i - 1]))); sequenceFrames += shot.frames.length;
      assert.equal(shot.seedStart, 202); assert.equal(shot.seedEnd, record.moving ? 265 : 202);
      if (record.history !== 'none') assert.deepEqual(shot.history, { width: 879, height: 779, type: 1016 }); else assert.equal(shot.history, null);
      const meta = shot.png; assert.equal(basename(meta.file), meta.file); assert(!seenFiles.has(meta.file)); seenFiles.add(meta.file);
      const data = await readFile(join(folder, meta.file)), png = utilsBundle.PNG.sync.read(data);
      assert.equal(data.length, meta.bytes); assert.equal(sha256(data), meta.sha256); assert.equal(sha256(png.data), meta.pixelSha256);
      assert.deepEqual([png.width, png.height], [879, 779]); pngCount++;
      if (shot === record.shots[0]) images.set(record.mode, png);
    }
    assert.equal(record.shots[0].png.pixelSha256, record.shots[1].png.pixelSha256); aaPairs++;
    assert(record.shots[1].frames[0] > record.shots[0].frames.at(-1));
  }
  const hash = mode => s.records.find(p => p.mode === mode).shots[0].png.pixelSha256;
  assert.equal(hash('original'), hash('mirror-static'), 'Composite/bloom/tone mirror differs');
  assert.equal(hash('original'), hash('return'), 'Original rollback differs');
  assert.equal(hash('dense-reference'), prior.series.find(p => p.target === 3).records.find(p => p.optics === true).shots[0].png.pixelSha256, 'Historical dense image differs');
  assert.notEqual(hash('temporal-mean'), hash('temporal-single')); assert.notEqual(hash('temporal-mean'), hash('temporal-after-image'));
  const dense = images.get('dense-reference').data, original = images.get('original').data, effects = [];
  for (const [mode, png] of images) {
    let sumDense = 0, sumOriginal = 0, signedOriginal = 0, changedPixels = 0, maxOriginal = 0;
    for (let i = 0; i < png.data.length; i += 4) {
      let changed = false;
      for (let k = 0; k < 3; k++) {
        const d = png.data[i + k] - original[i + k]; sumOriginal += Math.abs(d); signedOriginal += d;
        sumDense += Math.abs(png.data[i + k] - dense[i + k]); maxOriginal = Math.max(maxOriginal, Math.abs(d)); if (d) changed = true;
      }
      if (changed) changedPixels++;
    }
    const channels = png.width * png.height * 3;
    effects.push({ mode, wholeImageRgbCodeMaeToDense: sumDense / channels, wholeImageRgbCodeMaeToOriginal: sumOriginal / channels,
      wholeImageSignedRgbCodeDeltaToOriginal: signedOriginal / channels, changedPixels, maxRgbCodeDeltaToOriginal: maxOriginal });
  }
  cases.push({ quality: c.quality, recipe: c.recipe, target: 3, effects });
}
assert.equal(r.cleanup.length, r.cases.length);
for (const cleanup of r.cleanup) assert.deepEqual(cleanup, { engineDisposed: true, timestampDrained: true, deviceDestroyed: true });
const review = { method: 'received-held-temporal-grain-reference-mirror-aa-lifecycle-review-v1', status: 'pass-scoped-receipts-look-review-pending',
  reportSha256: sha256(bytes), readerSha256: sha256(await readFile(import.meta.filename)), counts: { cohorts: cases.length, pngCount, aaPairs, fieldPairs, sequenceFrames,
    exactMirrorPairs: cases.length, exactReturnPairs: cases.length, exactDenseReferencePairs: cases.length }, cases,
  scope: { ...r.scope, fieldsPreserved: true, wholeImageCodeMetricsAreNotPerceptualScores: true, lookApproved: false, nativeUi: false, costMeasured: false } };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts, cases }));
