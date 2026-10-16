import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { gunzipSync } from 'node:zlib';
import utils from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const folder=process.argv[2],bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes);
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);
const source='633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.sourceBefore.value,source);assert.equal(r.sourceAfter.value,source);assert.equal((await fingerprintRuntimeSource(process.cwd())).value,source);
for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
const ref=await readFile(r.reference.path);assert.equal(sha256(ref),r.reference.sha256);const prior=JSON.parse(ref);
const payload=async m=>{assert.equal(basename(m.file),m.file);assert.equal(m.format,'little-endian-float32-gzip-v1');const c=await readFile(join(folder,m.file));assert.equal(c.length,m.compressedBytes);assert.equal(sha256(c),m.compressedSha256);
 const b=gunzipSync(c);assert.equal(b.length,m.uncompressedBytes);assert.equal(b.length,m.values*4);assert.equal(sha256(b),m.sha256);const a=new Float32Array(m.values);for(let i=0;i<a.length;i++){a[i]=b.readFloatLE(i*4);assert(Number.isFinite(a[i]));}return a;};
const profiles={safe:{grid:[64,64,128],steps:40,cheap:true,volume:[369,327]},balanced:{grid:[80,80,160],steps:56,cheap:false,volume:[615,545]}};
const channels=['original','mirror','limit4','optical','voxel-uvw','mirror-position','limit4-position','velocity-gate','base-uvw'],modes=['original','mirror','limit4','return'];
let states=0,points=0,activePoints=0,pngCount=0,aaPairs=0,mirrorPairs=0,returnPairs=0,referencePairs=0,sliceAaPairs=0,sourceFieldValues=0,mirrorMaxError=0,maxCpuCoordinateErrorCells=0,maxBoundedDisplacementCells=0;
const seenCases=new Set(),seenFiles=new Set(),statistics=[],f=Math.fround,clamp=x=>Math.min(1,Math.max(0,x)),toleranceCells=.0002;
assert.equal(r.cases.length,16);
for(const c of r.cases){
 assert(Object.hasOwn(profiles,c.quality));assert(['torche','animated-jet'].includes(c.recipe));assert(['semi-lagrangian','maccormack'].includes(c.scheme));assert.equal(typeof c.f1,'boolean');
 const id=[c.quality,c.recipe,c.scheme,c.f1].join(':');assert(!seenCases.has(id));seenCases.add(id);assert.equal(c.environment.adapterIsFallback,false);
 const old=prior.cases.find(p=>p.quality===c.quality&&p.recipe===c.recipe&&p.scheme===c.scheme&&p.f1===c.f1&&!p.repeat),profile=profiles[c.quality];assert(old);assert.deepEqual(c.series.map(s=>s.target),[3,6]);assert.deepEqual(c.prepared.document,old.prepared.document);assert.deepEqual(c.prepared.camera,old.prepared.camera);
 for(const s of c.series){
  states++;const baseline=old.series.find(p=>p.target===s.target);assert.deepEqual(s.grid,profile.grid);assert.deepEqual(s.profile,{defaultRaySteps:profile.steps,cheapVolumeSampling:profile.cheap});
  assert.deepEqual(s.fieldHashesBefore,s.fieldHashesAfter);assert.deepEqual(s.fieldHashesBefore,baseline.fieldHashesBefore);assert.equal(Object.keys(s.fieldHashesBefore).length,7);assert.deepEqual(s.camera,baseline.camera);assert.equal(s.clock,baseline.clock);assert(Math.abs(s.clock-s.target)<1e-8);
  assert.deepEqual(s.cleanup,{disposedPasses:3,destroyedAttributes:3});assert.deepEqual(s.errors,[]);for(const v of Object.values(s.status))assert.equal(v,true);
  const selection=s.selection,component=c.f1?0:1,components=c.f1?1:4,field=c.f1?'flameA':'dyeA',values=await payload(selection.data),n=s.grid.reduce((a,b)=>a*b,1),planeSize=s.grid[0]*s.grid[1];
  assert.equal(selection.field,field);assert.equal(selection.component,component);assert.equal(selection.components,components);assert.equal(values.length,n*components);assert.equal(selection.data.sha256,s.fieldHashesBefore[field]);sourceFieldValues+=values.length;
  const mass=[];for(let z=0;z<s.grid[2];z++){let sum=0;for(let i=0;i<planeSize;i++)sum+=Math.max(0,values[(z*planeSize+i)*components+component]);mass.push(sum);}
  assert(Math.max(...mass)>0);const peak=mass.indexOf(Math.max(...mass)),centre=Math.max(2,Math.min(s.grid[2]-3,peak)),planes=[centre-2,centre,centre+2];assert.equal(selection.peak,peak);assert.equal(selection.centre,centre);assert.deepEqual(selection.mass,mass);assert.deepEqual(selection.planes,planes);assert.deepEqual(s.slices.map(p=>p.z),planes);
  const nx=Math.ceil(s.grid[0]/2),ny=Math.ceil(s.grid[1]/2),state={quality:c.quality,recipe:c.recipe,scheme:c.scheme,f1:c.f1,target:s.target,planes,points:0,activePoints:0,mirrorMaxError:0,maxOriginalDisplacementCells:0,maxBoundedDisplacementCells:0,maxCpuCoordinateErrorCells:0,maxTemperatureDelta:0,meanTemperatureDelta:0};
  for(const p of s.slices){
   assert.equal(p.width,nx);assert.equal(p.height,ny);assert.equal(p.stride,2);assert.deepEqual(p.channels,channels);assert.equal(p.shots.length,2);const a=await payload(p.shots[0]),b=await payload(p.shots[1]);assert.equal(a.length,nx*ny*36);assert.deepEqual(a,b);assert.equal(p.shots[0].sha256,p.shots[1].sha256);sliceAaPairs++;
   const at=(i,channel,k)=>a[(i*9+channel)*4+k];
   for(let i=0;i<nx*ny;i++){
    points++;state.points++;const gate=at(i,7,3);assert(gate===0||gate===1);activePoints+=gate;state.activePoints+=gate;
    for(let k=0;k<4;k++){const e=Math.abs(at(i,0,k)-at(i,1,k));mirrorMaxError=Math.max(mirrorMaxError,e);state.mirrorMaxError=Math.max(state.mirrorMaxError,e);}
    const uv=[((i%nx)*2+.5)/s.grid[0],(Math.floor(i/nx)*2+.5)/s.grid[1],(p.z+.5)/s.grid[2]];for(let k=0;k<3;k++)assert(Math.abs(at(i,4,k)-f(uv[k]))<=1e-7);assert.equal(at(i,4,3),1);
    const base=[0,1,2].map(k=>at(i,8,k)),d=[0,1,2].map(k=>f(f(at(i,7,k)/f(s.world.size[k]))*f(.15))),largest=Math.max(...d.map((v,k)=>Math.abs(f(v*s.grid[k])))),factor=Math.min(1,f(4/Math.max(largest,f(1e-8))));
    for(let k=0;k<3;k++)for(const[channel,multiplier]of[[5,1],[6,factor]]){
     const actual=at(i,channel,k),expected=gate?clamp(f(base[k]+f(d[k]*multiplier))):base[k],error=Math.abs(actual-expected)*s.grid[k],shift=Math.abs(actual-base[k])*s.grid[k];assert(error<=toleranceCells);
     state.maxCpuCoordinateErrorCells=Math.max(state.maxCpuCoordinateErrorCells,error);maxCpuCoordinateErrorCells=Math.max(maxCpuCoordinateErrorCells,error);
     if(channel===6){assert(shift<=4+toleranceCells);state.maxBoundedDisplacementCells=Math.max(state.maxBoundedDisplacementCells,shift);maxBoundedDisplacementCells=Math.max(maxBoundedDisplacementCells,shift);}else state.maxOriginalDisplacementCells=Math.max(state.maxOriginalDisplacementCells,shift);
    }
    assert.equal(at(i,5,3),1);assert.equal(at(i,6,3),1);assert.equal(at(i,8,3),1);
    if(!c.f1)assert.deepEqual([at(i,3,0),at(i,3,1),at(i,3,2),at(i,3,3)],[1,0,0,1]);
    else {assert(at(i,3,0)>=0&&at(i,3,0)<=1);assert(Math.abs(at(i,3,1)-at(i,3,0)*.9)<=1e-6);assert.equal(at(i,3,2),0);assert.equal(at(i,3,3),1);}
    const dt=Math.abs(at(i,0,1)-at(i,2,1));state.maxTemperatureDelta=Math.max(state.maxTemperatureDelta,dt);state.meanTemperatureDelta+=dt;
   }
  }
  state.meanTemperatureDelta/=state.points;statistics.push(state);assert.equal(s.records.length,8);const seenRecords=new Set();
  for(const p of s.records){
   assert([profile.steps,128].includes(p.budget));assert(modes.includes(p.mode));const rid=p.budget+':'+p.mode;assert(!seenRecords.has(rid));seenRecords.add(rid);
   assert.equal(p.requestedSteps,p.budget);assert.equal(p.effectiveSteps,p.budget);assert.equal(p.materialSteps,p.budget);assert.equal(p.optics.active,c.f1);assert.deepEqual(p.targets,{scene:[879,779],volume:profile.volume});assert.equal(p.shots.length,2);
   for(const shot of p.shots){const m=shot.png;assert.equal(basename(m.file),m.file);assert(!seenFiles.has(m.file));seenFiles.add(m.file);const bytes=await readFile(join(folder,m.file)),png=utils.PNG.sync.read(bytes);
    assert.equal(bytes.length,m.bytes);assert.equal(sha256(bytes),m.sha256);assert.equal(sha256(png.data),m.pixelSha256);assert.deepEqual([png.width,png.height],[879,779]);assert(shot.calls>=3);pngCount++;}
   assert.equal(p.shots[0].png.pixelSha256,p.shots[1].png.pixelSha256);assert(p.shots[1].frame>p.shots[0].frame);aaPairs++;
  }
  for(const budget of [profile.steps,128]){const original=s.records.find(p=>p.budget===budget&&p.mode==='original');assert.equal(original.shots[0].png.pixelSha256,s.records.find(p=>p.budget===budget&&p.mode==='mirror').shots[0].png.pixelSha256);mirrorPairs++;
   assert.equal(original.shots[0].png.pixelSha256,s.records.find(p=>p.budget===budget&&p.mode==='return').shots[0].png.pixelSha256);returnPairs++;}
  assert.equal(s.records.find(p=>p.budget===128&&p.mode==='original').shots[0].png.pixelSha256,baseline.records.find(p=>p.optics===c.f1).shots[0].png.pixelSha256);referencePairs++;
 }
}
assert.equal(mirrorMaxError,0);assert.equal(r.cleanup.length,16);for(const c of r.cleanup)assert.deepEqual(c,{disposed:true,timestampDrained:true,deviceDestroyed:true});
const review={method:'cell-bounded-warp-scenes-paths-independent-matrix-review-v1',status:'pass-scoped-matrix-bounds-parity-and-receipt',sourceSha256:source,reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),
 counts:{cases:r.cases.length,states,probePoints:points,activePoints,sliceAaPairs,sourceFieldValues,pngCount,aaPairs,mirrorPairs,returnPairs,referencePairs,fieldPairs:states*7},mirrorMaxError,maxCpuCoordinateErrorCells,maxBoundedDisplacementCells,coordinateToleranceCells:toleranceCells,statistics,
 scope:{...r.scope,selectedCoordinateBoundsQualified:true,allRayDirectionsCertified:false,visualQualityQualified:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,mirrorMaxError,maxCpuCoordinateErrorCells,maxBoundedDisplacementCells,statistics}));
