import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';

const folder = process.argv[2], reportBytes = await readFile(join(folder, 'report.json')), r = JSON.parse(reportBytes);
assert.equal(r.status, 'received-review-pending'); assert.deepEqual(r.errors, []);
const source = '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.sourceBefore.value, source); assert.equal(r.sourceAfter.value, source); assert.equal((await fingerprintRuntimeSource(process.cwd())).value, source);
for (const p of r.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
const referenceBytes = await readFile(r.reference.path); assert.equal(sha256(referenceBytes), r.reference.sha256);
const prior = JSON.parse(referenceBytes).cases.find(c => c.quality === 'safe' && c.recipe === 'animated-jet');
assert.deepEqual(r.cases.map(c => c.mode), ['mean-camera-reset']);
let cpuTraceRows = 0, cameraTraceRows = 0, pngCount = 0, restoredFieldPairs = 0, initialReferencePairs = 0;
const cases = []; assert.equal(r.scope.automaticHistoryInvalidation,true);
function endpoint(e) {
  assert.equal(e.deviceLost, false); assert.equal(e.visibility, 'visible');
  assert.deepEqual(e.canvas.slice(0, 2), [879, 779]); assert.equal(e.raySteps, 40); assert.equal(e.effectiveRaySteps, 40); assert.equal(e.materialSteps, 40);
  assert.equal(e.renderScale, .42); assert.equal(e.passScale, .42); assert.equal(e.effectiveRenderScale, .42);
}
for (const c of r.cases) {
  assert.equal(c.quality, 'safe'); assert.equal(c.recipe, 'animated-jet'); assert.equal(c.scheme, 'maccormack'); assert.equal(c.f1, true);
  assert.deepEqual(c.prepared.prepared.document, prior.prepared.document); assert.deepEqual(c.prepared.initialFields, prior.result.fieldHashesBefore);
  assert.equal(Object.keys(c.prepared.initialFields).length, 7); initialReferencePairs += 7;
  assert.equal(c.prepared.warm.length, 64); assert(c.prepared.warm.every((f, i) => f.seed === 202 + i && f.calls >= 3 && (!i || f.frame > c.prepared.warm[i - 1].frame)));
  endpoint(c.prepared.endpoint); assert(Math.abs(c.prepared.endpoint.simulatedSeconds - 3) < 1e-8);
  const phases = [];
  for (const [name, target, emission] of [['source', 4.5, true], ['resume', 6, true], ['cut', 9, false]]) {
    const p = c[name]; assert.equal(p.target, target); assert.equal(p.emissionEnabled, emission); assert.equal(p.intervals, null);
    endpoint(p.before); endpoint(p.after); assert(p.after.simulatedSeconds >= target && p.after.simulatedSeconds <= target + 1 / 30 + 1e-8);
    assert(p.trace.length >= 20); let previousTime = -1, previousSim = p.before.simulatedSeconds, previousRender = p.before.renderIndex;
    for (const t of p.trace) {
      assert(t.wallSeconds >= previousTime && t.simulatedSeconds >= previousSim && t.renderIndex >= previousRender);
      assert.equal(t.visibility, 'visible'); assert.deepEqual(t.canvas, [879, 779]); assert.equal(t.materialSteps, 40); assert.equal(t.effectiveRaySteps, 40);
      assert.equal(t.renderScale, .42); assert.equal(t.effectiveRenderScale, .42); assert.equal(t.passScale, .42);
      assert.equal(t.opticsActive, true); assert.equal(t.emissionEnabled, emission);
      assert.equal(t.sampler.mode, c.mode); assert.equal(t.sampler.outputInstalled, true); assert.equal(t.sampler.offsetInstalled, true);
      for (const key of ['frameCpuMs', 'simulationCpuMs', 'renderCpuMs']) assert(Number.isFinite(t[key]) && t[key] >= 0);
      previousTime = t.wallSeconds; previousSim = t.simulatedSeconds; previousRender = t.renderIndex;
    }
    assert(p.after.renderIndex > p.before.renderIndex); assert(p.wallSeconds > 0);
    phases.push({ phase: name, wallSeconds: p.wallSeconds, simulatedAdvance: p.after.simulatedSeconds - p.before.simulatedSeconds,
      simulatedSecondsPerRealSecond: (p.after.simulatedSeconds - p.before.simulatedSeconds) / p.wallSeconds, cpuTraceRows: p.trace.length });
    cpuTraceRows += p.trace.length;
  }
  assert(Math.abs(c.resume.before.simulatedSeconds - c.source.after.simulatedSeconds) < 1e-8);
  assert(Math.abs(c.cut.before.simulatedSeconds - c.resume.after.simulatedSeconds) < 1e-8);
  const camera = c.camera; assert.equal(camera.milliseconds, 1600); assert.equal(camera.amplitude, 2.8);
  assert.deepEqual(camera.fieldsBefore, camera.fieldsAfter); restoredFieldPairs += 7;
  assert.deepEqual(camera.home, camera.cameraReturned); assert.equal(camera.automaticHistoryInvalidation, true);
  assert.equal(camera.clock, c.source.after.simulatedSeconds); assert(camera.trace.length >= 20);
  let moved = false;
  for (const t of camera.trace) {
    assert.equal(t.simulatedSeconds, camera.clock); assert.equal(t.paused, true); assert.equal(t.materialSteps, 40); assert.equal(t.renderScale, .42);
    assert.equal(t.history.outputInstalled, true); assert.equal(t.history.offsetInstalled, true);
    if (Math.abs(t.camera.position[0] - camera.home.position[0]) > 2) moved = true;
  }
  assert(moved);assert(camera.trace.at(-1).history.automaticResets>=20);assert(camera.trace.at(-1).history.viewResets>=20);cameraTraceRows += camera.trace.length;
  const reset = c.reset; assert.equal(reset.clock, camera.clock); assert.deepEqual(reset.fieldsBefore, reset.fieldsAfter); restoredFieldPairs += 7;
  assert.deepEqual(reset.camera, camera.home); assert.equal(reset.manualResets, c.mode === 'original' ? 0 : 1);
  assert.deepEqual(reset.records.map(x => x.mode), ['history-current', 'instantaneous-control', 'manual-reset']);
  const pixels = [];
  for (const shot of reset.records) {
    assert.equal(shot.seed, 777); assert(shot.calls >= 3); assert.equal(basename(shot.png.file), shot.png.file);
    const bytes = await readFile(join(folder, c.id, shot.png.file)), png = utilsBundle.PNG.sync.read(bytes);
    assert.equal(sha256(bytes), shot.png.sha256); assert.equal(bytes.length, shot.png.bytes); assert.equal(sha256(png.data), shot.png.pixelSha256);
    assert.deepEqual([png.width, png.height], [879, 779]); pixels.push(png.data); pngCount++;
  }
  const differences = [];let wallMax=0,wallSum=0;for(let y=0;y<180;y++)for(let x=0;x<879;x++)for(let k=0;k<3;k++){const at=(y*879+x)*4+k,d=Math.abs(pixels[0][at]-pixels[1][at]);wallMax=Math.max(wallMax,d);wallSum+=d;}assert(wallMax<=1,'Camera-reset wall residual '+wallMax);
  for (const [index, name] of [[0, 'history-current'], [2, 'manual-reset']]) {
    let max = 0, sum = 0, changed = 0;
    for (let i = 0; i < pixels[index].length; i += 4) {
      let different = false;
      for (let k = 0; k < 3; k++) { const d = Math.abs(pixels[index][i + k] - pixels[1][i + k]); max = Math.max(max, d); sum += d; if (d) different = true; }
      if (different) changed++;
    }
    differences.push({ mode: name, maxRgbCodeDelta: max, meanAbsoluteRgbCodeDelta: sum / (879 * 779 * 3), changedPixels: changed });
    if (name === 'manual-reset') assert(max <= 1, 'Reset differs from instantaneous control by ' + max + ' RGB codes');
    if (c.mode === 'original') assert.equal(max, 0);
  }
  endpoint(c.end);
  assert.equal(basename(c.video.file), c.video.file); const video = await readFile(join(folder, c.id, c.video.file));
  assert.equal(video.length, c.video.bytes); assert.equal(sha256(video), c.video.sha256);
  cases.push({ mode: c.mode, phases, cameraWallSeconds: camera.wallSeconds, cameraTraceRows: camera.trace.length, resetDifferences: differences,wallRoi:{bounds:[0,0,879,180],maxRgbCodeDelta:wallMax,mae:wallSum/(879*180*3)},automaticResets:camera.trace.at(-1).history.automaticResets });
}
assert.equal(r.cleanup.length, 1);
for (const [i, cleanup] of r.cleanup.entries()) {
  assert.equal(cleanup.id, r.cases[i].id); assert.equal(cleanup.engineDisposed, true); assert.equal(cleanup.timestampDrained, true); assert.equal(cleanup.deviceDestroyed, true);
  const s = cleanup.study; assert.equal(s.outputRestored, true); assert.equal(s.offsetRestored, true); assert.equal(s.cacheKeyRestored, true);
  const n = r.cases[i].mode === 'original' ? 0 : 1;
  assert.equal(s.temporalNodesDisposed, n); assert.equal(s.inputTargetsDisposed, n); assert.equal(s.inputMaterialsDisposed, n); assert.equal(s.bloomNodesDisposed, 0);
}
const review = { method: 'received-temporal-engine-loop-automatic-camera-history-reset-review-v2', status: 'pass-scoped-motion-receipts-visual-review-pending',
  reportSha256: sha256(reportBytes), readerSha256: sha256(await readFile(import.meta.filename)), counts: { cases: 1, videos: 1, pngCount, cpuTraceRows,
    cameraTraceRows, initialReferencePairs, restoredFieldPairs }, cases,
  scope: { ...r.scope, metadataReviewed: true, continuousMotionQualified: false, lookApproved: false, completeCostMeasured: false } };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts, cases }));
