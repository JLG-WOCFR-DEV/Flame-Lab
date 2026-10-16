import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { gunzipSync } from 'node:zlib';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const arg = key => { const i = process.argv.indexOf('--' + key); assert(i >= 0); return process.argv[i + 1]; };
const folder = resolve(arg('folder')), expectedSource = arg('expected-source');
assert.match(expectedSource, /^[a-f0-9]{64}$/);
const receipts = [], json = async path => { const b = await readFile(path); receipts.push({ path: relative(process.cwd(), path), bytes: b.length, sha256: sha256(b) }); return JSON.parse(b); };
const r = await json(join(folder, 'report.json'));
assert.equal(r.status, 'pass'); assert.deepEqual(r.errors, []);
assert.equal(r.sourceSha256, expectedSource); assert.equal(r.sourceAfter, expectedSource);
assert.equal(r.nativeBuildAttested, false); assert.equal(r.environment.adapterIsFallback, false);
assert.deepEqual(r.cases.map(c => c.quality), ['low', 'safe', 'balanced', 'reference', 'high']);
assert.equal(r.cleanup.length, 5); for (const c of r.cleanup) assert.deepEqual(c, { disposed: true, deviceDestroyed: true, captureReleased: true });
for (const p of r.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
const gpuKeys = ['velocityA','velocityB','dyeA','dyeB','divergence','pressureA','pressureB','curlNoise','flameA','flameB','flameSource','solidField','solidGeometryField','solidApertureField'];
const floorKeys = ['water','fuel','heat','heatScratch','rgba'];
let payloadCount = 0, pngCount = 0, gpuPairs = 0, floorPairs = 0;
async function raw(p) {
  assert.match(p.gzip.file, /^[a-zA-Z0-9_.-]+$/);
  const path = join(folder, p.gzip.file), b = await readFile(path);
  assert.equal(b.length, p.gzip.bytes); assert.equal(sha256(b), p.gzip.sha256);
  const data = gunzipSync(b); assert.equal(data.length, p.bytes); assert.equal(sha256(data), p.sha256);
  receipts.push({ path: relative(process.cwd(), path), bytes: b.length, sha256: sha256(b) }); payloadCount++;
  return data;
}
async function state(s) {
  assert.deepEqual(Object.keys(s.gpu), gpuKeys); assert.deepEqual(Object.keys(s.floor), floorKeys);
  const decoded = { gpu: {}, floor: {} };
  for (const k of gpuKeys) {
    const p = s.gpu[k], data = await raw(p), bpp = { rgba16float: 8, r32float: 4, rgba8unorm: 4 }[p.format];
    assert(bpp); assert.equal(p.bytes, p.grid.reduce((a,b) => a*b, 1) * bpp);
    assert.equal(p.mipLevel, 0); assert.equal(p.rowPaddingRemoved, true); decoded.gpu[k] = data;
  }
  for (const k of floorKeys) decoded.floor[k] = await raw(s.floor[k]);
  assert.equal(s.pressureDirty, false); assert.equal(s.curlDirty, false); assert.equal(s.capturesReleased, true);
  assert.equal(s.collisionStatus, 'ready'); assert.equal(s.collisionActive, 1);
  return decoded;
}
await mkdir(join(folder, 'received-images'));
const cells = [];
for (const c of r.cases) {
  assert.deepEqual(await json(join(folder, c.quality + '-report.json')), c);
  assert.equal(c.deviceShared, true); assert.deepEqual(c.errors, []);
  assert.deepEqual(c.phases.map(p => p.stage), ['aa','ab','still','encode-error']);
  assert.equal(c.readbacks.created, 98); assert.equal(c.readbacks.destroyed, 98); assert.equal(c.readbacks.live, 0); assert.equal(c.readbacks.maxLive, 1);
  const before = await state(c.before);
  assert.deepEqual(c.before.gpu.velocityA.grid, c.grid); assert(before.gpu.dyeA.some(v => v !== 0));
  assert(before.gpu.flameA.some(v => v !== 0));
  for (const k of c.seededFields) assert(before.gpu[k].some(v => v !== 0));
  for (const [key, at, v] of [['water',17,.25],['fuel',18,.5],['heat',19,.125],['heatScratch',20,.0625]]) assert.equal(before.floor[key].readFloatLE(at*4), v);
  let occupied = 0; for (let i=0; i<before.gpu.solidField.length; i+=4) if(before.gpu.solidField[i]===255) occupied++;
  assert(occupied > 0);
  for (const p of c.phases) {
    const after = await state(p.after);
    for (const k of gpuKeys) { assert.deepEqual(after.gpu[k], before.gpu[k]); gpuPairs++; }
    for (const k of floorKeys) { assert.deepEqual(after.floor[k], before.floor[k]); floorPairs++; }
    for (const k of ['time','camera','controls','domainMetricKey','domainStateKey','collisionRevision','collisionCacheKey','floorFrontActive']) assert.deepEqual(p.after[k], c.before[k], p.stage + '/' + k);
    const images = [];
    if (p.stage === 'encode-error') { assert.equal(p.capture, null); assert.match(p.failure, /toBlob|PNG/i); }
    else {
      for (const key of p.stage === 'still' ? ['image'] : ['a','b']) {
        const bytes = await raw(p.capture[key]), png = utilsBundle.PNG.sync.read(bytes); images.push(png);
        const file = join(folder, 'received-images', c.quality + '-' + p.stage + '-' + key + '.png');
        await writeFile(file, bytes); receipts.push({ path: relative(process.cwd(), file), bytes: bytes.length, sha256: sha256(bytes) }); pngCount++;
        assert(png.width > 0 && png.height > 0);
        if (p.stage !== 'still') { assert.equal(p.capture.sidecar.png[key].sha256, sha256(bytes)); assert.equal(p.capture.sidecar.png[key].byteLength, bytes.length); }
      }
      if (p.stage === 'aa') assert.deepEqual(images[0].data, images[1].data);
      if (p.stage === 'ab') assert.notDeepEqual(images[0].data, images[1].data);
    }
  }
  const change = await state(c.metricChange.after), restore = await state(c.logicalRestore.after);
  assert.deepEqual(c.metricChange.immediate, { collisionStatus:'dirty', collisionActive:0 });
  assert.equal(c.metricChange.worldWidth, c.metricChange.requestedWidth);
  assert.equal(c.metricChange.requestedWidth, c.before.controls.domainWidth + 1);
  assert.notEqual(c.metricChange.after.domainMetricKey, c.before.domainMetricKey);
  assert.notEqual(c.metricChange.after.collisionCacheKey, c.before.collisionCacheKey);
  assert(c.metricChange.after.collisionRevision > c.before.collisionRevision);
  for (const k of ['water','fuel','heat','heatScratch']) assert(change.floor[k].every(v=>v===0));
  for (const k of ['divergence','pressureA','pressureB']) assert(change.gpu[k].every(v=>v===0));
  assert.notDeepEqual(change.gpu.curlNoise, before.gpu.curlNoise);
  assert.equal(c.logicalRestore.originalWidth, c.before.controls.domainWidth);
  assert.equal(c.logicalRestore.after.domainMetricKey, c.before.domainMetricKey);
  assert.deepEqual(c.logicalRestore.after.controls, c.before.controls); assert.equal(c.logicalRestore.after.time,c.before.time);
  for (const k of ['water','fuel','heat','rgba']) assert.deepEqual(restore.floor[k],before.floor[k]);
  assert(restore.floor.heatScratch.every(v=>v===0));
  for (const k of gpuKeys.slice(0,11).filter(k=>k!=='curlNoise')) assert(restore.gpu[k].every(v=>v===0), 'Cold restore/' + k);
  for (const k of gpuKeys.slice(11)) assert.deepEqual(restore.gpu[k],before.gpu[k]);
  cells.push({quality:c.quality,grid:c.grid,occupiedVoxels:occupied,interiorVoxels:c.collisionInteriorVoxels,
    captureStages:4,gpuParityPairs:56,floorParityPairs:20,explicitMetricChangeAndColdRestore:true,scratchCreated:98,scratchDestroyed:98});
}
assert.equal(payloadCount, 690); assert.equal(pngCount, 25); assert.equal(gpuPairs,280); assert.equal(floorPairs,100);
const review = {method:'received-look-domain-state-gpu-review-v1',status:'pass-scoped',sourceSha256:expectedSource,
  readerSha256:sha256(await readFile('scripts/review-look-domain-state.mjs')),cases:5,payloadCount,pngCount,gpuPairs,floorPairs,cells,receipts,
  nativeBuildAttested:false,visualApproval:false,performanceBaseline:false,wholeEngineStateParity:false,windowsNvidia:false,
  scope:'14 level-zero GPU textures and five CPU floor arrays, seeded sentinels, four capture paths; explicit metric change and cold logical restore'};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');
console.log(JSON.stringify({status:review.status,cases:5,payloadCount,pngCount,gpuPairs,floorPairs}));
