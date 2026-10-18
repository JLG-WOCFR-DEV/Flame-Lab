#!/usr/bin/env node
// Independent received-file review of the default 8×2, five-window native matrix.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const scriptPath=fileURLToPath(import.meta.url);
const readerSha256=createHash('sha256').update(await readFile(scriptPath)).digest('hex');
const root=resolve(dirname(scriptPath),'..');
function arg(key,fallback){const i=process.argv.indexOf(`--${key}`);return i<0?fallback:process.argv[i+1];}
const manifest=JSON.parse(await readFile(resolve(root,'dist/flame-lab-build.json'),'utf8'));
const folder=resolve(root,'validation-artifacts/interaction-performance-baseline/v3',`${manifest.identity.buildId.slice(0,16)}-${manifest.outputs.value.slice(0,16)}`);
const matrixPath=resolve(arg('matrix',resolve(folder,'matrix.json')));
const output=resolve(arg('out',resolve(root,'artifacts/native-baseline-2026-10-11/campaign-r1/review.json')));
const scenarios=['empty-volume','stationary-emission','strong-turbulence','residual-smoke','closed-obstacle','selected-rigid','eight-emitters','reset-backend-switch'];
const qualities=['safe','balanced'];
const receipts=[],windows=[],cells=[];
async function json(path){const bytes=await readFile(path);receipts.push({path:relative(root,path),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});return JSON.parse(bytes);}
function close(actual,expected,label){assert(Number.isFinite(actual)&&Number.isFinite(expected),`${label}: nonfinite`);assert(Math.abs(actual-expected)<=1e-7*Math.max(1,Math.abs(expected)),`${label}: ${actual} != ${expected}`);}
function quantile(values,ratio){assert(values.length>0);const sorted=[...values].sort((a,b)=>a-b),position=(sorted.length-1)*ratio,lo=Math.floor(position),hi=Math.ceil(position);return sorted[lo]+(sorted[hi]-sorted[lo])*(position-lo);}
function metric(actual,values,label){assert(values.length>0);for(const v of values)assert(Number.isFinite(v)&&v>=0,`${label}: negative/nonfinite`);assert.equal(actual.sampleCount,values.length,`${label}: count`);for(const [key,q] of [['min',0],['p50',.5],['p95',.95],['p99',.99],['max',1]])close(actual[key],quantile(values,q),`${label}.${key}`);close(actual.mean,values.reduce((s,v)=>s+v,0)/values.length,`${label}.mean`);}
function provenance(source){assert.equal(source.runtime.value,manifest.source.value);assert.equal(source.runtime.fileCount,manifest.source.fileCount);assert.deepEqual(source.build.identity,manifest.identity);assert.deepEqual(source.build.renderer,manifest.identity);assert.equal(source.build.outputsSha256,manifest.outputs.value);assert.equal(source.build.outputFileCount,manifest.outputs.fileCount);assert.equal(source.build.method,'flame-lab-local-build-attestation-v1');assert(Number.isFinite(Date.parse(source.build.verifiedAt)));}
const matrix=await json(matrixPath);provenance(matrix.source);assert.equal(matrix.method,'flame-lab-interaction-performance-baseline-matrix-v3');assert.equal(matrix.protocol.totalMeasuredWindows,80);assert.equal(matrix.cells.length,16);assert.equal(matrix.protocol.safeBudget.minFpsP50,55);assert.equal(matrix.protocol.safeBudget.maxFrameIntervalP95Ms,20);assert.equal(matrix.protocol.balancedBudget.minFpsP50,null);assert.equal(matrix.protocol.balancedBudget.maxFrameIntervalP95Ms,null);
const environment=matrix.environment,observedIntervals=[],performanceIssues=[];
assert.equal(environment.platform,'darwin');assert.equal(environment.arch,'arm64');assert.equal(environment.adapter.isFallback,false);assert.deepEqual(environment.viewport,{width:1600,height:1000,devicePixelRatio:1});
for(const scenario of scenarios)for(const quality of qualities){
 const allIntervals=[],allSamples=[],dropped=[],overload=[],memory=[],runPerformanceIssues=[];
 const cellFolder=resolve(dirname(matrixPath),scenario,quality);
 for(let repetition=1;repetition<=5;repetition++){
  const path=resolve(cellFolder,`run-${repetition}.json`),r=await json(path);provenance(r.source);
  assert.equal(r.method,'flame-lab-interaction-performance-baseline-run-v3');assert.equal(r.schemaVersion,3);
  const p=r.protocol;assert.equal(p.scenario,scenario);assert.equal(p.quality,quality);assert.equal(p.repetition,repetition);assert.equal(p.warmupSeconds,5);assert.equal(p.measureSeconds,20);assert.equal(p.qualityPolicy,'fixed');assert.equal(p.adaptiveSimulationQuality,false);assert.equal(p.controlsOverride,null);assert.equal(p.diagnosticVariant,null);assert.equal(p.electronVisible,true);assert.equal(p.frameMetricMethod,'exact-raf-intervals-v1');
  assert.deepEqual(r.environment.viewport,environment.viewport);assert.deepEqual(r.environment.adapter,environment.adapter);assert.equal(r.environment.userAgent,environment.userAgent);assert.deepEqual(r.environment.grid,quality==='safe'?[64,64,128]:[80,80,160]);
  const f=r.profiler.frameIntervals,values=f.intervalsMs;assert.equal(f.method,'exact-raf-intervals-v1');assert.equal(f.completeness,'complete');assert.equal(f.exactGateEligible,true);assert.equal(f.overflowCount,0);assert.equal(f.recordedCount,values.length);assert(values.length>=600);assert(f.durationMs>=18000);assert.deepEqual(f.backends,['volume3d']);
  for(const k of ['intervalsMs','frameCpuMs','simulationCpuMs','renderCpuMs']){assert.equal(f[k].length,values.length);assert(f[k].every(v=>Number.isFinite(v)&&v>=0),`${scenario}/${quality}/${repetition}/${k}`);}assert(values.every(v=>v>0));
  assert(f.gaps.every(g=>['first-sample-skipped','session-stop'].includes(g.reason)));assert(Number.isFinite(f.startedAtMs)&&f.endedAtMs>f.startedAtMs);observedIntervals.push([f.startedAtMs,f.endedAtMs]);
  assert.equal(r.profiler.retainedSampleCount,r.profiler.samples.length);assert(r.profiler.samples.length>=10);assert.equal(r.profiler.droppedSampleCount,0);
  assert.equal(r.outcome.status,'pass');assert.deepEqual(r.outcome.issues,[]);assert.equal(r.counters.deviceLost,false);assert.equal(r.counters.rendererErrorCount,0);assert.deepEqual(r.rendererErrors,[]);
  const health=r.runtime.health,snapshot=r.runtime.performanceSnapshot;assert.equal(health.ready,true);assert.equal(health.deviceLost,false);assert.equal(health.backend,'volume3d');assert.equal(health.quality,quality);assert.equal(health.gpuTimingStatus,'active');assert.equal(snapshot.adaptiveRayActive,false);assert.equal(snapshot.adaptivePressureActive,false);assert.equal(snapshot.adaptiveScaleActive,false);assert.equal(snapshot.adaptiveSubstepsActive,false);
  const ray=quality==='safe'?40:56,scale=quality==='safe'?.42:.7;
  for(const s of r.profiler.samples){assert.equal(s.backend,'volume3d');assert.equal(s.quality,quality);assert.equal(s.raySteps,ray);assert.equal(s.effectiveRaySteps,ray);close(s.renderScale,scale,'renderScale');close(s.effectiveRenderScale,scale,'effectiveRenderScale');for(const key of ['fps','gpuComputeMs','gpuRenderMs','substeps','dispatches'])assert(Number.isFinite(s[key])&&s[key]>=0,`${key}: negative/nonfinite`);}
  metric(r.statistics.frameIntervalMs,values,'window.rAF');metric(r.statistics.fps,r.profiler.samples.map(s=>s.fps),'window.fps');
  for(const key of ['gpuComputeMs','gpuRenderMs'])metric(r.statistics[key],r.profiler.samples.map(s=>s[key]),`window.${key}`);
  metric(f.statistics.intervalMs,values,'recorder.rAF');
  const expectedCount=scenario==='empty-volume'?0:scenario==='eight-emitters'?8:['closed-obstacle','selected-rigid'].includes(scenario)?2:1;assert.equal(r.runtime.emitterCount,expectedCount);
  if(['closed-obstacle','selected-rigid'].includes(scenario)){assert.equal(health.collisionEnabled,true);assert.equal(health.collisionStatus,'ready');assert.equal(health.collisionMotionActive,scenario==='selected-rigid');}
  const issues=quality==='safe'?[...(r.statistics.fps.p50<55?['fps-under-55']:[]),...(r.statistics.frameIntervalMs.p95>20?['rAF-p95-over-20']:[])]:[];
  if(issues.length)runPerformanceIssues.push({repetition,issues});
  allIntervals.push(...values);allSamples.push(...r.profiler.samples);dropped.push(r.counters.droppedSimulationSecondsDelta);overload.push(r.counters.overloadFramesDelta);assert(Number.isFinite(r.memory.estimatedWorkingSetMiB)&&r.memory.estimatedWorkingSetMiB>0);memory.push(r.memory.estimatedWorkingSetMiB);
  windows.push({scenario,quality,repetition,rafSamples:values.length,hudSamples:r.profiler.samples.length,fpsP50:r.statistics.fps.p50,frameIntervalP95Ms:r.statistics.frameIntervalMs.p95,performanceIssues:issues});
 }
 const s=await json(resolve(cellFolder,'summary.json'));provenance(s.source);assert.equal(s.outcome.status,'pass');assert.equal(s.protocol.repetitions,5);metric(s.statistics.frameIntervalMs,allIntervals,'summary.rAF');metric(s.statistics.fps,allSamples.map(s=>s.fps),'summary.fps');for(const key of ['gpuComputeMs','gpuRenderMs'])metric(s.statistics[key],allSamples.map(s=>s[key]),`summary.${key}`);metric(s.memory.estimatedWorkingSetMiB,memory,'summary.memory');
 const c=matrix.cells.find(c=>c.scenario===scenario&&c.quality===quality);assert(c);close(c.fpsP50,s.statistics.fps.p50,'matrix.fps');close(c.frameIntervalP95Ms,s.statistics.frameIntervalMs.p95,'matrix.rAF95');close(c.frameIntervalP99Ms,s.statistics.frameIntervalMs.p99,'matrix.rAF99');for(const key of ['gpuCompute','gpuRender'])close(c[`${key}P95Ms`],s.statistics[`${key}Ms`].p95,`matrix.${key}`);close(c.estimatedWorkingSetMiB,quantile(memory,.5),'matrix.memory');close(c.droppedSimulationSecondsDelta,dropped.reduce((a,b)=>a+b,0),'matrix.droppedSimulation');assert.equal(c.overloadFramesDelta,overload.reduce((a,b)=>a+b,0));assert.equal(c.deviceLossCount,0);assert.equal(c.rendererErrorCount,0);
 const issues=quality==='safe'?[...(c.fpsP50<55?['fps-under-55']:[]),...(c.frameIntervalP95Ms>20?['rAF-p95-over-20']:[])]:[];if(issues.length)performanceIssues.push({scenario,quality,issues});
 cells.push({...c,rawWindowPerformanceIssues:runPerformanceIssues,rafSamples:allIntervals.length,hudSamples:allSamples.length});
}
observedIntervals.sort((a,b)=>a[0]-b[0]);for(let i=1;i<observedIntervals.length;i++)assert(observedIntervals[i][0]>observedIntervals[i-1][1],'overlapping measurement windows');
assert.equal(windows.length,80);assert.equal(receipts.length,97);
const status=matrix.outcome.status==='pass'&&performanceIssues.length===0?'pass':'fail';
assert.equal(createHash('sha256').update(await readFile(scriptPath)).digest('hex'),readerSha256,'reader changed while reviewing');
const review={method:'native-matrix-received-files-independent-v1',readerSha256,generatedAt:new Date().toISOString(),status,buildId:manifest.identity.buildId,runtimeSourceSha256:manifest.source.value,outputsSha256:manifest.outputs.value,measuredWindows:80,receivedJsonFiles:97,environment,performanceIssues,rawSafeWindowIssues:windows.filter(w=>w.performanceIssues.length),cells,windows,receipts,limits:['Default scene/performance matrix; manual filter and other presets not covered.','rAF callback cadence, no screen presentation or pure active GPU time claim.','Balanced measured without SLA; other five profiles and Windows/NVIDIA not executed by this matrix.','Working set estimate is not driver VRAM or exhaustive leak evidence.']};
await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status,measuredWindows:80,receivedJsonFiles:97,rawSafeWindowIssues:review.rawSafeWindowIssues,output}));if(status!=='pass')process.exitCode=1;
