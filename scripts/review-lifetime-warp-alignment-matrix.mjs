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
async function examine(c, s, prior, baseline) {
assert.equal(c.quality, prior.quality); assert.equal(c.recipe, prior.recipe);
assert.deepEqual(c.prepared.document, prior.prepared.document); assert.deepEqual(s.grid, c.quality === 'safe' ? [64, 64, 128] : [80, 80, 160]);
assert([3, 6].includes(s.target)); assert(Math.abs(s.clock - s.target) < 1e-8); assert.deepEqual(s.camera, prior.prepared.camera);
assert(s.threshold > 0); assert.equal(s.opacity, .9);
assert.deepEqual(s.fieldHashesBefore, s.fieldHashesAfter); assert.deepEqual(s.fieldHashesBefore, baseline.fieldHashesBefore);
assert.equal(Object.keys(s.fieldHashesBefore).length, 7); assert.deepEqual(s.errors, []);
assert.equal(s.status.enabled, false);
for (const key of ['opticalRestored', 'cacheKeyRestored', 'otherNodesPreserved', 'thresholdPreserved', 'controlsRestored', 'loopRestored']) assert.equal(s.status[key], true);
assert.equal(s.status.probeBuffersDestroyed, 3); assert.equal(s.status.probePassesDisposed, 3);
assert.deepEqual(s.samplers.map(x => x.mode), ['original', 'aligned', 'return']);
let interpolationChecks = 0, volumePairs = 0, samplerReturnPairs = 0, changedOpticalSamples = 0,
  warpedPositions = 0, maxOpticalDelta = 0, maxInterpolationError = 0;
// Independent weighted sum in double precision, using only the received
// effective UVW and eight R32F texels. It is not an oracle for the velocity warp.
function opticalOracle(record) {
  assert.equal(record.lifeStencil.length, 8); assert.equal(record.opticalUVW.length, 3);
  assert(record.opticalUVW.every(v => Number.isFinite(v) && v >= 0 && v <= 1));
  const p = record.opticalUVW.map((v, a) => Math.min(s.grid[a] - 1, Math.max(0, v * s.grid[a] - .5)));
  const base = p.map(Math.floor), weights = p.map((v, a) => v - base[a]);
  let value = 0, i = 0;
  for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const offsets = [x, y, z], cell = record.lifeStencil[i++];
    assert.deepEqual(cell.coord, offsets.map((v, a) => Math.min(s.grid[a] - 1, base[a] + v)));
    assert(Number.isFinite(cell.value) && cell.value >= 0 && cell.value <= 1);
    value += cell.value * offsets.reduce((w, v, a) => w * (v ? weights[a] : 1 - weights[a]), 1);
  }
  const glow = Math.min(1, Math.max(0, value) * 5), expected = [glow, glow * s.opacity];
  for (let a = 0; a < 2; a++) {
    const error = Math.abs(record.optical[a] - expected[a]); maxInterpolationError = Math.max(maxInterpolationError, error);
    assert(error <= .00001, `Life interpolation mismatch ${error}`);
  }
  interpolationChecks++;
}
for (const sampler of s.samplers) {
  assert.equal(sampler.values.length, 32);
  for (const record of sampler.values) {
    for (const key of ['volume', 'optical', 'originalOptical', 'warp']) assert(record[key].every(Number.isFinite));
    assert.equal(record.volume.length, 4); assert.equal(record.optical.length, 2); assert.equal(record.originalOptical.length, 2);
    assert.equal(record.warp.length, 4); assert([0, 1].includes(record.warp[3])); opticalOracle(record);
  }
}
for (let i = 0; i < 32; i++) {
  const [original, aligned, returned] = s.samplers.map(x => x.values[i]);
  assert.deepEqual(original, returned); samplerReturnPairs++;
  assert.deepEqual(original.position, aligned.position); assert.deepEqual(original.volume, aligned.volume); volumePairs++;
  assert.deepEqual(original.optical, original.originalOptical); assert.deepEqual(original.originalOptical, aligned.originalOptical);
  assert.deepEqual(original.warp, aligned.warp);
  if (aligned.warp[3] === 1) warpedPositions++;
  const delta = Math.max(...original.optical.map((v, a) => Math.abs(v - aligned.optical[a])));
  if (delta > 0) changedOpticalSamples++; maxOpticalDelta = Math.max(maxOpticalDelta, delta);
}
assert(warpedPositions > 0, 'Vacuous warp sample locations');
let pngCount = 0, aaPairs = 0, returnPairs = 0, referencePairs = 0;
const names = new Set(), effects = [];
assert.equal(s.records.length, 6);
for (const [budgetIndex, budget] of [128, c.quality === 'safe' ? 40 : 56].entries()) {
  const records = s.records.slice(budgetIndex * 3, budgetIndex * 3 + 3), images = [];
  assert.deepEqual(records.map(x => x.mode), ['original', 'aligned', 'return']);
  for (const record of records) {
    assert.equal(record.rayBudget, budget); assert.equal(record.optics.active, true);
    assert.deepEqual(record.budget, { requested: budget, effective: budget, material: budget, scale: c.quality === 'safe' ? .42 : .7 });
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
  if (budget === 128) { assert.equal(hash, baseline.records.find(x => x.optics === true).shots[0].png.pixelSha256); referencePairs++; }
  let changedPixels = 0, maxRgbCodeDelta = 0;
  for (let i = 0; i < images[0].length; i += 4) {
    let changed = false;
    for (let a = 0; a < 3; a++) { const delta = Math.abs(images[0][i + a] - images[1][i + a]); maxRgbCodeDelta = Math.max(maxRgbCodeDelta, delta); if (delta) changed = true; }
    if (changed) changedPixels++;
  }
  effects.push({ rayBudget: budget, changedPixels, maxRgbCodeDelta });
}

return {quality:c.quality, recipe:c.recipe, target:s.target, counts:{pngCount,aaPairs,returnPairs,referencePairs,fieldPairs:7,interpolationChecks,volumePairs,samplerReturnPairs,changedOpticalSamples,warpedPositions}, maxInterpolationError,maxOpticalDelta,effects};
}
const expected = ['safe:torche','safe:animated-jet','balanced:torche','balanced:animated-jet'];
assert.deepEqual(r.cases.map(c=>c.quality+':'+c.recipe),expected);
const cases=[];
for(const c of r.cases){
 const prior=reference.cases.find(p=>p.quality===c.quality&&p.recipe===c.recipe&&p.scheme==='maccormack'&&p.f1); assert(prior);
 assert.deepEqual(c.series.map(s=>s.target),[3,6]);
 for(const s of c.series) cases.push(await examine(c,s,prior,prior.series.find(b=>b.target===s.target)));
}
assert.equal(r.cleanup.length,4);
for(const cleanup of r.cleanup) assert.deepEqual(cleanup,{disposed:true,deviceDestroyed:true});
const counts={};
for(const c of cases) for(const [key,value] of Object.entries(c.counts)) counts[key]=(counts[key]??0)+value;
assert.equal(counts.pngCount,96); assert.equal(counts.aaPairs,48); assert.equal(counts.returnPairs,16); assert.equal(counts.referencePairs,8);
assert.equal(counts.fieldPairs,56); assert.equal(counts.interpolationChecks,768); assert(counts.changedOpticalSamples>0);
const review={method:'received-lifetime-warp-alignment-scene-matrix-review-v1',status:'pass-scoped-matrix-interpolation-and-receipt',
 sourceSha256:source,reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),counts,cases,
 maxInterpolationError:Math.max(...cases.map(c=>c.maxInterpolationError)),maxOpticalDelta:Math.max(...cases.map(c=>c.maxOpticalDelta)),
 scope:{...r.scope,independentSelectedLifeInterpolationOracle:true,independentWarpOracle:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');
console.log(JSON.stringify({status:review.status,counts,maxInterpolationError:review.maxInterpolationError,cases:cases.map(c=>({quality:c.quality,recipe:c.recipe,target:c.target,effects:c.effects}))}));
