import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const arg=k=>{const i=process.argv.indexOf('--'+k);assert(i>=0);return process.argv[i+1]};
const folder=resolve(arg('folder')),expected={buildId:arg('expected-build'),sourceSha256:arg('expected-source'),outputsSha256:arg('expected-outputs')};
const receipts=[],bytes=async p=>{const b=await readFile(p);receipts.push({path:relative(process.cwd(),p),bytes:b.length,sha256:sha256(b)});return b};
const r=JSON.parse(await bytes(join(folder,'report.json')));assert.equal(r.status,'pass-scoped');assert.deepEqual(r.errors,[]);
for(const[k,v]of Object.entries(expected)){assert.match(v,/^[a-f0-9]{64}$/);assert.equal(r[k],v)}
for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
assert.deepEqual(r.cases.map(c=>c.quality),['safe','balanced']);let images=0;const shapes={};
for(const c of r.cases){
 assert.equal(c.status,'pass');assert.equal(c.attestation.identity.buildId,expected.buildId);assert.equal(c.attestation.identity.sourceSha256,expected.sourceSha256);
 assert.equal(c.attestation.outputsSha256,expected.outputsSha256);assert.deepEqual(c.attestation.renderer,c.attestation.identity);
 assert.deepEqual(c.widths.map(w=>w.width),[840,960,1280,1600]);shapes[c.quality]={};
 for(const w of c.widths){
  assert.deepEqual(w.states.map(s=>s.label),['paused-on','playing-on','playing-off','paused-off']);
  const first=w.states[0];
  for(const s of w.states){
   assert.deepEqual(s.window,[w.width,900]);for(const key of ['canvas','viewport','header'])assert.deepEqual(s[key],first[key]);
   for(const key of ['playback','emission'])assert.deepEqual(s.buttons[key].rect,first.buttons[key].rect);
   assert.equal(s.buttons.playback.text,s.patch.paused?'Play':'Pause');assert.equal(s.buttons.emission.text,s.patch.emissionEnabled?'Couper':'Injecter');
   const data=await bytes(join(folder,s.image.file));assert.equal(data.length,s.image.bytes);assert.equal(sha256(data),s.image.sha256);
   const png=utilsBundle.PNG.sync.read(data);assert.deepEqual([png.width,png.height],[w.width,900]);images++;
  }
  shapes[c.quality][w.width]={canvas:first.canvas,viewport:first.viewport,header:first.header};
 }
}
assert.equal(images,32);const review={method:'received-native-transport-layout-review-v1',status:'pass-scoped',...expected,readerSha256:sha256(await readFile('scripts/review-native-transport-layout.mjs')),images,states:32,qualities:2,widths:[840,960,1280,1600],shapes,receipts,performanceBaseline:false,shaderParity:false};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,images,shapes}));
