import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {sha256} from './build-provenance/identity.mjs';
const folder='artifacts/look-domain-state-2026-10-13/same-domain-restore',reportPath=join(folder,'report.json');
const bytes=await readFile(reportPath),r=JSON.parse(bytes),x=r.observation;
assert.equal(r.status,'pass');assert.deepEqual(r.errors,[]);assert.equal(r.sourceSha256,'15977361b8175ed883bd9abe226d0d4656bbe84ac284cd922d7fdeb5ff82adb7');
assert.equal(r.protocolSha256,sha256(await readFile('scripts/run-same-domain-restore-browser.mjs')));
assert.equal(x.environment.adapterIsFallback,false);assert.deepEqual(x.errors,[]);assert.equal(x.disposed,true);assert.equal(x.deviceDestroyed,true);
const receipts=[{path:reportPath,bytes:bytes.length,sha256:sha256(bytes)}],raw={before:{fields:{},floor:{}},after:{fields:{},floor:{}}};
for(const phase of ['before','after'])for(const group of ['fields','floor'])for(const[k,p]of Object.entries(x[phase][group])){
  assert.match(p.file,/^[a-zA-Z0-9_.-]+$/);const path=join(folder,p.file),b=await readFile(path),d=gunzipSync(b);
  assert.equal(sha256(b),p.gzipSha256);assert.equal(d.length,p.bytes);assert.equal(sha256(d),p.sha256);raw[phase][group][k]=d;
  receipts.push({path,bytes:b.length,sha256:sha256(b)});
}
assert.equal(receipts.length,17);
for(const k of ['pressureA','pressureB']){assert(raw.before.fields[k].some(v=>v!==0));assert(raw.after.fields[k].every(v=>v===0));}
assert.deepEqual(raw.before.fields.curlNoise,raw.after.fields.curlNoise);
for(const k of ['water','fuel','heat','rgba'])assert.deepEqual(raw.before.floor[k],raw.after.floor[k]);
for(const [key,at,v]of [['water',17,.25],['fuel',18,.5],['heat',19,.125]])assert.equal(raw.before.floor[key].readFloatLE(at*4),v);
assert(raw.after.floor.heatScratch.every(v=>v===0));assert.equal(x.before.metric,x.after.metric);assert.equal(x.before.time,x.after.time);
assert.equal(x.after.pressureDirty,false);assert.equal(x.after.curlDirty,false);
const review={method:'received-same-metric-cold-restore-review-v1',status:'pass-scoped',sourceSha256:r.sourceSha256,
  readerSha256:sha256(await readFile('scripts/review-same-domain-restore.mjs')),decodedGpuPayloads:6,cpuFloorPayloads:10,receipts,
  nativeBuildAttested:false,scope:'Safe, same metric, explicit cold logical restore: pressure cleared, curl and persistent floor channels retained; decoded float32 GPU payloads'};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,decodedGpuPayloads:6,cpuFloorPayloads:10}));
