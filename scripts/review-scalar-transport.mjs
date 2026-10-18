import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {sha256} from './build-provenance/identity.mjs';
import {transportProfile,profileMoments,gaussianProfile,binomialProfile} from './reference/scalar-transport-oracle.mjs';
import {transportObservedHalf,truncateBinary16} from './reference/observed-half-transport-oracle.mjs';
const base=resolve('artifacts/scalar-transport-diagnostic-2026-10-13'),dir=join(base,'campaign-r1'),bytes=await readFile(join(dir,'report.json')),r=JSON.parse(bytes),receipts=[],cases=[],initials=new Map();
assert.equal(r.method,'existing-scalar-passes-grid-unit-constant-flow-v1');assert.equal(r.status,'pass-scoped-operator-receipts-review-pending');assert.deepEqual(r.errors,[]);assert.deepEqual(r.sourceBefore,r.sourceAfter);assert.equal(r.sourceBefore.runtime.value,'633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f');
assert.equal(r.cases.length,48);assert.equal(r.prepared.length,2);assert.equal(r.restorations.length,2);assert.equal(r.cleanup.length,2);
for(const p of r.sourceBefore.files)assert.equal(sha256(await readFile(p.path)),p.sha256,p.path);
for(const p of r.prepared){assert.deepEqual(p.worldUniformOverride,p.grid);assert.equal(p.cellSize,1);assert.equal(p.cooling,0);assert.equal(p.dissipation,0);assert.equal(p.collisions,0);assert.equal(p.lifespanUniform,0);assert.equal(p.sourceInjection,false);assert.equal(p.velocityTransport,false);assert.equal(p.pressureProjection,false);assert.equal(p.wholeSimulation,false);assert.deepEqual(p.formats,{dye:'rgba16float',flame:'r32float'});}
for(const p of r.restorations){assert.deepEqual(p.before,p.after);assert.equal(Object.keys(p.before).length,7);assert.equal(p.clockUnchanged,true);assert.equal(p.wholeGpuState,false);}
for(const c of r.cleanup){assert.equal(c.disposed,true);assert.equal(c.deviceDestroyed,true);}
const idealModelIssues=[];let maximumObservedDyeError=0;const keys=new Set();let maximumDyeError=0,maximumLifeError=0,fullReadbackFiles=0;
const storageProbeBytes=await readFile(join(base,'filter-precision-gpu.json')),storageProbe=JSON.parse(storageProbeBytes);
assert.equal(storageProbe.status,'received-review-pending');assert.deepEqual(storageProbe.errors,[]);assert.deepEqual(storageProbe.sourceBefore,storageProbe.sourceAfter);assert.deepEqual(storageProbe.restoration.before,storageProbe.restoration.after);assert.equal(storageProbe.cleanup.disposed,true);assert.equal(storageProbe.cleanup.deviceDestroyed,true);
for(const f of storageProbe.protocol)assert.equal(sha256(await readFile(f.path)),f.sha256);
let filterProbeMaximumDifference=0,storageProbeSamples=0;
for(const s of storageProbe.probe.records)for(let i=0;i<s.manual.length;i++){
 const input=storageProbe.probe.input,expected=Math.fround(input[i*4]*(1-s.fraction)+input[Math.min(i+1,s.manual.length-1)*4]*s.fraction);
 assert.equal(s.manual[i],expected);assert.equal(s.stored[i*4+1],truncateBinary16(expected));
 filterProbeMaximumDifference=Math.max(filterProbeMaximumDifference,Math.abs(s.filtered[i]-expected));storageProbeSamples++;
}
assert.equal(storageProbeSamples,192);assert(filterProbeMaximumDifference<=.00049);
async function decode(field,grid,channels){
 assert.equal(field.channels,channels);assert.equal(field.encoding,'gzip-float32-le-decoded-level0-v1');assert.match(field.file,/^[a-zA-Z0-9_.-]+\.f32\.gz$/);
 const size=grid.reduce((a,b)=>a*b,1)*channels*4;assert.equal(field.bytes,size);
 const compressed=await readFile(join(dir,field.file));assert.equal(compressed.length,field.gzipBytes);assert.equal(sha256(compressed),field.gzipSha256);
 const raw=gunzipSync(compressed,{maxOutputLength:size});assert.equal(raw.length,size);assert.equal(sha256(raw),field.sha256);
 receipts.push({path:field.file,bytes:compressed.length,sha256:sha256(compressed),decodedBytes:size,decodedSha256:sha256(raw)});fullReadbackFiles++;
 const values=new Float32Array(size/4);for(let i=0;i<values.length;i++)values[i]=raw.readFloatLE(i*4);return values;
}
function profile(values,grid,axis,channels,channel,tolerance){
 const p=new Float64Array(grid[axis]),n=grid.reduce((a,b)=>a*b,1);for(let i=0;i<p.length;i++){const xyz=[0,0,0];xyz[axis]=i;p[i]=values[((xyz[2]*grid[1]+xyz[1])*grid[0]+xyz[0])*channels+channel];}
 let spatialError=0;for(let i=0;i<n;i++){const xyz=[i%grid[0],Math.floor(i/grid[0])%grid[1],Math.floor(i/(grid[0]*grid[1]))];const v=values[i*channels+channel];assert(Number.isFinite(v)&&v>=0&&v<=.75001);spatialError=Math.max(spatialError,Math.abs(v-p[xyz[axis]]));}
 assert(spatialError<=tolerance,'Transverse variation exceeds diagnostic envelope');return {values:p,spatialError};
}
for(const c of r.cases){
 assert(['safe','balanced'].includes(c.quality));assert([0,1,2].includes(c.axis));assert([0,.25,.5,1].includes(c.courant));assert(['semi-lagrangian','maccormack'].includes(c.scheme));assert.equal(c.lifetimeScheme,'semi-lagrangian');assert.equal(c.steps,32);assert.equal(c.physicalClockUnchanged,true);assert.deepEqual(c.errors,[]);
 assert.deepEqual(c.grid,c.quality==='safe'?[64,64,128]:[80,80,160]);assert.equal(c.center,Math.floor(c.grid[c.axis]/4));assert.equal(c.sigma,2);assert.equal(c.amplitude,.75);assert.equal(c.dispatches,32*(c.scheme==='maccormack'?6:4));
 const key=[c.quality,c.axis,c.courant,c.scheme].join('/');assert(!keys.has(key));keys.add(key);assert.deepEqual(c.snapshots.map(s=>s.step),[0,1,8,32]);
 let inputDye,inputLife;const comparisons=[];
 for(const s of c.snapshots){
  assert.equal(s.fields.dyeA.gpuFormat,'rgba16float');assert.equal(s.fields.flameA.gpuFormat,'r32float');
  const dye=await decode(s.fields.dyeA,c.grid,4),life=await decode(s.fields.flameA,c.grid,1);
  for(let i=0;i<dye.length;i+=4){assert.equal(dye[i],dye[i+1],'Density/temperature differ with identical seed and zero decay');assert(Number.isFinite(dye[i+2])&&dye[i+2]>=0);assert.equal(dye[i+3],0);}
  const dp=profile(dye,c.grid,c.axis,4,0,.003),lp=profile(life,c.grid,c.axis,1,0,.00003);
  if(s.step===0){
   inputDye=dp.values;inputLife=lp.values;
   for(const [actual,format,limit] of [[inputDye,'float16',.00049],[inputLife,'float32',1e-7]]){const g=gaussianProfile(actual.length,c.center,c.sigma,c.amplitude,format);actual.forEach((v,i)=>assert(Math.abs(v-g[i])<=limit,'Initial Gaussian differs'));}
   const inputKey=c.quality+'/'+c.axis;const h=[s.fields.dyeA.sha256,s.fields.flameA.sha256];if(initials.has(inputKey))assert.deepEqual(h,initials.get(inputKey),'Input differs across schemes/Courants');else initials.set(inputKey,h);
  }
  const expectedDye=transportProfile(inputDye,{courant:c.courant,steps:s.step,scheme:c.scheme,format:'float16'}),expectedLife=transportProfile(inputLife,{courant:c.courant,steps:s.step,format:'float32'});
  const error=(a,b)=>a.reduce((m,v,i)=>Math.max(m,Math.abs(v-b[i])),0),dyeError=error(dp.values,expectedDye),lifeError=error(lp.values,expectedLife);
  maximumDyeError=Math.max(maximumDyeError,dyeError);maximumLifeError=Math.max(maximumLifeError,lifeError);if(dyeError>.003)idealModelIssues.push({key,step:s.step,dyeError});const observedExpected=transportObservedHalf(inputDye,{courant:c.courant,steps:s.step,scheme:c.scheme}),observedDyeError=error(dp.values,observedExpected);maximumObservedDyeError=Math.max(maximumObservedDyeError,observedDyeError);assert(observedDyeError<=.003,'Observed sampler/storage model envelope exceeded');assert(lifeError<=.00003,'Life reference envelope exceeded');
  comparisons.push({step:s.step,dyeError,observedDyeError,lifeError,dyeSpatialError:dp.spatialError,lifeSpatialError:lp.spatialError,dye:profileMoments(dp.values),life:profileMoments(lp.values),idealUnroundedLife:profileMoments(binomialProfile(inputLife,c.courant,s.step))});
 }
 cases.push({key,quality:c.quality,axis:c.axis,courant:c.courant,scheme:c.scheme,comparisons});
}
assert.equal(keys.size,48);assert.equal(fullReadbackFiles,384);
const result={method:'independent-decoded-scalar-transport-operator-review-v1',status:'pass-scoped-observed-model-ideal-rne-model-no-go',idealModelIssues,maximumObservedDyeError,storageProbeSamples,filterProbeMaximumDifference,storageProbeSha256:sha256(storageProbeBytes),observedOracleSha256:sha256(await readFile('scripts/reference/observed-half-transport-oracle.mjs')),readerSha256:sha256(await readFile('scripts/review-scalar-transport.mjs')),oracleSha256:sha256(await readFile('scripts/reference/scalar-transport-oracle.mjs')),reportSha256:sha256(bytes),cases,fullReadbackFiles,maximumDyeError,maximumLifeError,canonicalRestorationPairs:14,receipts,limits:['Grid-unit constant velocity, no sources/pressure/collisions/cooling/lifetime depletion.','R32F lifetime vs RGBA16F dye; observed diagnostic tolerance, not universal arithmetic guarantee.','Float32 decoded level-0 payloads retained; not raw padded native GPU bytes or whole GPU state.','Ideal RNE-only storage model remains NO-GO; observed sampler/storage model bounded only on the tested adapter and samples.','MacCormack limiter is not a conservative transport proof.','No native UI, flame-look cause, normal-speed motion, cost or Windows qualification.']};
await writeFile(join(base,'review.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,cases:48,fullReadbackFiles,maximumDyeError,maximumObservedDyeError,maximumLifeError,idealModelIssues}));
