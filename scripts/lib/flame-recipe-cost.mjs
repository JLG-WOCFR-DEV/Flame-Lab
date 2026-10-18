import assert from 'node:assert/strict';
export const RECIPE_COST_LIMITS=Object.freeze({method:'guided-fixed-substeps-whole-volume-frame-cost-v3',rounds:5,framesPerWindow:121,
 safeMinFps:55,safeMaxP95Ms:20,maxQueueRatio:1.1});
export function evaluateRecipeCost(b){
 assert.equal(b.method,RECIPE_COST_LIMITS.method);assert.equal(b.markersDisposed,true);assert.equal(b.pooledTimingUsed,false);
 assert.equal(b.perFrameReadback,false);assert.deepEqual(b.memoryBefore,b.memoryAfter);assert.equal(b.samples.length,15);
 assert.equal(new Set(b.samples.flatMap(s=>s.frames.map(f=>f.frameId))).size,1815);
 assert.equal(b.raySteps,b.quality==='safe'?40:56);assert.equal(b.renderScale,b.quality==='safe'?.42:.7);
 assert.deepEqual(b.grid,b.quality==='safe'?[64,64,128]:[80,80,160]);
 assert.equal(b.simulation.startTime,3);assert.equal(b.simulation.substepsPerFrame,2);
 assert.equal(b.fieldsAfter.dye.invalid,0);assert.equal(b.fieldsAfter.life.invalid,0);
 const modes=['off','smoke-tail','gentle'];
 const percentile=(a,q)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*q)-1];
 for(let round=0;round<5;round++)assert.deepEqual(b.samples.slice(round*3,round*3+3).map(s=>[s.round,s.mode]),(round%2?[...modes].reverse():modes).map(m=>[round,m]));
 const records=modes.map(mode=>{
  const windows=b.samples.filter(s=>s.mode===mode);const queueMeans=[],intervals=[];
  for(const w of windows){
   assert.equal(w.frames.length,121);assert.equal(w.renders,121);
   assert(Math.abs(w.stateAfter.simulationTime-(3+121/60))<1e-9);
   assert.deepEqual(w.stateAfter.errors,[]);assert.equal(w.stateAfter.dye.invalid,0);assert(w.stateAfter.dye.sum>0);assert.equal(w.stateAfter.life.invalid,0);
   if(b.kind==='piece')assert.equal(w.stateAfter.collisionStatus,'ready');
   if(mode==='off')assert.equal(w.stateAfter.life.max,0);
   assert(w.image.width===1280&&w.image.height===640);assert.match(w.image.sha256,/^[a-f0-9]{64}$/);assert(w.image.nonblackFraction>.01);
   w.frames.forEach((f,i)=>{
    assert(f.renderCalls>=3);const [start,end]=f.queueMarkersNs.map(BigInt);assert(start>0n&&end>start);
    assert(Math.abs(f.gpuMs-Number(end-start)/1e6)<1e-9);assert(Number.isFinite(f.frameStartedMs));
    if(i){const dt=f.frameStartedMs-w.frames[i-1].frameStartedMs;assert(dt>0);intervals.push(dt);}
   });
   const mean=w.frames.reduce((sum,f)=>sum+f.gpuMs,0)/121;assert(Math.abs(w.gpuMeanMs-mean)<1e-9);queueMeans.push(mean);
  }
  return {mode,windowCount:5,measuredIntervals:intervals.length,queueMedianMs:percentile(queueMeans,.5),
   fps:1000/(intervals.reduce((a,b)=>a+b,0)/intervals.length),frameP95Ms:percentile(intervals,.95),
   simulatedRate:1000/(intervals.reduce((a,b)=>a+b,0)/intervals.length)/60};
 });
 for(const r of records){r.queueRatio=r.queueMedianMs/records[0].queueMedianMs;r.status=r.queueRatio<=1.1&&(b.quality!=='safe'||(r.fps>=55&&r.frameP95Ms<=20))?'pass':'no-go';}
 return {records,defaultPromotion:false,scope:b.scope};
}
