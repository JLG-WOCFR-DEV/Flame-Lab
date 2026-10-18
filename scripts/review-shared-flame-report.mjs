import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {validateSharedFlameReport} from './shared-flame-report.mjs';
import {sha256} from './build-provenance/identity.mjs';
import {decodeSceneConfiguration} from '../src/scene/sceneConfiguration.ts';
const directory=resolve(process.argv[2]),reportBytes=await readFile(join(directory,'report.json')),report=JSON.parse(reportBytes),summary=validateSharedFlameReport(report),prior=JSON.parse(gunzipSync(await readFile('scripts/fixtures/bake-checkpoint-report.json.gz')));
const receipts=[];for(const c of report.cases){for(const k of ['png','hostPng','bundle']){const r=c[k],bytes=await readFile(join(directory,r.file));assert.equal(bytes.length,r.bytes);assert.equal(sha256(bytes),r.sha256);if(k!=='bundle'){const png=utilsBundle.PNG.sync.read(bytes);assert.equal(png.width,960);assert.equal(png.height,640);}receipts.push({...r,decoded:k!=='bundle'});}
 const decoded=await decodeSceneConfiguration(new Blob([c.configuration]),new Blob([await readFile(join(directory,c.bundle.file))]),prior.cases.find(p=>p.kind===c.kind&&p.quality===c.quality).before.cpu.controls);assert.equal(decoded.snapshot.document.quality,c.quality);assert.equal(decoded.snapshot.document.controls.paused,true);assert.equal(decoded.snapshot.document.simulationTime,0);assert.equal(decoded.snapshot.fields,undefined);if(['nappe','bois','piece'].includes(c.kind))assert(decoded.snapshot.assets.length>0);
}
const mutations=[r=>r.status='fail',r=>r.errors.push('GPU failure'),r=>r.sourceAfter.value='0'.repeat(64),r=>r.cases.pop(),r=>r.cases[1].kind=r.cases[0].kind,r=>r.cases[0].cold.dyeZero=false,r=>r.cases[0].restarted.transients.flameA.zero=false,r=>r.cases[0].fields.dyeZero=true,r=>r.cases[0].replayFields.dye='0'.repeat(64),r=>r.cases[0].after.camera.fov+=1,r=>r.cases[0].lifetime.texturesLive=1,r=>r.cases[0].lifetime.doubleDestroy.push({}),r=>r.cases[0].bundle.sha256='x',r=>r.guards.pop(),r=>r.guards[0].noAllocation=false,r=>r.lifecycle.rounds[2].buffersLive+=1,r=>r.lifecycle.driverMemoryMeasured=true];
for(const mutate of mutations){const r=structuredClone(report);mutate(r);assert.throws(()=>validateSharedFlameReport(r));}
const review={method:'received-configuration-png-bundle-integrity-and-report-corruptions-v1',reportSha256:sha256(reportBytes),summary,receipts,corruptionTests:mutations.length,result:'pass'};await writeFile(join(directory,'review.json'),JSON.stringify(review,null,2)+'\n');console.log('[shared-flame-review] PASS',summary,'receipts',receipts.length,'corruptions',mutations.length);
