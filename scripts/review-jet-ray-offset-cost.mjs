import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {sha256} from './build-provenance/identity.mjs';
const root=resolve(process.argv[2]),data=await readFile(join(root,'report.json')),report=JSON.parse(data),modes=['current','centered-040','centered-020','midpoint'];
assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.equal(report.sourceBefore.value,report.sourceAfter.value);
const review={method:'jet-offset-independent-queue-cost-review-v1',reportSha256:sha256(data),timing:'Same-queue timestamp span includes submission gaps and two fixed simulation substeps; no pure GPU time, native app FPS or SLA claim.',cases:[]};
for(const c of report.cases){assert.equal(c.method,'jet-ray-offset-fixed-substeps-whole-frame-cost-v1');assert.equal(c.markersDisposed,true);assert.equal(c.pooledTimingUsed,false);assert.equal(c.perFrameReadback,false);assert.deepEqual(c.memoryBefore,c.memoryAfter);assert.equal(c.samples.length,12);
 const frameIds=new Set();const state=c.samples[0].stateAfter;
 for(let round=0;round<3;round++)assert.deepEqual(c.samples.slice(round*4,round*4+4).map(s=>[s.round,s.mode]),(round%2?[...modes].reverse():modes).map(mode=>[round,mode]));
 for(const s of c.samples){assert.equal(s.renders,30);assert.equal(s.frames.length,30);assert.equal(s.stateAfter.simulationTime,state.simulationTime);assert.deepEqual(s.stateAfter.fieldHashes,state.fieldHashes);assert.deepEqual(s.stateAfter.errors,[]);
  for(const f of s.frames){assert(Number.isInteger(f.frameId));assert(!frameIds.has(f.frameId));frameIds.add(f.frameId);assert(f.renderCalls>=3);const [b,e]=f.queueMarkersNs.map(BigInt);assert(e>b&&b>0n);assert.equal(f.gpuMs,Number(e-b)/1e6);}
  assert.equal(s.gpuMeanMs,s.frames.reduce((a,f)=>a+f.gpuMs,0)/30);
 }
 assert.equal(frameIds.size,360);const summaries=modes.map(mode=>{const values=c.samples.filter(s=>s.mode===mode).map(s=>s.gpuMeanMs).sort((a,b)=>a-b);return {mode,windowMeansMs:values,medianMs:values[1],minMs:values[0],maxMs:values[2]};});for(const s of summaries)s.ratioToCurrent=s.medianMs/summaries[0].medianMs;
 review.cases.push({quality:c.quality,grid:c.grid,raySteps:c.raySteps,renderScale:c.renderScale,measuredFrames:frameIds.size,allModesAndRoundsFieldsExact:true,memoryStable:true,modes:summaries});
}
await writeFile(join(root,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify(review.cases,null,2));
