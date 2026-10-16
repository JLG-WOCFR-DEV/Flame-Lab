import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const folder=process.argv[2], bytes=await readFile(join(folder,'report.json')), r=JSON.parse(bytes);
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);
const source='633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.sourceBefore.value,source);assert.equal(r.sourceAfter.value,source);assert.equal((await fingerprintRuntimeSource(process.cwd())).value,source);
for(const p of r.protocol) assert.equal(sha256(await readFile(p.path)),p.sha256);
const ref=await readFile(r.reference.path);assert.equal(sha256(ref),r.reference.sha256);
const prior=JSON.parse(ref).cases.find(c=>c.quality==='safe'&&c.recipe==='animated-jet');
const weight=(sigma,ds)=>sigma===0?ds:-Math.expm1(-sigma*ds)/sigma;
const close=(a,b,t)=>assert(Number.isFinite(a)&&Math.abs(a-b)<=t,`${a} vs ${b}, bound ${t}`);
assert.equal(r.numeric.records.length,54);assert.equal(r.numeric.work.length,9);
let maxDiscreteError=0;const numerical=[];const caseKeys=new Set();
for(const p of r.numeric.records){
  const key=[p.field,p.sigma,p.mask,p.mode].join(':');assert(!caseKeys.has(key));caseKeys.add(key);
  assert(['constant','quadratic'].includes(p.field));assert([0,.2,2].includes(p.sigma));assert(['empty','full','slab'].includes(p.mask));assert(['coarse4','uniform8','adaptive4'].includes(p.mode));
  const n=p.mode==='uniform8'?8:4;assert.equal(p.macroSteps,n);assert.equal(p.length,2);
  const segments=[];
  for(let i=0;i<n;i++){
    const start=2*i/n, centre=start+1/n;
    const active=p.mode==='adaptive4'&&(p.mask==='full'||(p.mask==='slab'&&Math.abs(1-centre)<.5));
    if(active) for(const site of [.25,.75]) segments.push({s:start+2*site/n,ds:1/n});
    else segments.push({s:centre,ds:2/n});
  }
  let value=0,distance=0;
  for(const q of segments){const j=p.field==='constant'?1:1+(1-q.s)**2;value+=j*weight(p.sigma,q.ds)*Math.exp(-p.sigma*distance);distance+=q.ds;}
  close(distance,2,1e-12);const expected=[value*.02,value*.01,value*.005,-Math.expm1(-p.sigma*2)];
  assert.equal(p.shots.length,2);assert.deepEqual(p.shots[0],p.shots[1]);
  for(const shot of p.shots) for(let a=0;a<4;a++){maxDiscreteError=Math.max(maxDiscreteError,Math.abs(shot[a]-expected[a]));close(shot[a],expected[a],.000003);}
  numerical.push({field:p.field,sigma:p.sigma,mask:p.mask,mode:p.mode,integratedSamples:segments.length,actualRed:p.shots[0][0],referenceRed:expected[0],discreteError:Math.abs(p.shots[0][0]-expected[0])});
}
for(const p of r.numeric.work){
  const active=p.mask==='full'?4:p.mask==='slab'?2:0;
  const expected=p.mode==='adaptive4'?[4,4+active,4+active*2,1]:p.mode==='uniform8'?[0,8,8,1]:[0,4,4,1];
  assert.equal(p.shots.length,2);assert.deepEqual(p.shots[0],p.shots[1]);for(const shot of p.shots)assert.deepEqual(shot,expected);
}
assert.deepEqual(r.numeric.cleanup,{targetDisposed:1,materialDisposed:1,geometryDisposed:1});
const s=r.result;assert.deepEqual(s.fieldHashesBefore,s.fieldHashesAfter);assert.deepEqual(s.fieldHashesBefore,prior.series[0].fieldHashesBefore);
assert.equal(Object.keys(s.fieldHashesBefore).length,7);assert.deepEqual(s.camera,prior.prepared.camera);close(s.clock,3,1e-8);
for(const v of Object.values(s.status))assert.equal(v,true);assert.deepEqual(s.errors,[]);
assert.deepEqual(s.records.map(p=>p.mode),['original','double','matched-double','centred','adaptive','reference128','return']);
let pngCount=0,aaPairs=0;const names=new Set(),pngs=new Map();
for(const p of s.records){const steps=p.mode==='reference128'?128:p.mode.includes('double')?80:40;
  assert.equal(p.requestedSteps,steps);assert.equal(p.effectiveSteps,steps);assert.equal(p.materialSteps,steps);
  assert.equal(p.maxIntegratedSamples,p.mode==='adaptive'?80:steps);assert.equal(p.maxVolumeSamplerInvocations,p.mode==='adaptive'?120:steps);assert.equal(p.optics.active,true);
  assert.deepEqual(p.targets,{scene:[879,779],volume:[369,327]});
  for(const shot of p.shots){const m=shot.png;assert.equal(basename(m.file),m.file);assert(!names.has(m.file));names.add(m.file);
    const b=await readFile(join(folder,m.file)),p=utilsBundle.PNG.sync.read(b);assert.equal(b.length,m.bytes);assert.equal(sha256(b),m.sha256);assert.equal(sha256(p.data),m.pixelSha256);assert.deepEqual([p.width,p.height],[879,779]);assert(shot.calls>=3);pngCount++;pngs.set(m.file,p.data);}
  assert.equal(p.shots.length,2);assert(p.shots[1].frame>p.shots[0].frame);assert.equal(p.shots[0].png.pixelSha256,p.shots[1].png.pixelSha256);aaPairs++;
}
assert.equal(s.records[0].shots[0].png.pixelSha256,s.records[6].shots[0].png.pixelSha256);
assert.equal(s.records[0].shots[0].png.pixelSha256,prior.series[0].records.find(p=>p.mode==='original'&&p.rayBudget===40).shots[0].png.pixelSha256);
const comparisons=[];
for(const mode of ['original','double','matched-double','centred','adaptive']){
  const a=pngs.get(mode+'-0.png'),b=pngs.get('reference128-0.png');let sum=0,max=0,changed=0;
  for(let i=0;i<a.length;i+=4){let local=0;for(let c=0;c<3;c++){const d=Math.abs(a[i+c]-b[i+c]);sum+=d;max=Math.max(max,d);local=Math.max(local,d);}if(local)changed++;}
  comparisons.push({mode,reference:'original128',changedPixels:changed,maxRgbCodeDelta:max,meanAbsoluteRgbCodeDelta:sum/(a.length/4*3),qualityScoreClaimed:false});
}
const cost=r.cost;assert.equal(cost.samples.length,12);assert.equal(cost.markersDisposed,true);assert.equal(cost.perFrameReadback,false);assert.equal(cost.pooledTimingUsed,false);
assert.deepEqual(cost.fieldHashesBefore,cost.fieldHashesAfter);assert.deepEqual(cost.fieldHashesBefore,s.fieldHashesBefore);assert.equal(cost.clock,s.clock);assert.deepEqual(cost.camera,s.camera);
for(const v of Object.values(cost.status))assert.equal(v,true);
const windows=[];let frames=0;
for(const w of cost.samples){assert(w.round>=0&&w.round<3);assert(['original','double','adaptive','return'].includes(w.mode));assert.equal(w.frames.length,40);assert.equal(w.renders,40);
  assert.deepEqual(w.stateAfter.targets,{scene:[879,779],volume:[369,327]});assert.deepEqual(w.stateAfter.errors,[]);assert.equal(w.stateAfter.simulationTime,cost.clock);assert.equal(w.stateAfter.effectiveSteps,w.mode==='double'?80:40);
  for(const f of w.frames){assert(Number.isFinite(f.cpuMs)&&f.cpuMs>=0);assert(Number.isFinite(f.gpuMs)&&f.gpuMs>=0);assert(f.renderCalls>=3);assert(BigInt(f.queueMarkersNs[1])>=BigInt(f.queueMarkersNs[0]));}frames+=w.frames.length;
  const mean=w.frames.reduce((a,f)=>a+f.gpuMs,0)/40;close(mean,w.gpuMeanMs,1e-10);windows.push({round:w.round,mode:w.mode,queueSpanMeanMs:mean,cpuMeanMs:w.frames.reduce((a,f)=>a+f.cpuMs,0)/40});
}
const paired=windows.filter(w=>['double','adaptive'].includes(w.mode)).map(w=>{const endpoints=windows.filter(p=>p.round===w.round&&['original','return'].includes(p.mode));assert.equal(endpoints.length,2);return {...w,relativeToReferenceEndpoints:endpoints.map(p=>w.queueSpanMeanMs/p.queueSpanMeanMs-1)};});
for(const c of r.cleanup)assert.deepEqual(c,{disposed:true,timestampDrained:true,deviceDestroyed:true});assert.equal(r.cleanup.length,2);
const review={method:'active-interval-refinement-independent-review-v1',status:'pass-scoped-numeric-receipt-and-held-render-cost',sourceSha256:source,reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),
  counts:{numericCases:54,numericAaPairs:54,syntheticWorkCases:9,syntheticWorkAaPairs:9,pngCount,aaPairs,returnPairs:1,referencePairs:1,fieldPairs:7,costFieldPairs:7,costWindows:12,costFrames:frames},
  maxDiscreteError,numerical,work:r.numeric.work,comparisons,windows,paired,scope:{...r.scope,heldRenderCostOnly:true,syntheticSelectedRayWorkObserved:true,scenePerRayWorkCountsObserved:false,activityGateCanMissThinFeatures:true,qualityScoreClaimed:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,maxDiscreteError,comparisons,paired}));
