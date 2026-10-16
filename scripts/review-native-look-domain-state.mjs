import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
const arg=k=>{const i=process.argv.indexOf('--'+k);assert(i>=0);return process.argv[i+1];};
const folder=resolve(arg('folder')),expected={buildId:arg('expected-build'),sourceSha256:arg('expected-source'),outputsSha256:arg('expected-outputs')};
for(const v of Object.values(expected))assert.match(v,/^[a-f0-9]{64}$/);
const receipts=[],bytes=async path=>{const b=await readFile(path);receipts.push({path:relative(process.cwd(),path),bytes:b.length,sha256:sha256(b)});return b;};
const json=async path=>JSON.parse(await bytes(path)),r=await json(join(folder,'report.json'));
assert.equal(r.status,'pass');assert.deepEqual(r.errors,[]);
for(const[k,v]of Object.entries(expected))assert.equal(r[k],v);
for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
assert.deepEqual(r.cases.map(c=>c.quality+'-'+c.recipe),['safe-torche','safe-animated-jet','balanced-torche','balanced-animated-jet']);
let pngCount=0,aaPairs=0,abPairs=0,stills=0;
for(const c of r.cases){
  const dir=join(folder,c.quality+'-'+c.recipe);assert.deepEqual(await json(join(dir,'report.json')),c);assert.equal(c.status,'pass');
  assert.equal(c.attestation.identity.buildId,expected.buildId);assert.equal(c.attestation.identity.sourceSha256,expected.sourceSha256);
  assert.equal(c.attestation.outputsSha256,expected.outputsSha256);assert.deepEqual(c.attestation.renderer,c.attestation.identity);
  assert.deepEqual(c.shots.map(s=>s.label),['baseline','ab','after-ab','after-error','after-still']);
  assert(c.warm.simulationTime>=3&&c.warm.simulationTime<3.6);const images=new Map();
  for(const s of c.shots){
    assert.deepEqual(await json(join(dir,s.label+'-receipt.json')),s);
    assert.equal(s.before.simulationTime,c.warm.simulationTime);assert.equal(s.after.simulationTime,c.warm.simulationTime);
    assert.deepEqual(s.before.controls,c.warm.controls);assert.deepEqual(s.after.controls,c.warm.controls);
    const png=[];
    for(const [i,p]of s.images.entries()){
      assert.match(p.file,/^[a-zA-Z0-9_.-]+$/);const data=await bytes(join(dir,p.file));assert.equal(data.length,p.bytes);assert.equal(sha256(data),p.sha256);
      assert.equal(p.sha256,i?s.pair.hashB:s.pair.hashA);const decoded=utilsBundle.PNG.sync.read(data);
      assert.equal(sha256(decoded.data),p.pixelSha256);assert.equal(decoded.width,p.width);assert.equal(decoded.height,p.height);
      png.push(decoded);pngCount++;
    }
    if(s.mode==='aa'){assert.deepEqual(png[0].data,png[1].data);assert.equal(s.pair.pixels.identical,true);aaPairs++;}
    else{assert.equal(s.mode,'ab');assert.notDeepEqual(png[0].data,png[1].data);assert.equal(s.pair.pixels.identical,false);abPairs++;}
    images.set(s.label,png[0].data);
  }
  for(const label of ['after-ab','after-error','after-still'])assert.deepEqual(images.get(label),images.get('baseline'));
  assert.match(c.encodingRefusal,/toBlob|PNG/i);
  const data=await bytes(join(dir,c.still.file)),decoded=utilsBundle.PNG.sync.read(data);
  assert.equal(c.still.state,'completed');assert.equal(data.length,c.still.bytes);assert.equal(sha256(data),c.still.sha256);
  assert.equal(sha256(decoded.data),c.still.pixelSha256);assert.equal(decoded.width,640);assert.equal(decoded.height,480);pngCount++;stills++;
}
assert.equal(pngCount,44);assert.equal(aaPairs,16);assert.equal(abPairs,4);assert.equal(stills,4);
const review={method:'received-native-look-domain-refresh-review-v1',status:'pass-receipts-only',...expected,
  readerSha256:sha256(await readFile('scripts/review-native-look-domain-state.mjs')),cases:4,pngCount,aaPairs,abPairs,stills,receipts,
  compiledNativeRawFieldParity:false,visualApproval:false,performanceBaseline:false,windowsNvidia:false};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,cases:4,pngCount,aaPairs,abPairs,stills}));
