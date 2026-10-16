import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const directory = resolve(process.argv[2] ?? 'artifacts/scene-dye-transport-2026-10-13/pilot-r1');
const reportBytes = await readFile(join(directory, 'report.json'));
const report = JSON.parse(reportBytes);
const expectedSource = '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
const fields = ['velocityA', 'velocityB', 'dyeA', 'dyeB', 'flameA', 'flameB', 'flameSource'];
const hex = /^[a-f0-9]{64}$/;
assert.equal(report.status, 'received-review-pending');
assert.deepEqual(report.errors, []);
assert.equal(report.sourceBefore.value, expectedSource);
assert.equal(report.sourceAfter.value, expectedSource);
assert.equal((await fingerprintRuntimeSource(process.cwd())).value, expectedSource);
assert.equal(sha256(await readFile(report.reference.path)), report.reference.sha256);
const reference = JSON.parse(await readFile(report.reference.path));
for (const entry of report.protocol) assert.equal(sha256(await readFile(entry.path)), entry.sha256);

const profiles = report.pilot ? ['safe'] : ['safe', 'balanced'];
const recipes = report.pilot ? ['animated-jet'] : ['torche', 'animated-jet'];
const targets = report.pilot ? [3] : [3, 6];
const configurations = [
  ['semi-lagrangian', false, false], ['maccormack', false, false],
  ['semi-lagrangian', true, false], ['maccormack', true, false],
  ['semi-lagrangian', false, true],
];
assert.equal(report.cases.length, profiles.length * recipes.length * configurations.length);
assert.equal(report.cleanup.length, report.cases.length);
for (const cleanup of report.cleanup) assert.deepEqual(cleanup, { disposed: true, deviceDestroyed: true });
let images = 0, identicalPairs = 0, classicReturns = 0, fieldPreservationPairs = 0, coldReplayPairs = 0;
const files = new Set();
const comparisons = [];
for (const quality of profiles) for (const recipe of recipes) {
  const original = reference.cases.find(c => c.quality === quality && c.recipe === recipe);
  assert(original);
  const series = [];
  for (const [scheme, f1, repeat] of configurations) {
    const matches = report.cases.filter(c => c.quality === quality && c.recipe === recipe &&
      c.scheme === scheme && c.f1 === f1 && c.repeat === repeat);
    assert.equal(matches.length, 1);
    const c = matches[0]; series.push(c);
    assert.equal(c.environment.adapterIsFallback, false);
    assert.equal(c.prepared.clock, 0);
    assert.equal(c.prepared.model.enabled, f1);
    assert.equal(c.prepared.controls.advectionScheme, scheme);
    assert.equal(c.prepared.controls.paused, true);
    const { kind, ...referencePose } = original.series[0].camera;
    assert.equal(kind, 'volume3d');
    assert.deepEqual(c.prepared.camera, referencePose);
    const expectedDocument = structuredClone(original.source);
    expectedDocument.simulationTime = 0;
    Object.assign(expectedDocument.controls, { paused: true, emissionEnabled: true, advectionScheme: scheme });
    assert.deepEqual(c.prepared.document, expectedDocument);
    assert.equal(c.series.length, targets.length);
    for (const [index, s] of c.series.entries()) {
      assert.equal(s.target, targets[index]);
      assert(Math.abs(s.clock - s.target) < 1e-8);
      assert.equal(s.loopRestored, true);
      assert.deepEqual(s.errors, []);
      assert.deepEqual(s.camera, c.prepared.camera);
      assert.deepEqual(Object.keys(s.fieldHashesBefore).sort(), [...fields].sort());
      assert.deepEqual(s.fieldHashesBefore, s.fieldHashesAfter);
      for (const hash of Object.values(s.fieldHashesBefore)) assert(hex.test(hash));
      fieldPreservationPairs += fields.length;
      for (const value of Object.values(s.stats)) assert(Number.isFinite(value) && value >= 0);
      assert.deepEqual(s.records.map(v => v.optics), f1 ? [false, true, false] : [false]);
      for (const record of s.records) {
        assert.deepEqual(record.canvas, [879, 779]);
        assert.equal(record.state.options.enabled, record.optics);
        assert.equal(record.state.active, record.optics && f1);
        assert.equal(record.shots.length, 2);
        for (const shot of record.shots) {
          const metadata = shot.png;
          assert.equal(basename(metadata.file), metadata.file);
          assert(!files.has(metadata.file)); files.add(metadata.file);
          const bytes = await readFile(join(directory, metadata.file));
          const png = utilsBundle.PNG.sync.read(bytes);
          assert.equal(bytes.length, metadata.bytes);
          assert.equal(sha256(bytes), metadata.sha256);
          assert.equal(sha256(png.data), metadata.pixelSha256);
          assert.deepEqual([png.width, png.height], [879, 779]);
          assert.deepEqual([metadata.width, metadata.height], [879, 779]);
          assert(shot.calls >= 3); images++;
        }
        assert(record.shots[1].frame > record.shots[0].frame);
        assert.equal(record.shots[0].png.pixelSha256, record.shots[1].png.pixelSha256);
        identicalPairs++;
      }
      if (f1) {
        assert.equal(s.records[0].shots[0].png.pixelSha256, s.records[2].shots[0].png.pixelSha256);
        classicReturns++;
      }
    }
  }
  for (const [index, target] of targets.entries()) {
    const first = series[0].series[index], replay = series[4].series[index];
    assert.deepEqual(first.fieldHashesBefore, replay.fieldHashesBefore);
    assert.equal(first.records[0].shots[0].png.pixelSha256, replay.records[0].shots[0].png.pixelSha256);
    coldReplayPairs++;
    const sl = first.stats, mc = series[1].series[index].stats;
    comparisons.push({ quality, recipe, target,
      densitySumRatioMcToSl: mc.density / sl.density,
      temperatureSumRatioMcToSl: mc.temperature / sl.temperature,
      temperatureMaximumRatioMcToSl: mc.temperatureMax / sl.temperatureMax,
      coupledStates: series.slice(0, 4).map(c => ({ scheme: c.scheme, f1: c.f1,
        stats: c.series[index].stats, fieldHashes: c.series[index].fieldHashesBefore })) });
  }
}
const review = {
  method: 'independent-scene-dye-transport-receipt-reader-v1',
  status: 'pass-scoped-receipt-integrity', completedAt: new Date().toISOString(),
  reportSha256: sha256(reportBytes), readerSha256: sha256(await readFile(import.meta.filename)),
  runtimeSourceSha256: expectedSource,
  counts: { cases: report.cases.length, images, identicalPairs, classicReturns, fieldPreservationPairs, coldReplayPairs },
  comparisons,
  scope: { nativeUi: false, rawGpuPayloadsRetained: false, wholeGpuStateQualified: false,
    causalLookDiagnosis: false, performanceQualified: false, motionQualified: false,
    defaultPromotion: false, physicalQualification: false, windowsNvidia: false },
};
await writeFile(join(directory, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts,
  ratios: comparisons.map(({ quality, recipe, target, densitySumRatioMcToSl, temperatureSumRatioMcToSl }) =>
    ({ quality, recipe, target, densitySumRatioMcToSl, temperatureSumRatioMcToSl })) }));
