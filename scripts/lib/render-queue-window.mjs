import assert from 'node:assert/strict';
/** Guard independent queue spans; pooled Three timestamps are diagnostics only. */
export function summarizeRenderQueueWindow(bench,{method,modes,raySteps=40,renderScale=.42}) {
 assert.equal(bench.method,method);assert.equal(bench.markersDisposed,true);
 assert.equal(bench.pooledTimingUsed,false);assert.equal(bench.perFrameReadback,false);
 assert.equal(bench.raySteps,raySteps);assert.equal(bench.renderScale,renderScale);
 assert.equal(bench.samples.length,10);assert.deepEqual(bench.memoryBefore,bench.memoryAfter);
 assert.equal(new Set(bench.samples.flatMap(s=>s.frames.map(f=>f.frameId))).size,300);
 for(let round=0;round<5;round++)assert.deepEqual(bench.samples.slice(round*2,round*2+2).map(s=>[s.round,s.mode]),
  (round%2?[...modes].reverse():modes).map(mode=>[round,mode]));
 const values=mode=>bench.samples.filter(s=>s.mode===mode).map(s=>{
  assert.equal(s.renders,30);assert.equal(s.frames.length,30);
  for(const frame of s.frames){
   assert(Number.isInteger(frame.frameId)&&frame.frameId>0);assert(frame.renderCalls>=3,'Cached offscreen pass');
   assert.equal(frame.queueMarkersNs.length,2);assert(frame.queueMarkersNs.every(t=>typeof t==='string'&&/^\d+$/.test(t)));
   const [begin,end]=frame.queueMarkersNs.map(BigInt);assert(begin>0n&&end>begin,'Invalid independent queue markers');
   assert(Number.isFinite(frame.gpuMs)&&Math.abs(frame.gpuMs-Number(end-begin)/1e6)<1e-9);
  }
  const mean=s.frames.reduce((sum,f)=>sum+f.gpuMs,0)/30;
  assert(Number.isFinite(s.gpuMeanMs)&&Math.abs(mean-s.gpuMeanMs)<1e-9);
  return mean;
 }).sort((a,b)=>a-b);
 const a=values(modes[0]),b=values(modes[1]);assert.equal(a.length,5);assert.equal(b.length,5);
 return {referenceMedianMs:a[2],candidateMedianMs:b[2],ratio:b[2]/a[2]};
}
