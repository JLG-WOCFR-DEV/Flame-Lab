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
const selected=reference.cases.filter(c=>!r.pilot||(c.quality==='safe'&&c.recipe==='animated-jet'&&c.scheme==='maccormack'&&c.f1));
const cohort=c=>[c.quality,c.recipe,c.scheme,c.f1?'life':'off'].join('-');
const ids=selected.flatMap(c=>r.mode==='motion'?['original','bounded'].map(mode=>cohort(c)+'-'+mode):[0,1].flatMap(round=>['original-open','bounded','original-close'].map(mode=>cohort(c)+'-'+round+'-'+mode)));
assert.deepEqual(r.cases.map(c => c.id), ids); assert.equal(r.cleanup.length, ids.length);
const quantile = (a, p) => { const sorted = [...a].sort((a, b) => a - b), i = (sorted.length - 1) * p;
  return sorted[Math.floor(i)] + (sorted[Math.ceil(i)] - sorted[Math.floor(i)]) * (i - Math.floor(i)); };
const summary = values => ({ count: values.length, mean: values.reduce((a, b) => a + b, 0) / values.length,
  p50: quantile(values, .5), p95: quantile(values, .95), p99: quantile(values, .99), max: Math.max(...values) });
const close = (a, b, tolerance = 1e-7) => assert(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance, `${a} vs ${b}`);
let pngCount = 0, aaPairs = 0, returnPairs = 0, fieldPairs = 0, traceRows = 0, exactIntervals = 0, completedPhases = 0;
const cases = [], names = new Set();
function checkPhase(c, phase) {
  assert(phase.trace.length >= 80); const budget = c.quality === 'safe' ? 40 : 56, scale = c.quality === 'safe' ? .42 : .7;
  assert.deepEqual(phase.before.canvas, [879, 779, 879, 779]); assert.deepEqual(phase.after.canvas, phase.before.canvas);
  assert.equal(phase.before.dpr, 1); assert.equal(phase.after.dpr, 1);
  assert.equal(phase.before.effectiveRenderScale,scale);assert.equal(phase.after.effectiveRenderScale,scale);
  assert.equal(phase.before.passScale,scale);assert.equal(phase.after.passScale,scale);
  assert.deepEqual(phase.before.targets.scene,[879,779]);assert.deepEqual(phase.after.targets,phase.before.targets);
  assert(phase.before.targets.volume.every((v,a)=>Number.isInteger(v)&&v>=Math.floor([879,779][a]*scale)&&v<=Math.ceil([879,779][a]*scale)));
  assert.equal(phase.before.deviceLost, false); assert.equal(phase.after.deviceLost, false);
  assert.equal(phase.before.visibility, 'visible'); assert.equal(phase.after.visibility, 'visible');
  assert.deepEqual(phase.before.camera, phase.after.camera);
  let previousTime = -1, previousSim = phase.before.simulatedSeconds, index = phase.before.renderIndex, substeps = 0;
  for (const p of phase.trace) {
    assert(p.wallSeconds > previousTime); assert(p.simulatedSeconds >= previousSim - 1e-9);
    assert.equal(p.effectiveRaySteps, budget); assert.equal(p.materialSteps, budget); assert.equal(p.renderScale, scale);
    assert.deepEqual(p.canvas, [879, 779]); assert.equal(p.visibility, 'visible');
    assert.equal(p.effectiveRenderScale,scale);assert.equal(p.passScale,scale);
    assert.deepEqual(p.targets,phase.before.targets);assert.equal(p.sampler.enabled,c.bounded);assert.equal(p.sampler.boundedInstalled,c.bounded);assert.equal(p.sampler.samplerRestored,!c.bounded);assert.equal(p.sampler.otherNodesPreserved,true);
    assert.equal(p.emissionEnabled, phase.emissionEnabled);
    assert(Number.isInteger(p.substeps) && p.substeps >= 0 && p.substeps <= 4);
    assert(Number.isInteger(p.dispatches) && p.dispatches >= 0);
    for (const k of ['frameCpuMs', 'simulationCpuMs', 'renderCpuMs']) assert(Number.isFinite(p[k]) && p[k] >= 0);
    if (p.renderIndex !== index) { assert.equal((p.renderIndex - index + 65536) % 65536, 1); substeps += p.substeps; index = p.renderIndex; }
    if (p.simulatedSeconds > phase.before.simulatedSeconds + .1) assert.equal(p.opticsActive, c.f1);
    previousTime = p.wallSeconds; previousSim = p.simulatedSeconds;
  }
  close(phase.after.simulatedSeconds - phase.before.simulatedSeconds, substeps / 120);
  assert(phase.after.simulatedSeconds > phase.before.simulatedSeconds);
  traceRows += phase.trace.length; completedPhases++;
  const duration = phase.trace.at(-1).wallSeconds;
  return { substeps, durationSeconds: duration, simulatedAdvance: phase.after.simulatedSeconds - phase.before.simulatedSeconds,
    simulatedPerWallSecond: (phase.after.simulatedSeconds - phase.before.simulatedSeconds) / duration,
    droppedSimulationAdvance: phase.after.droppedSimulationSeconds - phase.before.droppedSimulationSeconds };
}
for (const c of r.cases) {
  const prior = reference.cases.find(p => p.quality === c.quality && p.recipe === c.recipe && p.scheme===c.scheme && p.f1===c.f1); assert(prior);
  assert.deepEqual(c.prepared.prepared.document, prior.prepared.document); assert.deepEqual(c.prepared.camera, prior.prepared.camera);
  assert.equal(c.prepared.warm.length, 6); for (const frame of c.prepared.warm) assert(frame.calls >= 3);
  const copy = JSON.parse(await readFile(join(folder, c.id, 'report.json'))); assert.deepEqual(copy, c);
  if (r.mode === 'motion') {
    close(c.prepared.initialClock, 0); const emitting = checkPhase(c, c.source), residual = checkPhase(c, c.cut);
    assert.equal(c.source.emissionEnabled, true); assert.equal(c.cut.emissionEnabled, false);
    assert(c.source.after.simulatedSeconds >= 6 && c.source.after.simulatedSeconds < 6 + 4 / 120 + 1e-8);
    close(c.cut.before.simulatedSeconds, c.source.after.simulatedSeconds);
    assert(c.cut.after.simulatedSeconds >= c.cut.target && c.cut.after.simulatedSeconds < c.cut.target + 4 / 120 + 1e-8);
    const h = c.held; close(h.clock, c.source.after.simulatedSeconds); assert.deepEqual(h.fieldHashesBefore, h.fieldHashesAfter);
    assert.equal(Object.keys(h.fieldHashesBefore).length, 7); fieldPairs += 7; assert.equal(h.status.loopRestored, true);
    assert.equal(h.status.enabled, c.bounded); assert.deepEqual(h.errors, []);
    assert.deepEqual(h.records.map(x => x.mode), ['selected', 'alternate', 'return']);
    for (const record of h.records) {
      assert.equal(record.shots.length, 2);
      for (const shot of record.shots) {
        const m = shot.png, path = join(folder, c.id, m.file); assert.equal(basename(m.file), m.file); assert(!names.has(path)); names.add(path);
        const b = await readFile(path), p = utilsBundle.PNG.sync.read(b);
        assert.equal(b.length, m.bytes); assert.equal(sha256(b), m.sha256); assert.equal(sha256(p.data), m.pixelSha256);
        assert.deepEqual([p.width, p.height], [879, 779]); assert(shot.calls >= 3); pngCount++;
      }
      assert(record.shots[1].frame > record.shots[0].frame);
      assert.equal(record.shots[0].png.pixelSha256, record.shots[1].png.pixelSha256); aaPairs++;
    }
    assert.equal(h.records[0].shots[0].png.pixelSha256, h.records[2].shots[0].png.pixelSha256); returnPairs++;
    const video = await readFile(join(folder, c.id, c.video.file)); assert.equal(video.length, c.video.bytes); assert.equal(sha256(video), c.video.sha256);
    assert(video.length > 10000); cases.push({ id: c.id, quality:c.quality,recipe:c.recipe,scheme:c.scheme,f1:c.f1,bounded:c.bounded, emitting, residual, videoSha256: c.video.sha256 });
  } else {
    close(c.prepared.initialClock, 3); assert.deepEqual(c.prepared.initialFields, prior.series[0].fieldHashesBefore); fieldPairs += 7;
    const progress = checkPhase(c, c.window), f = c.window.intervals;
    assert.equal(f.method, 'exact-raf-intervals-v1'); assert.equal(f.completeness, 'complete'); assert.equal(f.exactGateEligible, true);
    assert.equal(f.overflowCount, 0); assert.deepEqual(f.backends, ['volume3d']); assert(f.durationMs >= 9950 && f.durationMs < 15000);
    assert(f.recordedCount >= 80); assert.equal(f.intervalsMs.length, f.recordedCount);
    for (const k of ['intervalsMs', 'frameCpuMs', 'simulationCpuMs', 'renderCpuMs']) assert(f[k].every(v => Number.isFinite(v) && (k === 'intervalsMs' ? v > 0 : v >= 0)));
    const independent = summary(f.intervalsMs); close(independent.mean, f.statistics.intervalMs.mean);
    close(independent.p95, f.statistics.intervalMs.p95); exactIntervals += f.recordedCount;
    cases.push({ id: c.id, quality: c.quality, recipe: c.recipe, scheme:c.scheme,f1:c.f1, round: c.round, variant: c.variant,
      intervals: independent, progress, frameCpu: summary(f.frameCpuMs), renderCpu: summary(f.renderCpuMs) });
  }
}
for (const c of r.cleanup) { assert.equal(c.disposed, true); assert.equal(c.deviceDestroyed, true); assert.equal(c.timestampDrained,true); assert.equal(typeof c.pendingBeforeDispose,'boolean'); assert(Number.isFinite(c.timestampWaitMs)&&c.timestampWaitMs>=0&&c.timestampWaitMs<5100);
  assert.deepEqual(c.warp, { enabled: false, boundedInstalled: false, otherNodesPreserved: true, samplerRestored: true, cacheKeyRestored: true }); }
const contrasts = [];
if(r.mode==='cost')for(const prior of selected)for(const round of[0,1]){
 const group=cases.filter(c=>c.quality===prior.quality&&c.recipe===prior.recipe&&c.scheme===prior.scheme&&c.f1===prior.f1&&c.round===round),candidate=group.find(c=>c.variant==='bounded'),refs=group.filter(c=>c.variant!=='bounded');assert.equal(refs.length,2);
 const percents=refs.map(c=>(candidate.intervals.mean/c.intervals.mean-1)*100);
 contrasts.push({quality:prior.quality,recipe:prior.recipe,scheme:prior.scheme,f1:prior.f1,round,meanIntervalPercentRange:[Math.min(...percents),Math.max(...percents)]});
}
const review = { method: 'received-four-cell-production-engine-loop-qa-host-review-v1', status: 'pass-scoped-engine-loop-receipts',
  mode: r.mode, pilot: r.pilot, sourceSha256: source, reportSha256: sha256(bytes), readerSha256: sha256(await readFile(import.meta.filename)),
  counts: { cases: cases.length, completedPhases, traceRows, exactIntervals, pngCount, aaPairs, returnPairs, fieldPairs }, cases, contrasts,
  scope: { ...r.scope, performanceQualified: false, nativeBaselineQualified: false, videoMetadataIndexed: false } };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, mode: r.mode, counts: review.counts, contrasts }));
