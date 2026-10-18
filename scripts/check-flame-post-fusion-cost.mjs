#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
export const FUSION_COST_LIMITS=Object.freeze({maxMedianRatio:1.10,maxPairedRatio:1.10,maxWindowCoefficientVariation:.20,safeMinFps:55,safeMaxP95Ms:20,rounds:5,framesPerWindow:121});
const pct=(a,q)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*q)-1];
export function evaluateFusionCost(c){
 const b=c.result,L=FUSION_COST_LIMITS;assert.equal(b.method,'flame-post-emission-fusion-full-frame-v1');assert.equal(b.markersDisposed,true);assert.equal(b.pooledTimingUsed,false);assert.equal(b.perFrameReadback,false);assert.deepEqual(b.memoryBefore,b.memoryAfter);assert.equal(b.samples.length,10);
 assert.equal(b.raySteps,c.quality==='safe'?40:56);assert.equal(b.renderScale,c.quality==='safe'?.42:.7);assert.equal(new Set(b.samples.flatMap(w=>w.frames.map(f=>f.frameId))).size,1210);
 for(let round=0;round<5;round++)assert.deepEqual(b.samples.slice(round*2,round*2+2).map(w=>[w.round,w.mode]),(round%2?['fused','reference']:['reference','fused']).map(mode=>[round,mode]));
 const referenceFields=b.samples[0].stateAfter.fields;
 for(const w of b.samples){assert.equal(w.renders,121);assert.equal(w.frames.length,121);assert.deepEqual(w.stateAfter.errors,[]);assert(Math.abs(w.stateAfter.simulationTime-(3+121/60))<1e-9);assert.deepEqual(w.stateAfter.fields,referenceFields);for(const f of Object.values(w.stateAfter.fields)){assert.equal(f.invalid,0);assert.match(f.sha256,/^[a-f0-9]{64}$/);}assert(w.stateAfter.fields.dyeA.sum>0);if(c.kind==='piece')assert.equal(w.stateAfter.collisionStatus,'ready');
  for(const f of w.frames){const [a,z]=f.queueMarkersNs.map(BigInt);assert(a>0n&&z>a);assert(Math.abs(f.gpuMs-Number(z-a)/1e6)<1e-9);assert(f.renderCalls>=3);assert(Number.isFinite(f.frameStartedMs));}
  assert(Math.abs(w.gpuMeanMs-w.frames.reduce((s,f)=>s+f.gpuMs,0)/121)<1e-9);
 }
 const records=['reference','fused'].map(mode=>{const windows=b.samples.filter(w=>w.mode===mode),means=windows.map(w=>w.gpuMeanMs),average=means.reduce((a,z)=>a+z,0)/5,cv=Math.sqrt(means.reduce((s,m)=>s+(m-average)**2,0)/5)/average,intervals=windows.flatMap(w=>w.frames.slice(1).map((f,i)=>f.frameStartedMs-w.frames[i].frameStartedMs));assert(intervals.every(n=>n>0));return {mode,windowMeansMs:means,medianMs:pct(means,.5),coefficientVariation:cv,fps:1000/(intervals.reduce((a,z)=>a+z,0)/intervals.length),p95Ms:pct(intervals,.95)};});
 const pairedRatios=Array.from({length:5},(_,round)=>b.samples.find(w=>w.round===round&&w.mode==='fused').gpuMeanMs/b.samples.find(w=>w.round===round&&w.mode==='reference').gpuMeanMs),medianRatio=records[1].medianMs/records[0].medianMs;
 const stable=records.every(r=>r.coefficientVariation<=L.maxWindowCoefficientVariation),budgetPass=medianRatio<=L.maxMedianRatio&&pairedRatios.every(r=>r<=L.maxPairedRatio)&&(c.quality!=='safe'||records.every(r=>r.fps>=L.safeMinFps&&r.p95Ms<=L.safeMaxP95Ms));
 return {quality:c.quality,kind:c.kind,records,pairedRatios,medianRatio,stable,budgetPass,decision:stable&&budgetPass?'eligible-for-further-native-qualification':'no-go',defaultPromotion:false};
}
const path=resolve(process.argv[2]||'output/playwright/flame-post-fusion-cost/roadmap-2026-10-10-r1/report.json'),r=JSON.parse(await readFile(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,r.sourceAfter.value);assert.equal(r.cases.length,6);assert.equal(new Set(r.cases.map(c=>c.quality+'/'+c.kind)).size,6);
const outcomes=[];let frames=0,images=0;
for(const c of r.cases){assert.equal(c.cleanup.disposed,true);assert.equal(c.cleanup.fusionDisabled,true);assert.equal(c.cleanup.restoration.fieldsRestored,true);assert.equal(c.environment.capabilities.adapterIsFallback,false);assert.deepEqual(c.runtimeErrors,[]);outcomes.push(evaluateFusionCost(c));for(const w of c.result.samples){assert.match(w.image.file,/^[a-z0-9-]+\.png$/);const bytes=await readFile(join(dirname(path),w.image.file));assert.equal(sha256(bytes),w.image.sha256);const png=utilsBundle.PNG.sync.read(bytes);assert.equal(png.width,1280);assert.equal(png.height,640);let nonblack=0;for(let i=0;i<png.data.length;i+=4)if(png.data[i]+png.data[i+1]+png.data[i+2]>15)nonblack++;assert(nonblack/(1280*640)>.01);images++;frames+=w.frames.length;}}
const corruptions=[c=>c.result.samples.pop(),c=>c.result.samples[0].frames.pop(),c=>c.result.samples[0].frames[0].queueMarkersNs.reverse(),c=>c.result.samples[0].stateAfter.fields.dyeA.sha256='changed',c=>c.result.samples[0].stateAfter.errors.push('device lost'),c=>c.result.memoryAfter.geometries++,c=>c.result.pooledTimingUsed=true,c=>c.result.renderScale=1];for(const mutate of corruptions){const copy=structuredClone(r.cases[0]);mutate(copy);assert.throws(()=>evaluateFusionCost(copy));}
const output={status:'PASS',scope:'archived complete-frame queue brackets, includes host submission gaps; not native app SLA',limits:FUSION_COST_LIMITS,reportSha256:sha256(await readFile(path)),frames,images,corruptions:corruptions.length,outcomes,defaultPromotion:false};await writeFile(join(dirname(path),'cost-review.json'),JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify(output));
