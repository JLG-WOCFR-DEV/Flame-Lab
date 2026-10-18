import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {validateDirectionalIntegrationReport} from './directional-integration-report.mjs';
import {decodeSceneConfiguration} from '../src/scene/sceneConfiguration.ts';
import {sha256} from './build-provenance/identity.mjs';
const arg=(name,fallback)=>{const i=process.argv.indexOf('--'+name);return i<0?fallback:process.argv[i+1];};
const nativeBuildId=arg('native-build-id','de3f1f4cc9ae3a691aa546e0633bf3ee495d852ff49cf82ae1c7924575ec1ef1'),expectedRuntime=arg('runtime-sha','b1412b51933da423c106443ca9d733da4b2b5dff0638b076b6bcd2baf8bbf6af');
assert.match(expectedRuntime,/^[a-f0-9]{64}$/);
const directory=resolve(process.argv[2]),readerBefore=sha256(await readFile(new URL(import.meta.url))),bytes=await readFile(join(directory,'report.json')),report=JSON.parse(bytes),pilot=process.argv.includes('--pilot'),summary=validateDirectionalIntegrationReport(report,{pilot,nativeBuildId}),receipts=[];
assert.equal(report.sourceBefore.runtime.value,expectedRuntime);
for(const c of [...report.cases,...report.nativeCases]){
 for(const key of ['png','hostPng','bundle']){const r=c[key],data=await readFile(join(directory,r.file));assert.equal(data.length,r.bytes);assert.equal(sha256(data),r.sha256);if(key!=='bundle'){const p=utilsBundle.PNG.sync.read(data);assert.equal(p.width,960);assert.equal(p.height,640);}receipts.push({...r,decoded:key!=='bundle'});}
 const decoded=await decodeSceneConfiguration(new Blob([c.configuration]),new Blob([await readFile(join(directory,c.bundle.file))]),c.sourceDocument.controls);assert.deepEqual(decoded.snapshot.document,c.reexportDocument);assert.equal(decoded.snapshot.assets.length,0);assert.equal(decoded.snapshot.fields,undefined);
 if(c.native){const p=resolve(c.originalReceipt.path),native=JSON.parse(await readFile(join(p,'report.json'))),json=await readFile(join(p,'flame-lab.config.json')),bundle=await readFile(join(p,'scene.flame-scene'));assert.equal(sha256(await readFile(join(p,'report.json'))),c.originalReceipt.reportSha256);assert.equal(sha256(json),c.originalReceipt.jsonSha256);assert.equal(sha256(bundle),c.originalReceipt.bundleSha256);assert.equal(native.configuration.jsonSha256,sha256(json));const original=await decodeSceneConfiguration(new Blob([json]),new Blob([bundle]),c.sourceDocument.controls);assert.deepEqual(original.snapshot.document,c.sourceDocument);}
}
const changes=[r=>r.status='fail',r=>r.errors.push('GPU error'),r=>r.sourceAfter.value='0'.repeat(64),r=>r.cases.pop(),r=>r.cases[0].cold.dyeZero=false,r=>r.cases[0].restarted.transients.flameA.zero=false,r=>r.cases[0].replayFields.dye='0'.repeat(64),r=>r.cases[0].steps=240,r=>r.cases[0].fields.time=2,r=>r.cases[0].sourceDirection.actual=[1,1,1],r=>r.cases[0].sourceDirection.rootUnchanged=false,r=>r.cases[0].sourceDocument.emitters[0].settings.directionalSource=null,r=>r.cases[0].reexportDocument.controls.flowForces.push({}),r=>r.cases[0].after.camera.fov+=1,r=>r.cases[0].lifetime.texturesLive=1,r=>r.nativeCases[0].originalReceipt.buildId='0'.repeat(64),r=>r.guards.pop(),r=>r.guards[0].noAllocation=false,r=>r.lifecycle.rounds[2].buffersLive+=1,r=>r.lifecycle.driverMemoryMeasured=true];
for(const change of changes){const copy=structuredClone(report);change(copy);assert.throws(()=>validateDirectionalIntegrationReport(copy,{pilot,nativeBuildId}));}
assert.equal(sha256(await readFile(new URL(import.meta.url))),readerBefore);
await writeFile(join(directory,'review.json'),JSON.stringify({readerSha256:readerBefore,expectedRuntime,nativeBuildId,method:'directional-integration-received-png-config-bundle-review-v1',reportSha256:sha256(bytes),summary,receipts,corruptionTests:changes.length,result:'pass'},null,2)+'\n');console.log('[directional-integration-review] PASS',summary,'corruptions',changes.length);
