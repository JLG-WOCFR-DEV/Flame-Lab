#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {spawnSync} from 'node:child_process';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {decodeSceneConfiguration} from '../src/scene/sceneConfiguration.ts';
import {VOLUME_QUALITY_PROFILES} from '../src/volume/quality.ts';
const out=resolve(process.argv[2]),pilot=process.argv.includes('--pilot');
const self=sha256(await readFile(new URL(import.meta.url))),reportBytes=await readFile(join(out,'report.json')),r=JSON.parse(reportBytes);
const runtime=process.argv[process.argv.indexOf('--runtime-sha')+1];assert.match(runtime,/^[a-f0-9]{64}$/);
const build='db3b82f32f6de02cd888fb44c77cc564de61e5e5e3517c278446cc256daba4e6';
const qualities=pilot?r.requested.qualities:['low','safe','balanced','reference','high'];
const kinds=pilot?r.requested.kinds:['animated-jet','vortex','impulse','blown-smoke','nappe','bois','piece'];
const stable=s=>({...s,buffers:Object.fromEntries(Object.entries(s.buffers).map(([k,v])=>[k,{sha256:v.sha256,bytes:v.bytes}]))});
function validateMetadata(report){
 assert.equal(report.method,'opt-in-cache-export-restoration-campaign-v1');assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);
 assert.equal(report.sourceBefore.runtime.value,runtime);assert.equal(report.sourceAfter.value,report.sourceBefore.value);assert.equal(report.environment.adapterIsFallback,false);
 assert.deepEqual(report.requested,{qualities,kinds});assert.equal(report.cases.length,qualities.length*kinds.length);assert.equal(report.cleanup.length,report.cases.length);
 assert(report.cleanup.every(c=>c.disposed&&c.cacheDisposed&&c.checkpointReleased&&c.deviceDestroyed));assert(Object.values(report.scope).every(v=>v===false));
 const seen=new Set();for(const c of report.cases){
  const key=c.quality+'/'+c.kind;assert(!seen.has(key));seen.add(key);assert(qualities.includes(c.quality)&&kinds.includes(c.kind));const p=VOLUME_QUALITY_PROFILES[c.quality];
  assert.equal(c.cache,true);assert.equal(c.simulationReadCallsDuringBake,0);assert.equal(c.before.cpu.controls.raySteps,p.defaultRaySteps);assert.equal(c.before.cpu.controls.renderScale,p.defaultRenderScale);assert.equal(c.before.cpu.controls.pressureIterations,p.defaultPressureIterations);assert.equal(c.before.cpu.flameReady,false);assert.equal(c.before.cpu.optical,0);
  assert.deepEqual(c.cases.map(v=>v.name),['successful-sequence','concurrent-bake','allocation-failure','pre-aborted','mid-simulation','second-png-error','abort-final-restore']);
  for(const v of c.cases){assert(v.restored);assert.deepEqual(v.after.fields,c.before.fields);assert.deepEqual(v.after.cpu,c.before.cpu);assert.equal(v.lifetime.live,0);assert.equal(v.lifetime.doubleDestroy,0);if(v.name==='successful-sequence')assert.equal(v.error,undefined);else assert(v.error);if(!['allocation-failure','pre-aborted'].includes(v.name)){assert(v.receipt.captured&&v.receipt.restored&&v.receipt.released);for(const name of ['sceneLightAnchors','sceneLightPartials','sceneLightResult'])assert(v.receipt.inventory.buffers.includes(name));}}
  assert.deepEqual(c.repeatBefore.fields,c.before.fields);assert.deepEqual(c.futureAfterBake.fields,c.futureDirect.fields);assert(Math.abs(c.futureAfterBake.cpu.time-c.before.cpu.time-.1)<1e-10);
  const a=structuredClone(c.futureAfterBake.cpu),b=structuredClone(c.futureDirect.cpu);a.interaction.particleAt-=c.before.cpu.interaction.particleAt;b.interaction.particleAt-=c.repeatBefore.cpu.interaction.particleAt;assert.deepEqual(a,b);
  assert.equal(c.cacheProof.restorations.length,7);for(const s of c.cacheProof.restorations)assert.deepEqual(stable(s.after),stable(c.cacheProof.before));
  assert.equal(c.nativeReceipt.buildId,build);assert.equal(c.collision.enabled,c.kind==='piece');if(c.kind==='piece')assert.equal(c.collision.status,'ready');
 }
}
validateMetadata(r);
async function file(receipt){assert(/^[a-zA-Z0-9.-]+$/.test(receipt.file)&&!receipt.file.includes('..'));const b=await readFile(join(out,receipt.file));assert.equal(b.length,receipt.bytes);assert.equal(sha256(b),receipt.sha256);return b;}
const rows=[];let images=0,rawCacheFiles=0,fieldPairs=0;
for(const c of r.cases){
 const p=VOLUME_QUALITY_PROFILES[c.quality];assert.equal(c.manifest.alphaMethod,'scene-coverage-transmittance-max-emission-v1');
 for(const name of ['velocityA','velocityB','dyeA','dyeB','divergence','pressureA','pressureB','flameA','flameB','flameSource','curlNoise','coarseDensity','sceneLightAnchors','sceneLightPartials','sceneLightResult'])assert.match(c.before.fields[name],/^[a-f0-9]{64}$/);
 for(const value of Object.values(c.before.fields))assert.match(value,/^[a-f0-9]{64}$/);
 fieldPairs+=c.cases.length*Object.keys(c.before.fields).length;
 let hot=false;
 for(const [phase,state]of [['before',c.cacheProof.before],['afterContinuation',c.cacheProof.afterContinuation]]){
  assert.equal(state.status.method,'gpu-resident-coarse-gas-radiance-lamps-v1');assert.equal(state.status.enabled,true);assert.equal(state.status.ready,true);assert.equal(state.status.perFrameReadback,false);
  assert.deepEqual(state.options,{enabled:true,gain:.05,updateEverySteps:2,responseSeconds:.08});assert.equal(state.ready,1);const arrays={};
  for(const [name,size]of [['anchors',128],['partials',65536],['result',128]]){
   const raw=gunzipSync(await file(state.buffers[name].gzip));assert.equal(raw.length,size);assert.equal(sha256(raw),state.buffers[name].sha256);
   const values=Array.from({length:raw.length/4},(_,i)=>raw.readFloatLE(i*4));assert(values.every(Number.isFinite));arrays[name]=values;rawCacheFiles++;
   assert.equal(state.buffers[name].sha256,(phase==='before'?c.before:c.futureAfterBake).fields['sceneLight'+name[0].toUpperCase()+name.slice(1)]);
  }
  assert.equal(arrays.anchors.filter((v,i)=>i%4===3&&v===1).length,1);assert.equal(arrays.partials.filter((v,i)=>i%4===3).reduce((a,b)=>a+b,0),32768);assert(arrays.partials.every(v=>v>=0));assert(arrays.result.every(v=>v>=0&&v<=65504));hot||=arrays.result.some((v,i)=>i%4<3&&v>0);
  if(c.kind==='blown-smoke')assert(arrays.result.filter((v,i)=>i%4<3).every(v=>v===0));
 }
 const before=utilsBundle.PNG.sync.read(await file(c.beforeImage)),after=utilsBundle.PNG.sync.read(await file(c.afterImage));assert.deepEqual([before.width,before.height],[after.width,after.height]);assert.deepEqual(after.data,before.data);images+=2;
 await file(c.archive);
 const z=spawnSync('python3',['-c',"import sys,json,zipfile,base64\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert z.testzip() is None\n m=json.loads(z.read('sequence.json'))\n assert z.namelist()==['sequence.json','README.txt']+[f['fileName'] for f in m['frames']]\n print(json.dumps({'metadata':m,'images':[base64.b64encode(z.read(f['fileName'])).decode() for f in m['frames']]}))",join(out,c.archive.file)],{encoding:'utf8',maxBuffer:32*1024*1024});assert.equal(z.status,0,z.stderr);
 const received=JSON.parse(z.stdout);assert.deepEqual(received.metadata,c.manifest);assert.equal(received.images.length,2);assert.deepEqual(c.actualCaptureTimes.map(t=>Math.round(t*120)),[120,150]);
 const frames=received.images.map(v=>{const png=utilsBundle.PNG.sync.read(Buffer.from(v,'base64'));assert.deepEqual([png.width,png.height],[before.width,before.height]);return sha256(png.data);});assert.notEqual(frames[0],frames[1]);images+=2;
 for(const payload of c.before.payloads){
  const raw=gunzipSync(await file(payload.gzip));assert.equal(sha256(raw),payload.sha256);assert.equal(payload.sha256,c.before.fields[payload.key]);assert.deepEqual(payload.grid,[...p.grid]);assert.equal(payload.format,'r32float');assert.equal(raw.length,payload.levels.reduce((n,l)=>n+l.bytes,0));let offset=0;
  for(const l of payload.levels){for(let z=0;z<l.grid[2];z++)for(let y=0;y<l.grid[1];y++)for(let x=0;x<l.grid[0];x++)assert(Number.isFinite(raw.readFloatLE(offset+(z*l.grid[1]+y)*l.bytesPerRow+x*4)));offset+=l.bytes;}
 }
 const original=resolve(c.nativeReceipt.path),nativeBytes=await readFile(join(original,'report.json')),native=JSON.parse(nativeBytes),json=await readFile(join(original,'flame-lab.config.json')),bundle=await readFile(join(original,'scene.flame-scene'));
 assert.equal(sha256(nativeBytes),c.nativeReceipt.reportSha256);assert.equal(sha256(json),c.nativeReceipt.jsonSha256);assert.equal(sha256(bundle),c.nativeReceipt.bundleSha256);assert.equal(native.buildId,build);assert.equal(native.result,'PASS');assert.equal(native.quality,c.quality);assert.deepEqual(JSON.parse(json),c.sourceDocument);
 const initial=await decodeSceneConfiguration(new Blob([json]),new Blob([bundle]),c.before.cpu.controls),exported=await decodeSceneConfiguration(new Blob([c.configuration.json]),new Blob([await file(c.configuration.bundle)]),c.before.cpu.controls);
 assert.equal(initial.configuration.look.sceneLights,false);assert.equal(exported.configuration.look.sceneLights,true);assert.deepEqual({...exported.configuration.look,sceneLights:false},initial.configuration.look);assert.deepEqual(exported.snapshot.document,c.configuration.document);assert.equal(exported.snapshot.document.simulationTime,0);assert.equal(exported.snapshot.document.controls.paused,true);assert.equal(exported.snapshot.fields,undefined);
 assert.deepEqual(exported.snapshot.document.emitters.map(v=>v.settings),initial.snapshot.document.emitters.map(v=>v.settings));assert.deepEqual(exported.snapshot.document.controls.flowForces,initial.snapshot.document.controls.flowForces);assert.deepEqual(exported.snapshot.assets.map(v=>v.id),initial.snapshot.assets.map(v=>v.id));
 for(let i=0;i<initial.snapshot.assets.length;i++){const x=initial.snapshot.assets[i].files,y=exported.snapshot.assets[i].files;assert.equal(x.length,y.length);for(let j=0;j<x.length;j++){assert.equal(x[j].name,y[j].name);assert.equal(sha256(new Uint8Array(await x[j].arrayBuffer())),sha256(new Uint8Array(await y[j].arrayBuffer())));}}
 rows.push({quality:c.quality,kind:c.kind,hot,rollbackPixelsExact:true,cacheRestorations:7,sequenceFrames:2,continuationSteps:12,configurationCacheEnabled:true});
}
for(const quality of qualities)assert(rows.some(c=>c.quality===quality&&c.hot),'No nonzero cache response in '+quality);
const mutations=[v=>v.status='fail',v=>v.errors.push('GPU error'),v=>v.sourceBefore.runtime.value='0'.repeat(64),v=>v.cases.pop(),v=>v.cleanup[0].cacheDisposed=false,v=>v.scope.performance=true,v=>v.cases[0].cache=false,v=>v.cases[0].simulationReadCallsDuringBake=1,v=>v.cases[0].cacheProof.restorations[0].after.ready=0,v=>v.cases[0].futureDirect.fields.dyeA='0'.repeat(64)];
for(const mutate of mutations){const copy=structuredClone(r);mutate(copy);assert.throws(()=>validateMetadata(copy));}
assert.equal(sha256(await readFile(new URL(import.meta.url))),self);
const review={method:'independent-alpha-cache-export-files-review-v1',status:'pass',readerSha256:self,reportSha256:sha256(reportBytes),runtimeSourceSha256:runtime,cases:rows.length,profiles:qualities.length,rawCacheFiles,images,fieldPairs,corruptionGuards:mutations.length,rows,scope:r.scope};
await writeFile(join(out,'review.json'),JSON.stringify(review,null,2)+'\n');console.log('[cache-export-review] PASS',JSON.stringify({cases:rows.length,rawCacheFiles,images,fieldPairs,corruptionGuards:mutations.length}));
