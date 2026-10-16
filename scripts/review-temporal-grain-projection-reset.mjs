import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256,fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const folder=process.argv[2],bytes=await readFile(folder+'/report.json'),r=JSON.parse(bytes),s=r.result;
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);
assert.equal(r.sourceBefore.value,'633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f');assert.equal(r.sourceBefore.value,r.sourceAfter.value);
assert.equal((await fingerprintRuntimeSource(process.cwd())).value,r.sourceBefore.value);for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
const ref=await readFile(r.reference.path);assert.equal(sha256(ref),r.reference.sha256);
assert.deepEqual(s.fieldsBefore,JSON.parse(ref).cases.find(c=>c.quality==='safe'&&c.recipe==='animated-jet').result.fieldHashesBefore);
assert.deepEqual(s.fieldsBefore,s.fieldsAfter);assert.equal(Object.keys(s.fieldsBefore).length,7);
assert.equal(s.capabilities.adapterIsFallback,false);assert(Math.abs(s.clock-3)<1e-8);assert.equal(s.clock,s.clockAfter);assert.deepEqual(s.home,s.cameraAfter);
assert.deepEqual(s.records.map(x=>x.fov),[62,50]);const stages=[];let count=0;
for(const record of s.records){
 assert.equal(record.camera.fov,record.fov);assert.equal(record.after.automaticResets,record.before.automaticResets+1);
 assert.equal(record.after.projectionResets,record.before.projectionResets+1);assert.equal(record.after.viewResets,0);
 assert.deepEqual(record.shots.map(x=>x.mode),['automatic-reset','instantaneous-control']);const images=[];
 for(const shot of record.shots){const b=await readFile(join(folder,shot.png.file)),p=utilsBundle.PNG.sync.read(b);assert.equal(sha256(b),shot.png.sha256);assert.equal(b.length,shot.png.bytes);assert.equal(sha256(p.data),shot.png.pixelSha256);assert.deepEqual([p.width,p.height],[879,779]);images.push(p.data);count++;}
 let max=0,changed=0;for(let i=0;i<images[0].length;i+=4){let yes=false;for(let k=0;k<3;k++){const d=Math.abs(images[0][i+k]-images[1][i+k]);max=Math.max(max,d);if(d)yes=true;}if(yes)changed++;}
 assert(max<=1,'Projection reset differs by '+max+' RGB codes');stages.push({fov:record.fov,maxRgbCodeDelta:max,changedPixels:changed,automaticResets:record.after.automaticResets});
}
assert.equal(r.cleanup.engineDisposed,true);assert.equal(r.cleanup.timestampDrained,true);assert.equal(r.cleanup.deviceDestroyed,true);
for(const k of ['outputRestored','offsetRestored','cacheKeyRestored'])assert.equal(r.cleanup.study[k],true);
for(const k of ['temporalNodesDisposed','inputTargetsDisposed','inputMaterialsDisposed'])assert.equal(r.cleanup.study[k],1);assert.equal(r.cleanup.study.bloomNodesDisposed,0);
const review={method:'received-flame-automatic-projection-reset-reference-review-v1',status:'pass-scoped-projection-reset',reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),
 counts:{stages:2,pngCount:count,fieldPairs:7,automaticProjectionResets:2},stages,scope:{nativeUi:false,normalMotionQualified:false,defaultPromoted:false,costMeasured:false,windowsNvidia:false,physicalQualification:false}};
await writeFile(folder+'/review.json',JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,stages}));
