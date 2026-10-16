import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {sha256} from './build-provenance/identity.mjs';
const root=resolve(process.argv[2]),data=await readFile(join(root,'report.json')),report=JSON.parse(data),modes=report.costModes||['current','bilateral-light','gaussian-light','gaussian-medium','samples','samples-gaussian'];
assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.equal(report.sourceBefore.value,report.sourceAfter.value);
const review={method:'jet-quality-independent-prewarmed-cost-review-v2',reportSha256:sha256(data),timing:'Same-queue timestamp span includes submission gaps and two fixed simulation substeps; no pure GPU time, native app FPS or SLA claim.',cases:[]};
for(const c of report.cases){assert.equal(c.method,'jet-steps-filter-prewarmed-fixed-substeps-whole-frame-cost-v2');assert.equal(c.markersDisposed,true);assert.equal(c.pooledTimingUsed,false);assert.equal(c.perFrameReadback,false);assert.deepEqual(c.memoryBefore,c.memoryAfter);assert.equal(c.samples.length,3*modes.length);assert.equal(c.preparationFrames.length,4*modes.length);const warmedIds=new Set();for(const p of c.preparationFrames){assert.equal(p.frames.length,8);assert(Math.abs(p.simulationTime-3)<1e-12);for(const f of p.frames){assert(f.renderCalls>=3);assert(!warmedIds.has(f.frameId));warmedIds.add(f.frameId);}}
 const frameIds=new Set();const state=c.samples[0].stateAfter;
 for(let round=0;round<3;round++)assert.deepEqual(c.samples.slice(round*modes.length,(round+1)*modes.length).map(s=>[s.round,s.mode]),(round%2?[...modes].reverse():modes).map(mode=>[round,mode]));
 for(const s of c.samples){assert.equal(s.renders,30);assert.equal(s.frames.length,30);assert.equal(s.stateAfter.simulationTime,state.simulationTime);assert.deepEqual(s.stateAfter.fieldHashes,state.fieldHashes);assert.deepEqual(s.stateAfter.errors,[]);const controls=s.stateAfter.controls,baselineRaySteps=c.quality==='safe'?40:56;assert.equal(controls.compositeMode,'transmittance');assert.equal(controls.renderScale,c.renderScale);assert.equal(controls.raySteps,s.mode.startsWith('samples')?(c.quality==='safe'?56:80):baselineRaySteps);
  for(const f of s.frames){assert(Number.isInteger(f.frameId));assert(!frameIds.has(f.frameId));frameIds.add(f.frameId);assert(!warmedIds.has(f.frameId));assert(f.renderCalls>=3);const [b,e]=f.queueMarkersNs.map(BigInt);assert(e>b&&b>0n);assert.equal(f.gpuMs,Number(e-b)/1e6);}
  assert.equal(s.gpuMeanMs,s.frames.reduce((a,f)=>a+f.gpuMs,0)/30);
 }
 assert.equal(frameIds.size,90*modes.length);const summaries=modes.map(mode=>{const values=c.samples.filter(s=>s.mode===mode).map(s=>s.gpuMeanMs).sort((a,b)=>a-b);return {mode,windowMeansMs:values,medianMs:values[1],minMs:values[0],maxMs:values[2]};});for(const s of summaries)s.ratioToCurrent=s.medianMs/summaries[0].medianMs;
 review.cases.push({quality:c.quality,grid:c.grid,baselineRaySteps:c.quality==='safe'?40:56,reportedFinalVariantRaySteps:c.raySteps,renderScale:c.renderScale,measuredFrames:frameIds.size,graphPrewarmFrames:warmedIds.size,allModesAndRoundsFieldsExact:true,memoryStable:true,modes:summaries});
}
await writeFile(join(root,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify(review.cases,null,2));
