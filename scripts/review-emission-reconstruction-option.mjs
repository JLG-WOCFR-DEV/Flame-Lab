import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const root = resolve(process.argv[2] || 'output/playwright/emission-reconstruction-option-2026-10-12/gpu-r4');
const d = JSON.parse(await readFile(join(root, 'report.json'), 'utf8'));
assert.equal(d.status, 'pass'); assert.deepEqual(d.errors, []);
assert.equal(d.sourceBefore.value, d.sourceAfter.value);
assert.equal(d.sourceBefore.value, (await fingerprintRuntimeSource(process.cwd())).value);
assert.deepEqual(d.cases.map(c => c.quality), ['safe','balanced']);
const pixels = new Map(), historical = [];
for (const c of d.cases) {
  assert.deepEqual(c.before, c.after); assert.equal(c.clock, c.clockAfter);
  assert.equal(c.canonicalEmissionPreserved, true); assert.equal(c.originalKeyRestored, true);
  assert.equal(c.initial.ownedBytes, 0); assert.equal(c.stats.nonfinite, 0); assert.equal(c.stats.invalidFlags, 0);
  for (const r of c.records) {
    const bytes = await readFile(join(root, r.png.file)), p = utilsBundle.PNG.sync.read(bytes);
    assert.equal(sha256(bytes), r.png.sha256); assert.equal(sha256(p.data), r.png.pixelSha256);
    assert.equal(p.width,1280); assert.equal(p.height,640); assert(r.renderCalls >= 3);
    pixels.set(c.quality+'-'+r.mode, p);
    if (['current','linear'].includes(r.mode)) {
      const prior = join('output/playwright/jet-preclassified-emission-2026-10-12/capture-full-r1',
        `${c.quality}-360-050508-${r.mode==='current'?'current':'preclassified-linear'}-202.png`);
      const b = await readFile(prior); assert.equal(sha256(b), r.png.sha256);
      historical.push({ quality:c.quality, mode:r.mode, prior, sha256:sha256(b) });
    }
  }
  const [current, linear, repeat, rollback] = c.records;
  assert.equal(current.png.pixelSha256, rollback.png.pixelSha256);
  assert.equal(linear.png.pixelSha256, repeat.png.pixelSha256);
  assert.notEqual(current.png.pixelSha256, linear.png.pixelSha256);
  assert.deepEqual(c.records.map(r=>r.status.updates), [0,1,2,2]);
  assert.equal(rollback.status.active, false); assert.equal(linear.status.active, true);
  assert.equal(linear.status.ownedBytes,c.grid.reduce((a,b)=>a*b,1)*8);
}
assert.deepEqual(d.synthetic.map(s=>s.kind), ['signed-finite','hdr-overflow','nonfinite']);
for (const s of d.synthetic) {
  assert.equal(s.invalid,0); assert.equal(s.optical.active,false); assert.equal(s.optical.updates,s.status.updates);
  if(s.kind==='signed-finite') { assert.equal(s.flags,0); assert.deepEqual(s.ray,[-250,120,3]); }
  else { assert.equal(s.flags,s.n); assert.equal(s.min,0); assert.equal(s.max,0);
    assert.deepEqual(s.ray,s.kind==='hdr-overflow'?[100000,-100000,1]:['NaN','NaN','NaN']); }
}
assert.equal(d.cleanup.length,5);
for(const c of d.cleanup) {assert(c.disposed&&c.hadCache&&c.deviceDestroyed&&c.status.disposed);
  assert.equal(c.status.ownedBytes,0);assert.equal(c.textureDisposals,1);assert.equal(c.passDisposals,1);}
const contact = new utilsBundle.PNG({width:2048,height:512});
for(const [row,quality]of ['safe','balanced'].entries())for(const [column,mode]of ['current','linear','linear-repeat','rollback'].entries()) {
  const p=pixels.get(quality+'-'+mode);
  for(let y=0;y<256;y++)p.data.copy(contact.data,((row*256+y)*2048+column*512)*4,((y+256)*1280+256)*4,((y+256)*1280+768)*4);
}
await writeFile(join(root,'contact.png'),utilsBundle.PNG.sync.write(contact));
const receipt={status:'pass',receivedPngs:8,exactAaPairs:2,exactRollbackPairs:2,observedFieldHashPairs:14,
  originalGpuLawHdrFallbackProbes:3,ownedTextureAndPassDisposals:5,historicalExactPngMatches:historical,
  rawVolumePayloadsRetained:false,nativePerformanceQualified:false,windowsNvidiaGateSatisfied:false};
await writeFile(join(root,'review.json'),JSON.stringify(receipt,null,2)+'\n');console.log('[emission-option-review]',receipt);
