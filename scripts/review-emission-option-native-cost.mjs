import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { sha256 } from './build-provenance/identity.mjs';
const arg=(key,fallback)=>{const i=process.argv.indexOf('--'+key);return i<0?fallback:process.argv[i+1];};
const root=process.cwd(),folder=resolve(arg('folder','artifacts/emission-option-native-2026-10-12/cost-r1')),receipts=[];
async function bytes(path){const b=await readFile(path);receipts.push({path:relative(root,path),bytes:b.length,sha256:sha256(b)});return b;}
async function json(path){return JSON.parse(await bytes(path));}
const report=await json(join(folder,'report.json')),manifest=await json(resolve('dist/flame-lab-build.json'));
assert.equal(report.status,'pass');assert.deepEqual(report.errors,[]);assert.equal(report.buildId,manifest.identity.buildId);assert.equal(report.sourceSha256,manifest.source.value);
assert.equal(report.scriptSha256,sha256(await readFile('scripts/run-emission-option-native-cost.mjs')));
const quantile=(values,p)=>{const a=[...values].sort((a,b)=>a-b),i=(a.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return a[lo]+(a[hi]-a[lo])*(i-lo);};
const close=(a,b)=>assert(Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const metrics=values=>({mean:values.reduce((a,b)=>a+b,0)/values.length,p50:quantile(values,.5),p95:quantile(values,.95),p99:quantile(values,.99),max:Math.max(...values)});
const qualities=arg('quality','safe,balanced').split(','),cells=[];let intervalCount=0,windowCount=0;
assert.equal(report.cases.length,qualities.length);
for(const quality of qualities){
  const candidates=report.cases.filter(c=>c.quality===quality);assert.equal(candidates.length,1);const c=candidates[0];assert.equal(c.status,'pass');assert.equal(c.windows.length,report.rounds*3);
  assert.deepEqual(c.attestation.identity,manifest.identity);assert.deepEqual(c.attestation.renderer,manifest.identity);assert.equal(c.attestation.outputsSha256,manifest.outputs.value);
  const modes=new Map(['current-open','linear','current-close'].map(mode=>[mode,[]])),brackets=[];
  const firstControls=structuredClone(c.windows[0].before.controls);delete firstControls.emissionReconstruction;
  for(let round=0;round<report.rounds;round++)for(const mode of modes.keys()){
    const rows=c.windows.filter(w=>w.round===round&&w.mode===mode);assert.equal(rows.length,1);const w=rows[0];assert.deepEqual(await json(join(folder,`${quality}-${round}-${mode}.json`)),w);
    const f=w.after.profiler.frameIntervals,v=f.intervalsMs;assert.equal(f.method,'exact-raf-intervals-v1');assert.equal(f.completeness,'complete');assert.equal(f.exactGateEligible,true);assert.equal(f.overflowCount,0);assert.equal(f.recordedCount,v.length);assert(v.length>=80);assert.deepEqual(f.backends,['volume3d']);
    assert(f.gaps.every(g=>['first-sample-skipped','session-stop'].includes(g.reason)));assert(w.after.profiler.durationMs>=report.seconds*1000*.95);
    for(const key of ['intervalsMs','frameCpuMs','simulationCpuMs','renderCpuMs']){assert.equal(f[key].length,v.length);assert(f[key].every(x=>Number.isFinite(x)&&x>=0));}assert(v.every(x=>x>0));
    const m=metrics(v);for(const k of ['mean','p50','p95','p99','max']){close(w.independent[k],m[k]);close(f.statistics.intervalMs[k],m[k]);}close(w.independent.fps,1000/m.mean);
    assert.equal(w.independent.intervals,v.length);assert.equal(w.enabled,mode==='linear');
    for(const endpoint of [w.before,w.after]){
      const controls=structuredClone(endpoint.controls);assert.equal(controls.emissionReconstruction,w.enabled);delete controls.emissionReconstruction;assert.deepEqual(controls,firstControls);
      assert.equal(controls.qualityPolicy,'fixed');assert.equal(controls.adaptiveSimulationQuality,false);assert.equal(controls.paused,false);
      assert.equal(endpoint.health.adapter.isFallback,false);assert.equal(endpoint.health.deviceLost,false);assert.equal(endpoint.health.quality,quality);assert.equal(endpoint.health.backend,'volume3d');
    }
    assert(w.before.state.emitterScene.timelineTime>=3);assert(w.before.health.simulatedSeconds>=3);assert.deepEqual(w.before.canvas,w.after.canvas);
    assert.equal(w.after.profiler.droppedSampleCount,0);assert(w.after.profiler.samples.length>0);
    for(const s of w.after.profiler.samples){assert.equal(s.backend,'volume3d');assert.equal(s.quality,quality);assert.equal(s.raySteps,firstControls.raySteps);assert.equal(s.effectiveRaySteps,firstControls.raySteps);close(s.renderScale,firstControls.renderScale);close(s.effectiveRenderScale,firstControls.renderScale);}
    close(w.independent.sampledSimulationAdvance,w.after.health.simulatedSeconds-w.before.health.simulatedSeconds);close(w.independent.sampledSimulationPerWallSecond,w.independent.sampledSimulationAdvance/(w.after.profiler.durationMs/1000));
    modes.get(mode).push(...v);intervalCount+=v.length;windowCount++;
  }
  for(let round=0;round<report.rounds;round++){
    const trio=c.windows.filter(w=>w.round===round),get=mode=>trio.find(w=>w.mode===mode).independent;
    const a=get('current-open'),b=get('linear'),z=get('current-close');brackets.push({round,meanIntervalRatio:b.mean/((a.mean+z.mean)/2),p95Ratio:b.p95/((a.p95+z.p95)/2),sampledSimulationRateRatio:b.sampledSimulationPerWallSecond/((a.sampledSimulationPerWallSecond+z.sampledSimulationPerWallSecond)/2)});
  }
  const summaries=Object.fromEntries([...modes].map(([mode,values])=>[mode,{intervals:values.length,...metrics(values)}]));
  assert.equal(sha256(await bytes(join(folder,c.profilerScreenshot.file))),c.profilerScreenshot.sha256);
  cells.push({quality,windows:c.windows.length,controls:firstControls,canvas:c.windows[0].before.canvas,summaries,brackets,
    meanIntervalRatioRange:[Math.min(...brackets.map(b=>b.meanIntervalRatio)),Math.max(...brackets.map(b=>b.meanIntervalRatio))]});
}
const review={method:'received-native-emission-whole-frame-cost-review-v1',status:'pass-measured-no-promotion',buildId:report.buildId,sourceSha256:report.sourceSha256,
  readerSha256:sha256(await readFile('scripts/review-emission-option-native-cost.mjs')),rounds:report.rounds,seconds:report.seconds,cells,windowCount,intervalCount,receipts,
  defaultPromotion:false,performanceSla:false,windowsNvidia:false,
  limits:['Native rAF callback cadence with profiler; no display presentation or pure GPU time claim.','Reset recipe and fixed budgets, evolving fields and approximate 3-second warm-up; not identical frozen fields.','Health-derived simulation rate uses sampled endpoints.','Only animated jet, Safe/Balanced, local macOS Metal; no complete default matrix.']};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log('[native-emission-cost-review]',JSON.stringify({status:review.status,windowCount,intervalCount,cells:cells.map(c=>({quality:c.quality,meanIntervalRatioRange:c.meanIntervalRatioRange}))}));
