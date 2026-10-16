import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256,fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const folder=process.argv[2],bytes=await readFile(folder+'/report.json'),r=JSON.parse(bytes);
const source='633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,source);assert.equal(r.sourceAfter.value,source);
assert.equal((await fingerprintRuntimeSource(process.cwd())).value,source);for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
const refBytes=await readFile(r.reference.path);assert.equal(sha256(refBytes),r.reference.sha256);const reference=JSON.parse(refBytes);
assert.equal(r.scope.videoRecorded,false);assert.equal(r.scope.exclusiveMachineWorkload,false);
const cohorts=r.mode==='pilot'?[['safe','animated-jet']]:[['safe','torche'],['safe','animated-jet'],['balanced','torche'],['balanced','animated-jet']];
const ids=cohorts.flatMap(([q,recipe])=>[0,1].flatMap(round=>['original-open','mean-camera-reset','original-close'].map(v=>q+'-'+recipe+'-'+round+'-'+v)));
assert.deepEqual(r.cases.map(c=>c.id),ids);assert.equal(r.cleanup.length,ids.length);
const percentile=(values,p)=>{const s=[...values].sort((a,b)=>a-b),i=(s.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return s[lo]+(s[hi]-s[lo])*(i-lo);};
const stats=v=>({count:v.length,mean:v.reduce((a,b)=>a+b,0)/v.length,p50:percentile(v,.5),p95:percentile(v,.95),p99:percentile(v,.99),max:Math.max(...v)});
const near=(a,b,eps=1e-7)=>assert(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=eps,a+' vs '+b);
let intervals=0,traceRows=0,initialReferencePairs=0,safeWindows=0,safeConforming=0;const cases=[];
for(const c of r.cases){
 assert.deepEqual(JSON.parse(await readFile(join(folder,c.id,'report.json'))),c);
 const prior=reference.cases.find(p=>p.quality===c.quality&&p.recipe===c.recipe);assert(prior);
 assert.deepEqual(c.prepared.document,prior.prepared.document);assert.deepEqual(c.prepared.initialFields,prior.result.fieldHashesBefore);
 assert.equal(Object.keys(c.prepared.initialFields).length,7);initialReferencePairs+=7;
 assert.equal(c.prepared.warm.length,64);assert(c.prepared.warm.every((f,i)=>f.calls>=3&&f.seed===202+i&&(!i||f.frame>c.prepared.warm[i-1].frame)));
 const p=c.window,scale=c.quality==='safe'?.42:.7,steps=c.quality==='safe'?40:56,volume=c.quality==='safe'?[369,327]:[615,545];
 assert.equal(p.seconds,10);assert.equal(p.target,null);assert.equal(p.emissionEnabled,true);near(p.before.simulatedSeconds,3);
 for(const e of [c.prepared.endpoint,p.before,p.after]){
  assert.equal(e.deviceLost,false);assert.equal(e.visibility,'visible');assert.equal(e.dpr,1);assert.deepEqual(e.canvas,[879,779,879,779]);
  assert.equal(e.raySteps,steps);assert.equal(e.effectiveRaySteps,steps);assert.equal(e.materialSteps,steps);assert.equal(e.renderScale,scale);assert.equal(e.passScale,scale);assert.equal(e.effectiveRenderScale,scale);
  assert.deepEqual(e.targets,{scene:[879,779],volume});
 }
 assert.deepEqual(p.before.camera,p.after.camera);assert.equal(c.prepared.colorBytesAreNotTotalDriverMemory,true);
 const selected=c.variant==='mean-camera-reset',expectedMode=selected?'mean-camera-reset':'original';
 assert.equal(c.prepared.status.mode,expectedMode);assert.equal(c.prepared.status.outputInstalled,true);assert.equal(c.prepared.status.offsetInstalled,true);
 if(selected){assert.equal(c.prepared.temporalColorTargets.length,3);assert.deepEqual(c.prepared.temporalColorTargets.map(t=>t.name),['input','history-a','history-b']);
  for(const t of c.prepared.temporalColorTargets){assert.equal(t.width,879);assert.equal(t.height,779);assert.equal(t.depth,1);assert.equal(t.format,'rgba16float');assert.equal(t.samples,1);assert.equal(t.mips,1);}
  assert.equal(c.prepared.nominalColorBytes,879*779*8*3);
 }else{assert.deepEqual(c.prepared.temporalColorTargets,[]);assert.equal(c.prepared.nominalColorBytes,0);}
 let priorTime=-1,priorSim=p.before.simulatedSeconds,index=p.before.renderIndex,substeps=0;
 for(const t of p.trace){
  assert(t.wallSeconds>priorTime&&t.simulatedSeconds>=priorSim-1e-9);assert.equal(t.visibility,'visible');assert.deepEqual(t.canvas,[879,779]);assert.deepEqual(t.targets,{scene:[879,779],volume});
  assert.equal(t.effectiveRaySteps,steps);assert.equal(t.materialSteps,steps);assert.equal(t.renderScale,scale);assert.equal(t.effectiveRenderScale,scale);assert.equal(t.passScale,scale);
  assert.equal(t.emissionEnabled,true);assert.equal(t.sampler.mode,expectedMode);assert.equal(t.sampler.outputInstalled,true);assert.equal(t.sampler.offsetInstalled,true);
  assert.equal(t.sampler.automaticResets,0);assert(Number.isInteger(t.substeps)&&t.substeps>=0&&t.substeps<=4);assert(Number.isInteger(t.dispatches)&&t.dispatches>=0);
  for(const k of ['frameCpuMs','simulationCpuMs','renderCpuMs'])assert(Number.isFinite(t[k])&&t[k]>=0);
  if(t.renderIndex!==index){assert.equal((t.renderIndex-index+65536)%65536,1);substeps+=t.substeps;index=t.renderIndex;}
  priorTime=t.wallSeconds;priorSim=t.simulatedSeconds;
 }
 near(p.after.simulatedSeconds-p.before.simulatedSeconds,substeps/120);assert(p.trace.length>=80);traceRows+=p.trace.length;
 const f=p.intervals;assert.equal(f.method,'exact-raf-intervals-v1');assert.equal(f.clock,'performance-now-raf-callback-v1');assert.equal(f.presentationClaim,'raf-callback-interval-not-display-present');
 assert.equal(f.completeness,'complete');assert.equal(f.exactGateEligible,true);assert.equal(f.overflowCount,0);assert.deepEqual(f.backends,['volume3d']);assert(f.durationMs>=9950&&f.durationMs<15000);
 assert.equal(f.intervalsMs.length,f.recordedCount);assert(f.recordedCount>=80);
 for(const k of ['intervalsMs','frameCpuMs','simulationCpuMs','renderCpuMs']){assert.equal(f[k].length,f.recordedCount);assert(f[k].every(v=>Number.isFinite(v)&&(k==='intervalsMs'?v>0:v>=0)));}
 const s=stats(f.intervalsMs);near(s.mean,f.statistics.intervalMs.mean);near(s.p50,f.statistics.intervalMs.p50);near(s.p95,f.statistics.intervalMs.p95);near(s.p99,f.statistics.intervalMs.p99);
 const fpsP50=1000/s.p50,conforming=fpsP50>=55&&s.p95<=20;if(c.quality==='safe'){safeWindows++;if(conforming)safeConforming++;}
 intervals+=f.recordedCount;const duration=p.trace.at(-1).wallSeconds;
 cases.push({id:c.id,quality:c.quality,recipe:c.recipe,round:c.round,variant:c.variant,intervals:s,fpsP50,safeConforming:c.quality==='safe'?conforming:null,
  frameCpu:stats(f.frameCpuMs),simulationCpu:stats(f.simulationCpuMs),renderCpu:stats(f.renderCpuMs),simulatedAdvance:substeps/120,
  simulatedSecondsPerRealSecond:(substeps/120)/duration,droppedSimulationAdvance:p.after.droppedSimulationSeconds-p.before.droppedSimulationSeconds,
  nominalTemporalColorBytes:c.prepared.nominalColorBytes,rendererMemory:c.prepared.rendererMemory,hudSamples:p.hud.length});
}
for(const [i,c]of r.cleanup.entries()){
 assert.equal(c.id,ids[i]);assert.equal(c.engineDisposed,true);assert.equal(c.timestampDrained,true);assert.equal(c.deviceDestroyed,true);
 for(const k of ['outputRestored','offsetRestored','cacheKeyRestored'])assert.equal(c.study[k],true);
 const n=r.cases[i].variant==='mean-camera-reset'?1:0;for(const k of ['temporalNodesDisposed','inputTargetsDisposed','inputMaterialsDisposed'])assert.equal(c.study[k],n);
 assert.equal(c.study.bloomNodesDisposed,n&&r.cases[i].quality==='balanced'?1:0);
}
const contrasts=[];
for(const [quality,recipe]of cohorts)for(const round of [0,1]){
 const group=cases.filter(c=>c.quality===quality&&c.recipe===recipe&&c.round===round),mean=group.find(c=>c.variant==='mean-camera-reset'),refs=group.filter(c=>c.variant!=='mean-camera-reset');assert.equal(refs.length,2);
 const rates=refs.map(c=>(mean.intervals.mean/c.intervals.mean-1)*100);
 contrasts.push({quality,recipe,round,meanIntervalPercentRange:[Math.min(...rates),Math.max(...rates)],baselineMeanIntervals:refs.map(c=>c.intervals.mean),candidateMeanInterval:mean.intervals.mean});
}
const review={method:'independent-exact-raf-temporal-mean-whole-frame-cost-receipt-review-v1',status:'pass-scoped-measured-no-promotion',mode:r.mode,reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),
 counts:{cohorts:cohorts.length,windows:cases.length,intervals,traceRows,initialReferencePairs,safeWindows,safeConforming},contrasts,cases,
 scope:{...r.scope,costMeasured:true,causalIsolatedCost:false,normalMotionQualified:false,defaultPromoted:false,totalDriverMemoryMeasured:false}};
await writeFile(folder+'/review.json',JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,contrasts}));
