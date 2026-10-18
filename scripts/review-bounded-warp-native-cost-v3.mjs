import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {sha256,assertRendererBuildIdentity} from './build-provenance/identity.mjs';
const folder=process.argv[2],base='artifacts/bounded-warp-native-cost-2026-10-14',bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes),active=JSON.parse(await readFile(base+'/operations/active-prototype.json'));
assert.equal(r.status,'pass-receipts');assert.deepEqual(r.errors,[]);assert.equal(r.method,'native-four-cell-render-warp-matched-three-second-whole-frame-cost-v1');
assert.equal(r.buildId,active.identity.buildId);assert.equal(r.sourceSha256,active.after.value);assert.equal(r.outputsSha256,active.outputsSha256);
assert.equal(r.phasePreparation,'uniform-speed-0.2-compensated-turbulence-one-substep-approach-v3');assert.equal(r.scope.compensatedTurbulenceDuringPreparation,true);
assert.equal(r.rounds,2);assert.equal(r.seconds,10);assert.equal(r.scope.recordingVideo,false);assert.equal(r.scope.recorderDrawerClosed,true);assert.equal(r.scope.perFrameVolumeReadback,false);
assert.equal(r.scope.sameSevenCanonicalInitialFieldsRequired,true);assert.equal(r.scope.sameWholeGpuInitialStateQualified,false);
const snap=JSON.parse(await readFile(active.snapshot.path)),prior=dirname(dirname(active.snapshot.path));
for(const p of r.protocol){const f=snap.files.find(x=>x.path===p.path);assert.equal(sha256(await readFile(f?join(prior,'prototype-r3-snapshot',p.path):p.path)),p.sha256);}
const expected=[];for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true]){
 if(r.pilot&&!(recipe==='animated-jet'&&scheme==='maccormack'&&f1))continue;expected.push({quality,recipe,scheme,f1,id:[quality,recipe,scheme,f1?'life':'off'].join('-')});
}
assert.deepEqual(r.cases.map(c=>c.id),expected.map(c=>c.id));
const close=(a,b)=>assert(Math.abs(a-b)<1e-7*Math.max(1,Math.abs(b)));
const summary=values=>{const v=[...values].sort((a,b)=>a-b),q=p=>{const i=(v.length-1)*p,a=Math.floor(i),b=Math.ceil(i);return v[a]+(v[b]-v[a])*(i-a);};return{mean:v.reduce((a,b)=>a+b,0)/v.length,p50:q(.5),p95:q(.95),p99:q(.99),max:v.at(-1)};};
const fields=['velocityA','velocityB','dyeA','dyeB','flameA','flameB','flameSource'];let windows=0,intervals=0,traceRows=0,fieldReceipts=0,initialFieldPairs=0,finiteValues=0,warmPairMetadata=0;const cells=[];
for(const [i,c]of r.cases.entries()){
 for(const k of ['id','quality','recipe','scheme','f1'])assert.equal(c[k],expected[i][k]);
 assert.equal(c.status,'pass-receipts');assert.deepEqual(c.errors,[]);assert.deepEqual(JSON.parse(await readFile(join(folder,c.id,'report.json'))),c);
 assertRendererBuildIdentity(active.identity,c.rendererIdentity);assertRendererBuildIdentity(active.identity,c.attestation.renderer);assert.equal(c.attestation.outputsSha256,active.outputsSha256);
 const grid=c.quality==='safe'?[64,64,128]:[80,80,160],voxels=grid.reduce((a,b)=>a*b,1),raySteps=c.quality==='safe'?40:56,renderScale=c.quality==='safe'?.42:.7;
 const probe=(p,bounded)=>{assert.equal(p.schemaVersion,3);assert.equal(p.ready,true);assert.equal(p.enabled,bounded);assert.equal(p.selectedSamplerInstalled,true);assert.equal(p.otherNodesPreserved,true);assert.equal(p.legacySamplerRestored,!bounded);assert.equal(p.legacyCacheKeyRestored,!bounded);assert.equal(p.snapshotBusy,false);assert.equal(p.activeReadbackBuffers,0);assert.deepEqual(p.grid,grid);};
 assert.deepEqual(c.shape,{canvas:[879,779,879,779],dpr:1,drawerHidden:true,drawerOpen:'false'});assert.deepEqual(c.cameraBefore,c.cameraAfter);
 assert.deepEqual(c.warm.map(w=>w.enabled),[false,true,false]);for(const w of c.warm){probe(w.state,w.enabled);assert.equal(w.pair.pixels.identical,true);warmPairMetadata++;}
 assert.equal(c.windows.length,6);const sessions=new Set(),baseHashes=c.windows[0].before.initialFields.fields,checks=[],brackets=[];
 for(let round=0;round<2;round++){
  const rows=c.windows.filter(w=>w.round===round);assert.deepEqual(rows.map(w=>w.mode),['original-open','bounded','original-close']);
  for(const [j,w]of rows.entries()){
   assert.deepEqual(JSON.parse(await readFile(join(folder,c.id,round+'-'+w.mode+'.json'))),w);assert.equal(w.bounded,w.mode==='bounded');
   const b=w.before,receipt=b.initialFields;probe(b.selected,w.bounded);probe(w.start.probe,w.bounded);probe(b.prepared.paused,false);
   assert.equal(b.prepared.paused.paused,true);assert(Math.abs(receipt.simulatedSeconds-3)<1e-8);assert(Math.abs(w.start.probe.simulatedSeconds-3)<1e-8);
   assert.equal(receipt.method,'seven-canonical-fields-normalized-float32-sha256-v1');assert.deepEqual(receipt.grid,grid);assert.deepEqual(Object.keys(receipt.fields),fields);
   assert.equal(receipt.finiteValues,19*voxels);assert.equal(receipt.destroyedReadbackBuffers,7);assert.deepEqual(receipt.fields,baseHashes);
   for(const hash of Object.values(receipt.fields))assert.match(hash,/^[a-f0-9]{64}$/);fieldReceipts+=7;finiteValues+=receipt.finiteValues;if(w!==c.windows[0])initialFieldPairs+=7;
   assert.deepEqual(b.shape,c.shape);assert.deepEqual(w.start.shape,c.shape);assert.deepEqual(w.observation.dimensionChanges,[]);assert.deepEqual(w.observation.finalShape,c.shape);
   assert.deepEqual(b.prepared.document.controls,{...c.source.controls,paused:true,simulationSpeed:1,emissionEnabled:true,advectionScheme:c.scheme,emissionReconstruction:false});
   const t=b.prepared.turbulenceCompensation;assert.equal(t.simulationSpeed,.2);assert.equal(t.originalTurbulence,c.source.controls.turbulence);close(t.scaledTurbulence,t.originalTurbulence*Math.sqrt(.2));assert.equal(t.effectiveFloat32,t.targetFloat32);assert.equal(t.effectiveFloat32,Math.fround(t.originalTurbulence));
   assert.deepEqual(b.prepared.preparationDocument.controls,{...c.source.controls,paused:true,simulationSpeed:.2,turbulence:t.scaledTurbulence,emissionEnabled:true,advectionScheme:c.scheme,emissionReconstruction:false});
   assert(Math.abs(b.prepared.preparationDocument.simulationTime-3)<1e-8);assert.equal(b.prepared.slowStart.simulatedSeconds,0);
   const f=w.session.frameIntervals,v=f.intervalsMs,m=summary(v);
   assert(!sessions.has(w.session.startedAt));sessions.add(w.session.startedAt);assert.equal(f.method,'exact-raf-intervals-v1');assert.equal(f.completeness,'complete');assert.equal(f.exactGateEligible,true);
   assert.equal(f.overflowCount,0);assert.equal(f.recordedCount,v.length);assert(v.length>=80);assert.deepEqual(f.backends,['volume3d']);assert(f.gaps.every(g=>['first-sample-skipped','session-stop'].includes(g.reason)));
   assert.equal(w.session.droppedSampleCount,0);assert(w.session.durationMs>=9500);assert(Math.abs(w.session.durationMs-w.observation.durationMs)<150);
   for(const k of ['intervalsMs','frameCpuMs','simulationCpuMs','renderCpuMs']){assert.equal(f[k].length,v.length);assert(f[k].every(n=>Number.isFinite(n)&&n>=0));}
   assert(v.every(n=>n>0));assert.equal(w.independent.intervals,v.length);for(const k of ['mean','p50','p95','p99','max']){close(w.independent[k],m[k]);close(f.statistics.intervalMs[k],m[k]);}
   let lastWall=-1,lastSim=3;assert(w.observation.trace.length>=80);
   for(const p of w.observation.trace){probe(p.probe,w.bounded);assert(p.wallSeconds>=lastWall);assert(p.probe.simulatedSeconds>=lastSim-1e-9);assert.equal(p.visibility,'visible');assert.equal(p.deviceLost,false);assert.equal(p.opticsActive,c.f1);lastWall=p.wallSeconds;lastSim=p.probe.simulatedSeconds;}
   probe(w.observation.endProbe,w.bounded);probe(w.after.probe,w.bounded);assert.equal(w.after.health.deviceLost,false);assert.equal(w.after.health.adapter.isFallback,false);assert.equal(w.after.probe.paused,true);
   assert.equal(w.after.optics.active,c.f1);assert.equal(w.after.optics.options.enabled,c.f1);
   const advance=w.observation.endProbe.simulatedSeconds-w.start.probe.simulatedSeconds;
   close(w.independent.simulationAdvance,advance);close(w.independent.simulationPerWallSecond,advance/(w.observation.durationMs/1000));
   assert.equal(w.independent.executedSubsteps,Math.round(advance*120));assert(Math.abs(advance*120-w.independent.executedSubsteps)<1e-6);
   for(const p of w.session.samples){assert.equal(p.backend,'volume3d');assert.equal(p.quality,c.quality);assert.equal(p.raySteps,raySteps);assert.equal(p.effectiveRaySteps,raySteps);close(p.renderScale,renderScale);close(p.effectiveRenderScale,renderScale);}
   checks.push({round,mode:w.mode,intervals:v.length,...m,simulationPerWallSecond:w.independent.simulationPerWallSecond,executedSubsteps:w.independent.executedSubsteps,
    safeBudgetPass:c.quality==='safe'?1000/m.p50>=55&&m.p95<=20:null});windows++;intervals+=v.length;traceRows+=w.observation.trace.length;
  }
  const [a,b,z]=rows.map(w=>w.independent);brackets.push({round,meanIntervalRatio:b.mean/((a.mean+z.mean)/2),p95Ratio:b.p95/((a.p95+z.p95)/2),simulationRateRatio:b.simulationPerWallSecond/((a.simulationPerWallSecond+z.simulationPerWallSecond)/2)});
 }
 probe(c.finalProbe,false);assert.equal(c.finalProbe.paused,true);
 cells.push({...expected[i],brackets,checks,safeBudgetPass:c.quality==='safe'?checks.every(x=>x.safeBudgetPass):null});
}
const review={method:'received-native-four-cell-warp-matched-phase-whole-frame-cost-review-v1',status:'pass-measured-no-promotion',pilot:r.pilot,buildId:r.buildId,sourceSha256:r.sourceSha256,outputsSha256:r.outputsSha256,
 reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),counts:{cohorts:cells.length,windows,intervals,traceRows,fieldReceipts,initialFieldPairs,normalizedFiniteValuesRead:finiteValues,warmPairMetadata},cells,
 scope:{...r.scope,costMeasured:true,generalPerformanceBaseline:false,causalIsolatedOptionCost:false,normalSpeedVisualApproval:false,rawGpuPayloadsRetained:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,cells:cells.map(c=>({id:c.id,brackets:c.brackets,safeBudgetPass:c.safeBudgetPass}))}));
