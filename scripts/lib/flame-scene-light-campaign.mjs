import assert from 'node:assert/strict';
export const SCENE_LIGHT_COST_GATE=Object.freeze({medianRatioMax:1.10,pairRatioMax:1.10,coefficientOfVariationMax:.20,safeFpsMin:55,safeFrameP95MaxMs:20});
const near=(a,b,t=2e-5)=>assert(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),`${a} differs from ${b}`);
function response(d){const input=d.responseInputs;assert.equal(input.sampleCount,32768);assert(input.worldVolume>0&&Number.isFinite(input.worldVolume));assert(input.strength>=0&&Number.isFinite(input.strength));assert(input.gain>=0&&input.gain<=10);assert(input.blend>=0&&input.blend<=1);assert.equal(input.previous.length,32);
 const sums=Array.from({length:8},()=>[0,0,0,0]);assert.equal(d.partials.length,16384);assert.equal(d.result.length,32);
 for(let slot=0;slot<8;slot++)for(let b=0;b<512;b++)for(let k=0;k<4;k++){const v=d.partials[(slot*512+b)*4+k];assert(Number.isFinite(v)&&v>=0);if(k===3)assert(Number.isInteger(v)&&v<=64);sums[slot][k]+=v}
 let maxRelativeError=0;
 for(let slot=0;slot<8;slot++){const flux=sums[slot].slice(0,3).map(v=>v*input.worldVolume/32768),luma=flux.reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0),brightness=-Math.expm1(-Math.min(80,luma*input.gain));
  for(let k=0;k<4;k++){const expected=k===3?Math.min(65504,luma):Math.max(0,Math.min(65504,input.previous[slot*4+k]*(1-input.blend)+flux[k]/Math.max(1e-8,luma)*input.strength*brightness*input.blend));const gpu=d.result[slot*4+k];assert(Number.isFinite(gpu)&&gpu>=0&&gpu<=65504);near(gpu,expected);maxRelativeError=Math.max(maxRelativeError,Math.abs(gpu-expected)/Math.max(1,Math.abs(expected)))}
 }
 assert.equal(d.status.ownedBytes,65792);assert.deepEqual(d.status.sampleGrid,[32,32,32]);assert.equal(d.status.perFrameReadback,false);return {sums,maxRelativeError};}
export function evaluateSceneLightCampaign(r){
 assert.equal(r.method,'scene-light-explicit-browser-campaign-v1');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,r.sourceAfter.value);assert.equal(r.environment.capabilities.adapterIsFallback,false);assert.equal(r.interpretation.perFrameReadback,false);assert.equal(r.interpretation.defaultEnabled,false);assert.equal(r.interpretation.windowsNvidiaGateSatisfied,false);
 const phases=['one','octants','tie','history','source-cut-hot-field','infinity','nan','zero-gain'];assert.deepEqual(r.synthetic.records.map(d=>d.phase),phases);
 let maxRelativeError=0;
 for(const d of r.synthetic.records){const v=response(d);maxRelativeError=Math.max(maxRelativeError,v.maxRelativeError);assert.equal(v.sums.reduce((s,v)=>s+v[3],0),32768);
  if(d.phase==='octants')assert(v.sums.every(s=>s[3]===4096));if(['one','tie'].includes(d.phase))assert.deepEqual(v.sums[0],[65536,32768,16384,32768]);
  if(['infinity','nan'].includes(d.phase))assert(d.result.every(v=>v===0));if(d.phase==='zero-gain')assert(d.result.every((v,i)=>i%4===3||v===0));
 }
 for(const key of ['cameraHold','cadence','domainInvalidated','restoreInvalidated','resetInvalidated','removedSlotZero','rollback','lateDisableWins','defaultUnallocated'])assert.equal(r.synthetic[key],true);
 response(r.synthetic.domainProbe);
 assert.deepEqual(r.lateDispose,{rejected:true,released:true,disposed:true});assert.equal(r.scenes.length,10);
 const expected=new Set(['safe','balanced'].flatMap(q=>['torch','jet','nappe','bois','piece'].map(k=>q+':'+k)));
 for(const s of r.scenes){assert(expected.delete(s.quality+':'+s.kind),'Missing/duplicate scene');assert.deepEqual(s.records.map(d=>d.phase),['off-before','on','off-after']);const [before,on,after]=s.records;assert.deepEqual(before.fields,on.fields);assert.deepEqual(before.fields,after.fields);assert.equal(before.image.sha256,after.image.sha256);assert.equal(before.status.enabled,false);assert.equal(on.status.enabled,true);assert.equal(after.status.enabled,false);
  assert.deepEqual(on.activationWarnings,[],'New scene-light activation warning');const v=response({...on.cache,responseInputs:on.responseInputs});maxRelativeError=Math.max(maxRelativeError,v.maxRelativeError);
  assert.equal(v.sums.reduce((s,v)=>s+v[3],0),s.kind==='jet'?0:32768);
  if(s.kind!=='jet'){assert(on.cache.result.some((v,i)=>i%4<3&&v>0));assert(s.dynamic?.cameraHold&&s.dynamic.sourceCutKeptHotField&&s.dynamic.resetCleared);assert.deepEqual(s.dynamic.fieldsBefore,s.dynamic.fieldsAfter);assert(s.dynamic.cold.result.every(v=>v===0));}
  else assert(on.cache.result.every(v=>v===0));
 }
 assert.equal(expected.size,0);assert.equal(r.cleanup.length,11);for(const c of r.cleanup){assert(c.disposed);assert(c.cache.disposed);assert.equal(c.cache.ready,false)}
 return {status:'pass',maxRelativeError,numericalOnly:true,visualPromotion:false,jetWithoutEmitterUnsupported:true};
}
function quantile(values,q){const s=values.toSorted((a,b)=>a-b);return s[Math.floor((s.length-1)*q)]}
export function evaluateSceneLightCost(bench,quality){assert.equal(bench.method,'scene-light-fixed-step-renderer-queue-bracket-v4');assert(bench.markersDisposed&&bench.cacheUpdatesInsideQueueSpan&&bench.heldSimulationFields);assert.equal(bench.pooledTimingUsed,false);assert.equal(bench.perFrameReadback,false);assert.equal(bench.samples.length,10);assert.deepEqual(bench.memoryBefore,bench.memoryAfter);assert.equal(bench.fixedClockStep,2/120);assert.equal(bench.maxFramesPerSegment,60);assert.equal(bench.computeQueriesResolvedAtWindowEnd,true);assert(Number.isFinite(bench.clockStart));
 const byMode={off:[],on:[]},frameIds=new Set();
 for(let round=0;round<5;round++)assert.deepEqual(bench.samples.slice(round*2,round*2+2).map(s=>[s.round,s.mode]),(round%2?['on','off']:['off','on']).map(mode=>[round,mode]));
 for(const s of bench.samples){assert.equal(s.renders,121);assert.equal(s.frames.length,121);assert.equal(s.stateAfter.cacheDispatches,s.mode==='on'?242:0);assert.equal(s.stateAfter.frames,121);near(s.stateAfter.simulationTime,bench.clockStart+121*2/120,1e-9);assert.equal(s.stateAfter.computeQueries.beforeResolve,s.mode==='on'?244:0);assert(s.stateAfter.computeQueries.max>=244);assert.equal(s.stateAfter.computeQueries.afterResolve,0);
  for(const f of s.frames){assert(!frameIds.has(f.frameId));frameIds.add(f.frameId);assert(f.renderCalls>=3);const [a,b]=f.queueMarkersNs.map(BigInt);assert(b>a&&a>0n);near(f.gpuMs,Number(b-a)/1e6,1e-9)}
  const mean=s.frames.reduce((sum,f)=>sum+f.gpuMs,0)/121;near(s.gpuMeanMs,mean,1e-9);byMode[s.mode].push(mean);
 }
 const cv=values=>{const mean=values.reduce((s,v)=>s+v,0)/values.length;return Math.sqrt(values.reduce((s,v)=>s+(v-mean)**2,0)/values.length)/mean};
 const medianRatio=quantile(byMode.on,.5)/quantile(byMode.off,.5),pairRatios=byMode.on.map((v,i)=>v/byMode.off[i]);
 const coefficients={off:cv(byMode.off),on:cv(byMode.on)};
 const raf=bench.samples.filter(s=>s.mode==='on').flatMap(s=>s.frames.slice(1).map((f,i)=>f.frameStartedMs-s.frames[i].frameStartedMs));const frameP95Ms=quantile(raf,.95),fps=1000/quantile(raf,.5);
 const admissible=medianRatio<=SCENE_LIGHT_COST_GATE.medianRatioMax&&pairRatios.every(v=>v<=SCENE_LIGHT_COST_GATE.pairRatioMax)&&Object.values(coefficients).every(v=>v<=SCENE_LIGHT_COST_GATE.coefficientOfVariationMax)&&(quality!=='safe'||fps>=SCENE_LIGHT_COST_GATE.safeFpsMin&&frameP95Ms<=SCENE_LIGHT_COST_GATE.safeFrameP95MaxMs);
 return {status:admissible?'admissible':'no-go',medianRatio,pairRatios,coefficients,fps,frameP95Ms,gate:SCENE_LIGHT_COST_GATE,appFpsCertified:false};}
