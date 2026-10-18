import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const folder = process.argv[2] ?? 'artifacts/scene-dye-transport-2026-10-13/mc-emission-option-r1';
const reportBytes = await readFile(join(folder, 'report.json')), report = JSON.parse(reportBytes);
const source = '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(report.status, 'received-review-pending'); assert.deepEqual(report.errors, []);
assert.equal(report.sourceBefore.value, source); assert.equal(report.sourceAfter.value, source);
assert.equal((await fingerprintRuntimeSource(process.cwd())).value, source);
for (const entry of report.protocol) assert.equal(sha256(await readFile(entry.path)), entry.sha256);
const referenceBytes = await readFile(report.reference.path);
assert.equal(sha256(referenceBytes), report.reference.sha256);
const reference = JSON.parse(referenceBytes);
const fields = ['velocityA', 'velocityB', 'dyeA', 'dyeB', 'flameA', 'flameB', 'flameSource'];
const names = ['classic-off', 'classic-linear', 'classic-return', 'life-off',
  'life-linear-fallback', 'life-return', 'classic-final'];
assert.deepEqual(report.cases.map(c => c.quality), ['safe', 'balanced']);
assert.equal(report.cleanup.length, 2);
for (const c of report.cleanup) {
  assert.equal(c.disposed, true); assert.equal(c.deviceDestroyed, true);
  assert.equal(c.status.disposed, true); assert.equal(c.status.ownedBytes, 0);
  assert.equal(c.textureDisposals, 1); assert.equal(c.passDisposals, 1);
}
let pngCount = 0, aaPairs = 0, fieldPairs = 0, returnPairs = 0, opticalFallbackPairs = 0, referencePairs = 0;
const unique = new Set(), cases = [];
for (const c of report.cases) {
  assert.equal(c.environment.adapterIsFallback, false);
  assert.equal(c.prepared.model.enabled, true);
  assert.equal(c.prepared.controls.advectionScheme, 'maccormack');
  assert.deepEqual(c.series.map(s => s.target), [3, 6]);
  const prior = reference.cases.find(v => v.quality === c.quality && v.recipe === 'animated-jet'
    && v.scheme === 'maccormack' && v.f1 && !v.repeat);
  assert(prior); assert.deepEqual(c.prepared.document, prior.prepared.document);
  for (const [seriesIndex, s] of c.series.entries()) {
    const baseline = prior.series[seriesIndex], allocation = s.grid.reduce((a, b) => a * b, 1) * 8;
    assert(Math.abs(s.clock - s.target) < 1e-8);
    assert.deepEqual(s.camera, prior.prepared.camera);
    assert.deepEqual(s.fieldHashesBefore, baseline.fieldHashesBefore);
    assert.deepEqual(s.fieldHashesBefore, s.fieldHashesAfter);
    assert.deepEqual(Object.keys(s.fieldHashesBefore).sort(), [...fields].sort());
    assert(Object.values(s.fieldHashesBefore).every(v => /^[a-f0-9]{64}$/.test(v)));
    assert.equal(s.canonicalEmissionPreserved, true); assert.equal(s.originalKeyRestored, true);
    assert.deepEqual(s.errors, []); fieldPairs += fields.length;
    const budgets = [128, c.quality === 'safe' ? 40 : 56];
    assert.deepEqual(s.rayBudgets, budgets);
    assert.deepEqual(s.records.map(v => v.mode), [...names, ...names]);
    assert.equal(s.initial.requested, false); assert.equal(s.initial.active, false);
    assert.equal(s.initial.updates, seriesIndex * 4);
    for (const [budgetIndex, rayBudget] of budgets.entries()) {
      const records = s.records.slice(budgetIndex * names.length, (budgetIndex + 1) * names.length);
      for (const [recordIndex, entry] of records.entries()) {
        const optics = recordIndex >= 3 && recordIndex <= 5, linear = [1, 4].includes(recordIndex);
        assert.equal(entry.optics, optics); assert.equal(entry.linear, linear);
        assert.equal(entry.opticalState.active, optics);
        assert.equal(entry.rayBudget, rayBudget);
        assert.deepEqual(entry.canvas, [879, 779]); assert.equal(entry.budget.requested, rayBudget);
        assert.equal(entry.budget.effective, rayBudget); assert.equal(entry.budget.material, rayBudget);
        assert.equal(entry.budget.scale, c.quality === 'safe' ? .42 : .7);
        assert.equal(entry.shots.length, 2);
        for (const [side, shot] of entry.shots.entries()) {
          const metadata = shot.png;
          assert.equal(basename(metadata.file), metadata.file);
          assert(!unique.has(metadata.file)); unique.add(metadata.file);
          const bytes = await readFile(join(folder, metadata.file)), image = utilsBundle.PNG.sync.read(bytes);
          assert.equal(sha256(bytes), metadata.sha256); assert.equal(bytes.length, metadata.bytes);
          assert.equal(sha256(image.data), metadata.pixelSha256);
          assert.deepEqual([image.width, image.height], [879, 779]);
          assert.deepEqual([metadata.width, metadata.height], [879, 779]); assert(shot.calls >= 3);
          const status = shot.status;
          assert.equal(status.requested, linear); assert.equal(status.active, recordIndex === 1);
          assert.equal(status.opticalFallback, optics); assert.equal(status.perFrameReadback, false);
          const expectedUpdates = seriesIndex * 4 + budgetIndex * 2 + (recordIndex === 0 ? 0 : recordIndex === 1 ? side + 1 : 2);
          assert.equal(status.updates, expectedUpdates);
          assert.equal(status.ownedBytes, seriesIndex === 0 && budgetIndex === 0 && recordIndex === 0 ? 0 : allocation);
          pngCount++;
        }
        assert(entry.shots[1].frame > entry.shots[0].frame);
        assert.equal(entry.shots[0].png.pixelSha256, entry.shots[1].png.pixelSha256); aaPairs++;
      }
      const pixelHash = index => records[index].shots[0].png.pixelSha256;
      for (const [a, b] of [[0, 2], [0, 6], [3, 5]]) { assert.equal(pixelHash(a), pixelHash(b)); returnPairs++; }
      assert.equal(pixelHash(3), pixelHash(4)); opticalFallbackPairs++;
      if (budgetIndex === 0) {
        assert.equal(pixelHash(0), baseline.records[0].shots[0].png.pixelSha256);
        assert.equal(pixelHash(3), baseline.records[1].shots[0].png.pixelSha256); referencePairs += 2;
      }
      assert.equal(s.cacheStats.values, allocation / 2);
      assert.equal(s.cacheStats.nonfinite, 0); assert(Number.isFinite(s.cacheStats.min) && Number.isFinite(s.cacheStats.max));
      assert(s.cacheStats.max > 0); assert(s.cacheStats.invalidFlags >= 0);
      cases.push({ quality: c.quality, target: s.target, rayBudget, classicPixelsChanged: pixelHash(0) !== pixelHash(1),
        opticalFallbackExact: true, cacheStats: s.cacheStats });
    }
  }
}
const review = { method: 'received-existing-mc-emission-option-review-v1', status: 'pass-scoped-receipt-integrity',
  completedAt: new Date().toISOString(), sourceSha256: source,
  reportSha256: sha256(reportBytes), readerSha256: sha256(await readFile(import.meta.filename)),
  counts: { pngCount, aaPairs, fieldPairs, returnPairs, opticalFallbackPairs, referencePairs }, cases,
  scope: { nativeUi: false, normalSpeedVisualApproval: false, performanceQualified: false,
    rawGpuPayloadsRetained: false, wholeGpuStateQualified: false, physicalQualification: false,
    defaultPromotion: false, windowsNvidia: false } };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts, cases }));
