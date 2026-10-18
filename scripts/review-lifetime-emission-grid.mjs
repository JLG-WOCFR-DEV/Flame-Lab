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
const refBytes = await readFile(r.reference.path); assert.equal(sha256(refBytes), r.reference.sha256);
const reference = JSON.parse(refBytes);
const kinds = ['film-only', 'warm-life', 'mixed-life', 'signed-finite', 'overflow', 'nonfinite'];
assert.deepEqual(r.numeric.tests.map(t => t.kind), kinds); assert.deepEqual(r.numeric.errors, []);
let centreChecks = 0, inactiveChecks = 0, maxGasCacheError = 0, maxReconstructedError = 0;
const close = (a, b, tolerance) => assert(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance,
  `Numeric mismatch ${a} vs ${b}, limit ${tolerance}`);
function checkStatus(status) {
  assert.equal(status.disposed, true); assert.equal(status.dispatches, 1);
  assert.equal(status.textureDisposals, 1); assert.equal(status.passDisposals, 1); assert.equal(status.bytes, 0);
  for (const k of ['scatteringPreserved', 'opticalSamplingPreserved', 'volumeSamplingPreserved', 'canonicalRestored']) assert.equal(status[k], true);
}
function centre(record, kind) {
  assert.equal(record.full.length, 3); assert.equal(record.film.length, 3);
  assert.equal(record.gas.length, 3); assert.equal(record.cached.length, 4);
  assert.equal(record.reconstructedFull.length, 3);
  if (kind === 'nonfinite') {
    assert.deepEqual(record.cached, [0, 0, 0, 1]);
    assert.deepEqual(record.full, ['NaN', 'NaN', 'NaN']);
    assert.deepEqual(record.reconstructedFull, record.full);
  } else {
    for (let k = 0; k < 3; k++) {
      const full = record.full[k], film = record.film[k], gas = record.gas[k], cached = record.cached[k];
      close(full, film + gas, .00003 + Math.abs(full) * .000002);
      if (kind === 'overflow') {
        assert.equal(record.cached[3], 1); assert.equal(cached, 0);
        close(record.reconstructedFull[k], full, .00003 + Math.abs(full) * .000002);
      } else {
        assert.equal(record.cached[3], 0);
        close(cached, gas, .002 + Math.abs(gas) * .0025);
        close(record.reconstructedFull[k], full, .003 + Math.abs(gas) * .003 + Math.abs(film) * .00001);
        maxGasCacheError = Math.max(maxGasCacheError, Math.abs(cached - gas));
        maxReconstructedError = Math.max(maxReconstructedError, Math.abs(record.reconstructedFull[k] - full));
      }
      if (kind === 'film-only') {
        close(gas, 0, 1e-7); close(cached, 0, 1e-7);
        close(record.reconstructedFull[k], film, .000001);
      }
    }
  }
  centreChecks++;
}
for (const t of r.numeric.tests) {
  assert.deepEqual(t.grid, [16, 16, 32]); assert.equal(t.records.length, 32); assert.equal(t.inactive.length, 32);
  checkStatus(t.status); assert.equal(t.stats.nonfinite, 0);
  assert.equal(t.stats.invalidFlags, ['overflow', 'nonfinite'].includes(t.kind) ? t.stats.n : 0);
  if (t.kind === 'film-only') assert(t.records.some(p => p.film.some(v => v > 0)));
  if (t.kind === 'warm-life') assert(t.records.some(p => p.gas.some(v => v > 1)));
  if (t.kind === 'signed-finite') assert(t.records.some(p => p.gas.some(v => v < 0)));
  for (const p of t.records) centre(p, t.kind);
  for (const p of t.inactive) {
    for (let k = 0; k < 3; k++) {
      if (typeof p.full[k] === 'string') assert.equal(p.reconstructedFull[k], p.full[k]);
      else close(p.reconstructedFull[k], p.full[k], .00003 + Math.abs(p.full[k]) * .000002);
    }
    inactiveChecks++;
  }
}
const qualities = r.pilot ? ['safe'] : ['safe', 'balanced'], targets = r.pilot ? [3] : [3, 6];
assert.equal(r.numericOnly, false); assert.deepEqual(r.cases.map(c => c.quality), qualities);
let pngCount = 0, aaPairs = 0, returnPairs = 0, referencePairs = 0, fieldPairs = 0;
const names = new Set(), effects = [];
for (const c of r.cases) {
  const prior = reference.cases.find(v => v.quality === c.quality);
  assert.deepEqual(c.prepared.document, prior.prepared.document);
  assert.deepEqual(c.series.map(s => s.target), targets);
  for (const s of c.series) {
    checkStatus(s.status); assert.equal(s.loopRestored, true);
    assert(Math.abs(s.clock - s.target) < 1e-8); assert.deepEqual(s.camera, prior.prepared.camera);
    const baseline = prior.series.find(v => v.target === s.target);
    assert.deepEqual(s.fieldHashesBefore, s.fieldHashesAfter);
    assert.deepEqual(s.fieldHashesBefore, baseline.fieldHashesBefore);
    assert.equal(Object.keys(s.fieldHashesBefore).length, 7); fieldPairs += 7;
    assert.equal(s.centres.length, 32); assert(s.centres.some(p => p.gas.some(v => v > 0)));
    for (const p of s.centres) centre(p, 'real-scene');
    assert.equal(s.records.length, 6);
    for (const [budgetIndex, rayBudget] of [128, c.quality === 'safe' ? 40 : 56].entries()) {
      const records = s.records.slice(budgetIndex * 3, budgetIndex * 3 + 3);
      assert.deepEqual(records.map(v => v.mode), ['original', 'linear', 'return']);
      for (const entry of records) {
        assert.equal(entry.rayBudget, rayBudget); assert.equal(entry.opticalState.active, true);
        assert.equal(entry.budget.requested, rayBudget); assert.equal(entry.budget.effective, rayBudget);
        assert.equal(entry.budget.material, rayBudget); assert.equal(entry.budget.scale, c.quality === 'safe' ? .42 : .7);
        assert.equal(entry.shots.length, 2);
        for (const shot of entry.shots) {
          const meta = shot.png; assert.equal(basename(meta.file), meta.file);
          assert(!names.has(meta.file)); names.add(meta.file);
          const b = await readFile(join(folder, meta.file)), p = utilsBundle.PNG.sync.read(b);
          assert.equal(b.length, meta.bytes); assert.equal(sha256(b), meta.sha256);
          assert.equal(sha256(p.data), meta.pixelSha256); assert.deepEqual([p.width, p.height], [879, 779]);
          assert(shot.calls >= 3); pngCount++;
        }
        assert(entry.shots[1].frame > entry.shots[0].frame);
        assert.equal(entry.shots[0].png.pixelSha256, entry.shots[1].png.pixelSha256); aaPairs++;
      }
      const originalHash = records[0].shots[0].png.pixelSha256;
      assert.equal(originalHash, records[2].shots[0].png.pixelSha256); returnPairs++;
      assert.equal(originalHash, baseline.records.find(v => v.rayBudget === rayBudget && v.mode === 'life-off').shots[0].png.pixelSha256);
      referencePairs++;
      effects.push({ quality: c.quality, target: s.target, rayBudget,
        pixelsChanged: originalHash !== records[1].shots[0].png.pixelSha256 });
    }
  }
}
for (const c of r.cleanup) assert.deepEqual(c, { disposed: true, deviceDestroyed: true });
const review = { method: 'received-lifetime-optical-gas-grid-review-v1', status: 'pass-scoped-receipt-and-centre-envelope',
  sourceSha256: source, reportSha256: sha256(bytes), readerSha256: sha256(await readFile(import.meta.filename)),
  counts: { centreChecks, inactiveChecks, pngCount, aaPairs, returnPairs, referencePairs, fieldPairs },
  maxGasCacheError, maxReconstructedError, effects,
  scope: { independentCpuLawOracle: false, realSceneCentresUseSelectedHotCells: true,
    rawGpuPayloadsRetained: false, wholeGpuStateQualified: false, nativeUi: false,
    physicalQualification: false, defaultPromotion: false, performanceQualified: false,
    normalSpeedVisualApproval: false, windowsNvidia: false } };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts, effects,
  maxGasCacheError, maxReconstructedError }));
