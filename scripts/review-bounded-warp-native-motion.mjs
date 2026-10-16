import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256, assertRendererBuildIdentity } from './build-provenance/identity.mjs';
const folder=process.argv[2],base='artifacts/bounded-warp-native-motion-2026-10-14',bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes);
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);
const active=JSON.parse(await readFile(base+'/operations/active-prototype.json')),prior='artifacts/bounded-warp-native-2026-10-14',snap=JSON.parse(await readFile(prior+'/operations/prototype-r3-snapshot.json'));
assert.equal(r.sourceSha256,active.after.value);assert.equal(r.buildId,active.identity.buildId);assert.equal(r.outputsSha256,active.outputsSha256);
for(const p of r.protocol){const f=snap.files.find(f=>f.path===p.path);assert.equal(sha256(await readFile(f?join(prior,'prototype-r3-snapshot',p.path):p.path)),p.sha256);}
const expected=[];for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true])for(const bounded of [false,true]){
 if(r.pilot&&!(quality==='safe'&&recipe==='animated-jet'&&scheme==='maccormack'&&f1))continue;
 expected.push({quality,recipe,scheme,f1,bounded,id:[quality,recipe,scheme,f1?'life':'off',bounded?'bounded':'original'].join('-')});
}
assert.deepEqual(r.cases.map(c=>c.id),expected.map(c=>c.id));let traceRows=0,warmPairMetadata=0;const cases=[];
for(const [i,c]of r.cases.entries()){
 for(const k of ['id','quality','recipe','scheme','f1','bounded'])assert.equal(c[k],expected[i][k]);
 assert.equal(c.status,'pass-receipts');assert.deepEqual(c.errors,[]);assert.deepEqual(JSON.parse(await readFile(join(folder,c.id,'report.json'))),c);
 assertRendererBuildIdentity(active.identity,c.rendererIdentity);assertRendererBuildIdentity(active.identity,c.attestation.renderer);assert.equal(c.attestation.outputsSha256,active.outputsSha256);
 const grid=c.quality==='safe'?[64,64,128]:[80,80,160];
 const probe=(s,bounded)=>{assert.equal(s.schemaVersion,3);assert.equal(s.ready,true);assert.equal(s.enabled,bounded);assert.equal(s.selectedSamplerInstalled,true);assert.equal(s.otherNodesPreserved,true);
  assert.equal(s.legacySamplerRestored,!bounded);assert.equal(s.legacyCacheKeyRestored,!bounded);assert.equal(s.snapshotBusy,false);assert.equal(s.activeReadbackBuffers,0);assert.deepEqual(s.grid,grid);};
 assert.deepEqual(c.shape.canvas,[879,779,879,779]);assert.equal(c.shape.dpr,1);assert.deepEqual(c.cameraBefore,c.cameraAfter);
 assert.deepEqual(c.warm.map(w=>w.enabled),[false,true,false]);for(const w of c.warm){probe(w.state,w.enabled);assert.equal(w.pair.pixels.identical,true);warmPairMetadata++;}
 probe(c.selected,c.bounded);assert.equal(c.selected.simulatedSeconds,0);assert.equal(c.cold.simulationTime,0);
 assert.equal(c.options.model.enabled,c.f1);assert.equal(c.options.optics.enabled,c.f1);assert.equal(c.cold.controls.advectionScheme,c.scheme);
 assert.equal(c.cold.controls.emissionReconstruction,false);assert.equal(c.finalDocument.controls.emissionEnabled,false);assert.equal(c.finalDocument.controls.paused,true);
 assert(c.cutRequested.simulatedSeconds>=6&&c.cutRequested.simulatedSeconds<6.6);assert(c.cutApplied.wallSeconds>=c.cutRequested.wallSeconds);
 assert.deepEqual(c.observation.dimensionChanges,[]);assert(c.observation.trace.length>=80);
 let lastWall=-1,lastSim=-1,sourcePoints=0,cutPoints=0;
 for(const p of c.observation.trace){probe(p.probe,c.bounded);assert(p.wallSeconds>=lastWall);assert(p.probe.simulatedSeconds>=lastSim-1e-9);
  assert.equal(p.deviceLost,false);assert.equal(p.visibility,'visible');
  if(p.probe.simulatedSeconds>.5)assert.equal(p.opticsActive,c.f1);
  if(p.phase==='source'){sourcePoints++;if(p.wallSeconds>.5)assert.equal(p.emissionReported,true);}
  else if(p.phase==='cut'){cutPoints++;if(p.wallSeconds>c.cutApplied.wallSeconds+.5)assert.equal(p.emissionReported,false);}
  else assert.equal(p.phase,'end');
  lastWall=p.wallSeconds;lastSim=p.probe.simulatedSeconds;
 }
 assert(sourcePoints>=10&&cutPoints>=10);traceRows+=c.observation.trace.length;
 probe(c.observation.probeAtEnd,c.bounded);assert(c.observation.probeAtEnd.simulatedSeconds>=c.cutRequested.simulatedSeconds+10);
 assert(c.observation.probeAtEnd.simulatedSeconds<c.cutRequested.simulatedSeconds+10.6);
 probe(c.finalProbe,false);assert(c.finalProbe.simulatedSeconds>=c.observation.probeAtEnd.simulatedSeconds);assert.equal(c.cycles.length,1);
 assert.equal(c.cycles[0].observation.wallSeconds,c.observation.wallSeconds);
 const video=await readFile(join(folder,c.id,c.video.file));assert.equal(video.length,c.video.bytes);assert.equal(sha256(video),c.video.sha256);
 assert.equal(c.video.normalWallSpeed,true);assert.equal(c.video.costEvidence,false);assert.deepEqual(c.video.recordingSize,[1280,900]);
 cases.push({...expected[i],wallSeconds:c.observation.wallSeconds,sourceSimulatedSeconds:c.cutRequested.simulatedSeconds,finalSimulatedSeconds:c.observation.probeAtEnd.simulatedSeconds,
  simulatedPerWallSecond:c.observation.probeAtEnd.simulatedSeconds/c.observation.wallSeconds,traceRows:c.observation.trace.length,videoSha256:c.video.sha256});
}
const review={method:'native-four-cell-render-warp-normal-motion-receipt-review-v1',status:'pass-scoped-native-normal-motion-receipts',pilot:r.pilot,buildId:r.buildId,sourceSha256:r.sourceSha256,outputsSha256:r.outputsSha256,
 reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),counts:{cycles:cases.length,videos:cases.length,traceRows,warmPairMetadata},cases,scope:{...r.scope,lookApproved:false,videoMetadataIndexed:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,cases}));
