import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { gunzipSync } from 'node:zlib';
import utils from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
import { jetStripeSignal } from './diagnose-jet-stripes.mjs';
const folder=process.argv[2],bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes);
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);
const source='633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.sourceBefore.value,source);assert.equal(r.sourceAfter.value,source);assert.equal((await fingerprintRuntimeSource(process.cwd())).value,source);
for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
const ref=await readFile(r.reference.path);assert.equal(sha256(ref),r.reference.sha256);const prior=JSON.parse(ref);
const s=r.result;assert.deepEqual(s.fieldHashesBefore,s.fieldHashesAfter);assert.deepEqual(s.fieldHashesBefore,prior.result.fieldHashesBefore);assert.equal(Object.keys(s.fieldHashesBefore).length,7);
assert.deepEqual(s.camera,prior.result.camera);assert(Math.abs(s.clock-3)<1e-8);assert.deepEqual(s.grid,[64,64,128]);
for(const v of Object.values(s.status))assert.equal(v,true);assert.deepEqual(s.errors,[]);assert.deepEqual(s.cleanup,{disposedPasses:3,destroyedAttributes:3});
const readPayload=async m=>{assert.equal(basename(m.file),m.file);assert.equal(m.format,'little-endian-float32-gzip-v1');
 const compressed=await readFile(join(folder,m.file));assert.equal(compressed.length,m.compressedBytes);assert.equal(sha256(compressed),m.compressedSha256);
 const b=gunzipSync(compressed);assert.equal(b.length,m.uncompressedBytes);assert.equal(b.length,m.values*4);assert.equal(sha256(b),m.sha256);
 const a=new Float32Array(m.values);for(let i=0;i<a.length;i++){a[i]=b.readFloatLE(i*4);assert(Number.isFinite(a[i]));}return a;};
const fields={},stats={};assert.deepEqual(s.fields.map(f=>f.name),['dyeA','flameA','velocityA']);
for(const f of s.fields){assert.deepEqual(f.grid,s.grid);assert.equal(f.components,f.name==='flameA'?1:4);assert.equal(f.data.sha256,s.fieldHashesBefore[f.name]);
 const a=await readPayload(f.data);assert.equal(a.length,64*64*128*f.components);fields[f.name]=a;
 stats[f.name]=Array.from({length:f.components},(_,c)=>{let min=Infinity,max=-Infinity,sum=0;for(let i=c;i<a.length;i+=f.components){min=Math.min(min,a[i]);max=Math.max(max,a[i]);sum+=a[i];}return{min,max,mean:sum/(a.length/f.components)};});}
const channels=['coordinates','raw-dye','medium','optical','full-emission','film-emission','gas-emission'];
let rawMaxError=0,opticalMaxError=0,emissionDecompositionMaxError=0,mediumTemperatureChanged=0,mediumTemperatureMaxDelta=0,filmActive=0,gasActive=0,gasLuminance=0,opticalSum=0,densitySum=0;
const mass=[];for(let z=0;z<128;z++){let sum=0;for(let i=0;i<4096;i++)sum+=Math.max(0,fields.flameA[z*4096+i]);mass.push(sum);}
const peak=mass.indexOf(Math.max(...mass)),centre=Math.max(2,Math.min(125,peak)),indices=[centre-2,centre,centre+2];
assert.deepEqual(s.sliceSelection,{method:'three-planes-around-life-mass-peak-v1',peak,centre,indices,planeMass:mass});
const sliceStats=[];assert.deepEqual(s.slices.map(p=>p.z),indices);
for(const p of s.slices){assert.equal(p.width,64);assert.equal(p.height,64);assert.deepEqual(p.channels,channels);assert.equal(p.shots.length,2);
 const a=await readPayload(p.shots[0]),b=await readPayload(p.shots[1]);assert.equal(p.shots[0].sha256,p.shots[1].sha256);assert.deepEqual(a,b);assert.equal(a.length,64*64*7*4);
 const at=(i,c,k)=>a[(i*7+c)*4+k],sampleStats=channels.map(()=>({min:[Infinity,Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity,-Infinity]}));
 for(let i=0;i<4096;i++){const x=i%64,y=Math.floor(i/64),voxel=(p.z*64+y)*64+x;
  for(let k=0;k<4;k++){assert.equal(at(i,0,k),k===0?(x+.5)/64:k===1?(y+.5)/64:k===2?(p.z+.5)/128:1);
   rawMaxError=Math.max(rawMaxError,Math.abs(at(i,1,k)-fields.dyeA[voxel*4+k]));}
  const glow=Math.min(1,Math.max(0,fields.flameA[voxel]*5));opticalMaxError=Math.max(opticalMaxError,Math.abs(at(i,3,0)-glow),Math.abs(at(i,3,1)-glow*.9));assert.equal(at(i,3,2),0);assert.equal(at(i,3,3),1);
  const delta=Math.abs(at(i,2,1)-at(i,1,1));if(delta>1e-5)mediumTemperatureChanged++;mediumTemperatureMaxDelta=Math.max(mediumTemperatureMaxDelta,delta);
  let fuel=0,gas=0;for(let k=0;k<3;k++){const full=at(i,4,k),film=at(i,5,k),g=at(i,6,k),error=Math.abs(full-film-g);
   emissionDecompositionMaxError=Math.max(emissionDecompositionMaxError,error);assert(error<=2e-5*Math.max(1,Math.abs(full),Math.abs(film),Math.abs(g)));fuel=Math.max(fuel,Math.abs(film));gas=Math.max(gas,Math.abs(g));}
  if(fuel>1e-6)filmActive++;if(gas>1e-6)gasActive++;
  gasLuminance+=.2126*at(i,6,0)+.7152*at(i,6,1)+.0722*at(i,6,2);opticalSum+=at(i,3,1);densitySum+=at(i,2,0);
  channels.forEach((_,c)=>{for(let k=0;k<4;k++){sampleStats[c].min[k]=Math.min(sampleStats[c].min[k],at(i,c,k));sampleStats[c].max[k]=Math.max(sampleStats[c].max[k],at(i,c,k));}});
 }
 sliceStats.push({z:p.z,statistics:sampleStats});
}
assert(rawMaxError<=1e-6,'Voxel-centre raw dye mismatch '+rawMaxError);assert(opticalMaxError<=1e-5,'Optical voxel-centre mismatch '+opticalMaxError);
assert.deepEqual(s.diagnosticGain,{method:'selected-slice-emission-luminance-matching-v1',gasLuminance,opticalSum,densitySum,lifeGain:gasLuminance/opticalSum,densityGain:gasLuminance/densitySum,screenLuminanceMatched:false});
const modes=['original','emission-only','gas-only','film-only','scatter-only','life-only','density-only','return'];assert.equal(s.records.length,16);
const signals=[];let pngCount=0;const seen=new Set();
for(const record of s.records){assert([40,128].includes(record.budget));assert(modes.includes(record.mode));const key=record.budget+':'+record.mode;assert(!seen.has(key));seen.add(key);
 assert.equal(record.requestedSteps,record.budget);assert.equal(record.effectiveSteps,record.budget);assert.equal(record.materialSteps,record.budget);assert.equal(record.shots.length,2);assert.deepEqual(record.targets,{scene:[879,779],volume:[369,327]});
 for(const shot of record.shots){const m=shot.png;assert.equal(basename(m.file),m.file);const b=await readFile(join(folder,m.file)),p=utils.PNG.sync.read(b);assert.equal(b.length,m.bytes);assert.equal(sha256(b),m.sha256);assert.equal(sha256(p.data),m.pixelSha256);assert.deepEqual([p.width,p.height],[879,779]);assert(shot.calls>=3);pngCount++;}
 assert.equal(record.shots[0].png.pixelSha256,record.shots[1].png.pixelSha256);assert(record.shots[1].frame>record.shots[0].frame);
 const p=utils.PNG.sync.read(await readFile(join(folder,record.shots[0].png.file)));signals.push({budget:record.budget,mode:record.mode,...jetStripeSignal(p)});
}
for(const budget of [40,128]){const original=s.records.find(p=>p.budget===budget&&p.mode==='original'),returned=s.records.find(p=>p.budget===budget&&p.mode==='return');
 assert.equal(original.shots[0].png.pixelSha256,returned.shots[0].png.pixelSha256);
 const reference=prior.result.records.find(p=>p.mode===(budget===40?'original':'reference128'));assert.equal(original.shots[0].png.pixelSha256,reference.shots[0].png.pixelSha256);
 assert.equal(signals.find(p=>p.budget===budget&&p.mode==='original').verdict,'red-local-striation-proxy');}
assert.deepEqual(r.cleanup,{disposed:true,timestampDrained:true,deviceDestroyed:true});
const review={method:'held-stripe-fields-and-contributions-independent-review-v1',status:'pass-scoped-diagnostic-receipt',sourceSha256:source,reportSha256:sha256(bytes),readerSha256:sha256(await readFile(import.meta.filename)),proxySha256:sha256(await readFile('scripts/diagnose-jet-stripes.mjs')),
 counts:{rawFields:3,rawFieldValues:s.fields.reduce((n,f)=>n+f.data.values,0),slicePlanes:3,slicePoints:12288,sliceAaPairs:3,slicePayloads:6,pngCount,aaPairs:16,returnPairs:2,referencePairs:2,fieldPairs:7},
 rawMaxError,opticalMaxError,emissionDecompositionMaxError,mediumTemperatureChanged,mediumTemperatureMaxDelta,filmActive,gasActive,sliceSelection:s.sliceSelection,diagnosticGain:s.diagnosticGain,fieldStatistics:stats,sliceStatistics:sliceStats,signals,
 scope:{...r.scope,rawDecodedFieldsReceived:true,actualMaterialSamplerProbed:true,componentDecompositionIsNotOpticalCompositeAdditivity:true,proxyIsNotQualityAcceptance:true,rootCauseProven:false}};
await writeFile(join(folder,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,counts:review.counts,rawMaxError,opticalMaxError,mediumTemperatureChanged,mediumTemperatureMaxDelta,filmActive,gasActive,signals}));
