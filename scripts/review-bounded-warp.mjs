import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { gunzipSync } from 'node:zlib';
import utils from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
import { jetStripeSignal } from './diagnose-jet-stripes.mjs';
const folder=process.argv[2],bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes);
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);
const source='633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.sourceBefore.value,source);assert.equal(r.sourceAfter.value,source);assert.equal((await fingerprintRuntimeSource(process.cwd())).value,source);
for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
const refBytes=await readFile(r.reference.path);assert.equal(sha256(refBytes),r.reference.sha256);const prior=JSON.parse(refBytes),s=r.result;
assert.deepEqual(s.fieldHashesBefore,s.fieldHashesAfter);assert.deepEqual(s.fieldHashesBefore,prior.result.fieldHashesBefore);assert.equal(Object.keys(s.fieldHashesBefore).length,7);
assert.deepEqual(s.camera,prior.result.camera);assert.equal(s.clock,prior.result.clock);assert.deepEqual(s.grid,[64,64,128]);assert.deepEqual(s.world,prior.result.world);
for(const v of Object.values(s.status))assert.equal(v,true);assert.deepEqual(s.errors,[]);assert.deepEqual(s.cleanup,{disposedPasses:3,destroyedAttributes:3});
const payload=async(m,root)=>{assert.equal(basename(m.file),m.file);const c=await readFile(join(root,m.file));assert.equal(c.length,m.compressedBytes);assert.equal(sha256(c),m.compressedSha256);
 const b=gunzipSync(c);assert.equal(b.length,m.uncompressedBytes);assert.equal(b.length,m.values*4);assert.equal(sha256(b),m.sha256);const out=new Float32Array(m.values);for(let i=0;i<out.length;i++){out[i]=b.readFloatLE(i*4);assert(Number.isFinite(out[i]));}return out;};
const channels=['original','mirror','limit1','limit2','limit4','bypass','optical','voxel-uvw','mirror-position','limit1-position','limit2-position','limit4-position','bypass-position','velocity-gate','base-uvw'];
assert.deepEqual(s.slices.map(p=>p.z),[76,78,80]);const statistics=Object.fromEntries(['mirror','limit1','limit2','limit4','bypass'].map(n=>[n,{maxTemperatureDeltaToOriginal:0,meanTemperatureDeltaToOriginal:0,meanTemperatureDeltaToBypass:0,maxDisplacementCells:0,maxCpuCoordinateErrorCells:0}]));
let mirrorMaxError=0,previousMediumMaxError=0,previousOpticalMaxError=0,activePoints=0,points=0;
const f=Math.fround,clamp=x=>Math.min(1,Math.max(0,x)),limits=[null,1,2,4,0],names=['mirror','limit1','limit2','limit4','bypass'],coordinateToleranceCells=.0002;
for(const p of s.slices){assert.equal(p.width,64);assert.equal(p.height,64);assert.deepEqual(p.channels,channels);assert.equal(p.shots.length,2);
 const a=await payload(p.shots[0],folder),b=await payload(p.shots[1],folder);assert.equal(a.length,4096*15*4);assert.deepEqual(a,b);assert.equal(p.shots[0].sha256,p.shots[1].sha256);
 const old=prior.result.slices.find(q=>q.z===p.z),previous=await payload(old.shots[0],dirname(r.reference.path));
 const at=(i,c,k)=>a[(i*15+c)*4+k];
 for(let i=0;i<4096;i++){points++;const x=i%64,y=Math.floor(i/64),gate=at(i,13,3);assert(gate===0||gate===1);activePoints+=gate;
  for(let k=0;k<4;k++){assert.equal(at(i,7,k),k===0?(x+.5)/64:k===1?(y+.5)/64:k===2?(p.z+.5)/128:1);
   mirrorMaxError=Math.max(mirrorMaxError,Math.abs(at(i,0,k)-at(i,1,k)));
   previousMediumMaxError=Math.max(previousMediumMaxError,Math.abs(at(i,0,k)-previous[(i*7+2)*4+k]));
   previousOpticalMaxError=Math.max(previousOpticalMaxError,Math.abs(at(i,6,k)-previous[(i*7+3)*4+k]));}
  const base=[0,1,2].map(k=>at(i,14,k)),d=[0,1,2].map(k=>f(f(at(i,13,k)/f(s.world.size[k]))*f(.15))),largest=Math.max(...d.map((v,k)=>Math.abs(f(v*s.grid[k]))));
  for(let mode=0;mode<5;mode++){const n=names[mode],limit=limits[mode],factor=limit===null?1:Math.min(1,f(limit/Math.max(largest,f(1e-8))));const st=statistics[n];
   const dt=Math.abs(at(i,mode+1,1)-at(i,0,1));st.maxTemperatureDeltaToOriginal=Math.max(st.maxTemperatureDeltaToOriginal,dt);st.meanTemperatureDeltaToOriginal+=dt;st.meanTemperatureDeltaToBypass+=Math.abs(at(i,mode+1,1)-at(i,5,1));
   for(let k=0;k<3;k++){const actual=at(i,mode+8,k),expected=gate?clamp(f(base[k]+f(d[k]*factor))):base[k],error=Math.abs(actual-expected)*s.grid[k],shift=Math.abs(actual-base[k])*s.grid[k];
    st.maxCpuCoordinateErrorCells=Math.max(st.maxCpuCoordinateErrorCells,error);st.maxDisplacementCells=Math.max(st.maxDisplacementCells,shift);
    assert(error<=coordinateToleranceCells,n+' coordinate error '+error);if(limit!==null)assert(shift<=limit+coordinateToleranceCells,n+' exceeded bound '+shift);
   }
   assert.equal(at(i,mode+8,3),1);
  }
 }
}
assert.equal(mirrorMaxError,0);assert.equal(previousMediumMaxError,0);assert.equal(previousOpticalMaxError,0);
for(const st of Object.values(statistics)){st.meanTemperatureDeltaToOriginal/=points;st.meanTemperatureDeltaToBypass/=points;}
const modes=['original','mirror','limit1','limit2','limit4','bypass','return'];assert.equal(s.records.length,14);const seen=new Set(),signals=[];let pngCount=0;
for(const p of s.records){assert([40,128].includes(p.budget));assert(modes.includes(p.mode));const id=p.budget+':'+p.mode;assert(!seen.has(id));seen.add(id);
 assert.equal(p.requestedSteps,p.budget);assert.equal(p.effectiveSteps,p.budget);assert.equal(p.materialSteps,p.budget);assert.equal(p.shots.length,2);assert.deepEqual(p.targets,{scene:[879,779],volume:[369,327]});
 for(const shot of p.shots){const m=shot.png;assert.equal(basename(m.file),m.file);const b=await readFile(join(folder,m.file)),png=utils.PNG.sync.read(b);assert.equal(b.length,m.bytes);assert.equal(sha256(b),m.sha256);assert.equal(sha256(png.data),m.pixelSha256);assert.deepEqual([png.width,png.height],[879,779]);assert(shot.calls>=3);pngCount++;}
 assert.equal(p.shots[0].png.pixelSha256,p.shots[1].png.pixelSha256);assert(p.shots[1].frame>p.shots[0].frame);signals.push({budget:p.budget,mode:p.mode,...jetStripeSignal(utils.PNG.sync.read(await readFile(join(folder,p.shots[0].png.file))))});
}
for(const budget of [40,128]){const original=s.records.find(p=>p.budget===budget&&p.mode==='original');for(const mode of ['mirror','return'])assert.equal(original.shots[0].png.pixelSha256,s.records.find(p=>p.budget===budget&&p.mode===mode).shots[0].png.pixelSha256);
 assert.equal(original.shots[0].png.pixelSha256,prior.result.records.find(p=>p.budget===budget&&p.mode==='original').shots[0].png.pixelSha256);}
assert.deepEqual(r.cleanup,{disposed:true,timestampDrained:true,deviceDestroyed:true});
const review={method:'held-bounded-warp-sampler-independent-review-v1',status:'pass-scoped-sampler-coordinate-and-receipt',sourceSha256:source,reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),proxySha256:sha256(await readFile('scripts/diagnose-jet-stripes.mjs')),
 counts:{probePoints:points,activePoints,sliceAaPairs:3,slicePayloads:6,pngCount,aaPairs:14,mirrorPairs:2,returnPairs:2,referencePairs:2,fieldPairs:7},mirrorMaxError,previousMediumMaxError,previousOpticalMaxError,coordinateToleranceCells,statistics,signals,
 scope:{...r.scope,selectedProbeDisplacementBoundVerified:true,allRayDirectionsCertified:false,proxyIsNotVisualApproval:true,physicalQualification:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,statistics,signals:signals.map(p=>({budget:p.budget,mode:p.mode,value:p.localVerticalHighpassMeanCodes}))}));
