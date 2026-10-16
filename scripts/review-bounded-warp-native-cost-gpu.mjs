import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {sha256} from './build-provenance/identity.mjs';
const folder=process.argv[2],base='artifacts/bounded-warp-native-cost-2026-10-14';
const bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes),reviewBytes=await readFile(join(folder,'review.json')),review=JSON.parse(reviewBytes);
assert.equal(r.status,'pass-receipts');assert.equal(review.status,'pass-measured-no-promotion');assert.equal(review.reportSha256,sha256(bytes));
const active=JSON.parse(await readFile(base+'/operations/active-prototype.json')),snapshot=JSON.parse(await readFile(active.snapshot.path)),prior=dirname(dirname(active.snapshot.path));
const contractPaths=['src/volume/VolumeFireEngine.ts','src/volume/engine/volumeSimulationStepOps.ts','node_modules/three/src/renderers/common/Backend.js',
 'node_modules/three/src/renderers/common/Animation.js','node_modules/three/src/renderers/webgpu/utils/WebGPUTimestampQueryPool.js'];
const contracts=[];
for(const path of contractPaths){const archived=snapshot.files.some(x=>x.path===path);const resolved=archived?join(prior,'prototype-r3-snapshot',path):path;contracts.push({path,resolved,sha256:sha256(await readFile(resolved))});}
const engine=await readFile(contracts[0].resolved,'utf8'),pool=await readFile(contracts.at(-1).resolved,'utf8');
assert(engine.includes('resolveTimestampsAsync(THREE.TimestampQuery.COMPUTE)'));assert(engine.includes('resolveTimestampsAsync(THREE.TimestampQuery.RENDER)'));
assert(pool.includes('framesDuration[ frames[ frames.length - 1 ] ]'));
const summary=v=>{if(!v.length)return null;const s=[...v].sort((a,b)=>a-b),q=p=>{const i=(s.length-1)*p,a=Math.floor(i),b=Math.ceil(i);return s[a]+(s[b]-s[a])*(i-a);};return{samples:v.length,min:s[0],mean:s.reduce((a,b)=>a+b,0)/s.length,p50:q(.5),p95:q(.95),max:s.at(-1)};};
let sampleRows=0;const cells=[];
for(const c of r.cases){
 const first=c.windows[0].session.samples[0];assert(first);const pressure=first.effectivePressureIterations;
 const modes=new Map(['original-open','bounded','original-close'].map(mode=>[mode,{compute:[],render:[],statuses:{},rows:0}]));
 for(const w of c.windows)for(const p of w.session.samples){
  assert.equal(p.pressureIterations,c.source.controls.pressureIterations);assert.equal(p.effectivePressureIterations,pressure);
  assert.equal(p.quality,c.quality);assert.equal(p.backend,'volume3d');
  const m=modes.get(w.mode);assert(m);m.rows++;sampleRows++;m.statuses[p.gpuTimingStatus]=(m.statuses[p.gpuTimingStatus]??0)+1;
  for(const [k,field]of [['compute','gpuComputeMs'],['render','gpuRenderMs']]){const n=p[field];if(p.gpuTimingStatus==='active'){assert(Number.isFinite(n)&&n>=0);m[k].push(n);}}
 }
 cells.push({id:c.id,requestedPressureIterations:c.source.controls.pressureIterations,effectivePressureIterations:pressure,
 viewportPixels:c.shape.canvas[0]*c.shape.canvas[1],modes:Object.fromEntries([...modes].map(([name,m])=>[name,{rows:m.rows,statuses:m.statuses,compute:summary(m.compute),render:summary(m.render)}]))});
}
const result={method:'native-warp-cost-published-gpu-sample-and-fixed-pressure-review-v1',status:'pass-scoped-published-samples',
 reportSha256:sha256(bytes),primaryReviewSha256:sha256(reviewBytes),readerSha256:sha256(await readFile(import.meta.filename)),contracts,sampleRows,cells,
 scope:{nativeUi:true,newGpuReadbacks:false,gpuSamplesFromExistingHud:true,computeAndRenderPoolsSeparatelyResolved:true,
 latestResolvedFramePassTotals:true,sameCpuFrameGpuAssociationQualified:false,pureGpuKernelCost:false,displayPresentationQualified:false,
 gpuSampleMeansAreHudSampleWeighted:true,doNotAddGpuAndCpuTimes:true,generalPerformanceBaseline:false}};
await writeFile(join(folder,'gpu-pressure-review.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({status:result.status,cells:cells.length,sampleRows}));
