import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';

const base = 'artifacts/lifetime-warp-engine-loop-2026-10-14', receipts = [];
const motion = JSON.parse(await readFile(join(base, 'motion-matrix-r2/report.json')));
const cost = JSON.parse(await readFile(join(base, 'cost-matrix-r3/report.json')));
for (const [folder, reader] of [
  ['motion-matrix-r2', 'scripts/review-lifetime-warp-engine-loop-v2.mjs'],
  ['cost-matrix-r3', 'scripts/review-lifetime-warp-engine-loop-v3.mjs'],
  ['video-matrix-r2', 'scripts/review-lifetime-warp-loop-videos.mjs'],
]) {
  const path = join(base, folder, 'review.json'), bytes = await readFile(path), r = JSON.parse(bytes);
  assert.equal(r.readerSha256, sha256(await readFile(reader)));
  if (folder.startsWith('video')) {
    assert.equal(r.status, 'pass-derived-video-receipts');
    assert.equal(r.motionReportSha256, sha256(await readFile(join(base, 'motion-matrix-r2/report.json'))));
    assert.equal(r.videoIndexSha256, sha256(await readFile(join(base, folder, 'index.json'))));
    assert.equal(r.imageReviewSha256, sha256(await readFile(join(base, folder, 'image-review.json'))));
  } else {
    assert.equal(r.status, 'pass-scoped-engine-loop-receipts');
    assert.equal(r.reportSha256, sha256(await readFile(join(base, folder, 'report.json'))));
  }
  receipts.push({ path, sha256: sha256(bytes), review: r });
}
const source = (await fingerprintRuntimeSource(process.cwd())).value;
assert.equal(source, '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f');
for (const r of [motion, cost]) { assert.equal(r.status, 'received-review-pending'); assert.deepEqual(r.errors, []);
  assert.equal(r.sourceBefore.value, source); assert.equal(r.sourceAfter.value, source);
  for (const p of r.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256); }
assert.equal(motion.cases.length, 8); assert.equal(cost.cases.length, 24);
assert.equal(receipts[0].review.counts.pngCount, 48); assert.equal(receipts[0].review.counts.returnPairs, 8);
assert.equal(receipts[2].review.counts.videos, 8); assert.equal(receipts[2].review.counts.imageCount, 64);
const cells = [];
for (const quality of ['safe', 'balanced']) for (const recipe of ['torche', 'animated-jet']) {
  const m = motion.cases.filter(c => c.quality === quality && c.recipe === recipe);
  assert.deepEqual(m.map(c => c.aligned), [false, true]);
  const windows = receipts[1].review.cases.filter(c => c.quality === quality && c.recipe === recipe);
  assert.equal(windows.length, 6);
  const targets = m[0].source.before.targets;
  for (const c of m) assert.deepEqual(c.source.before.targets, targets);
  const contrasts = receipts[1].review.contrasts.filter(c => c.quality === quality && c.recipe === recipe);
  assert.equal(contrasts.length, 2);
  const candidate = windows.filter(c => c.variant === 'aligned');
  cells.push({ quality, recipe, targets, volumePixels: targets.volume[0] * targets.volume[1],
    scenePixels: targets.scene[0] * targets.scene[1], windows: windows.length,
    meanIntervalPercentRange: [Math.min(...contrasts.flatMap(c => c.meanIntervalPercentRange)), Math.max(...contrasts.flatMap(c => c.meanIntervalPercentRange))],
    candidateP95Range: [Math.min(...candidate.map(c => c.intervals.p95)), Math.max(...candidate.map(c => c.intervals.p95))],
    candidateSimulatedPerWallSecondRange: [Math.min(...candidate.map(c => c.progress.simulatedPerWallSecond)), Math.max(...candidate.map(c => c.progress.simulatedPerWallSecond))] });
}
const summary = { method: 'received-lifetime-warp-engine-loop-suite-review-v1', status: 'pass-scoped-qa-engine-loop-matrix',
  sourceSha256: source, readerSha256: sha256(await readFile(import.meta.filename)),
  receipts: receipts.map(({ path, sha256 }) => ({ path, sha256 })),
  counts: { motion: receipts[0].review.counts, cost: receipts[1].review.counts, video: receipts[2].review.counts }, cells,
  scope: { nativeUi: false, qaHostUsesProductionEngineLoop: true, actualTargetsObserved: true, samplerIdentityObserved: true,
    normalSpeedVisualApproval: false, performanceQualified: false, exclusiveMachineWorkload: false,
    pureGpuKernelCost: false, perFrameVolumeReadback: false, defaultPromotion: false, physicalQualification: false, windowsNvidia: false } };
await writeFile(join(base, 'suite-review.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ status: summary.status, counts: summary.counts, cells }));
