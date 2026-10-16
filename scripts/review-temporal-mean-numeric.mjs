import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {sha256} from './build-provenance/identity.mjs';
const folder=process.argv[2],bytes=await readFile(folder+'/report.json'),r=JSON.parse(bytes);
assert.equal(r.status,'received-review-pending');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,r.sourceAfter.value);
assert.equal(r.sourceBefore.value,'633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f');
for(const p of r.protocol)assert.equal(sha256(await readFile(p.path)),p.sha256);
assert.equal(r.cleanup.engineDisposed,true);assert.equal(r.cleanup.timestampDrained,true);assert.equal(r.cleanup.deviceDestroyed,true);
assert.equal(r.result.records.length,96);assert.equal(r.result.cleanup.nodesDisposed,192);assert.equal(r.result.cleanup.outputMaterialsDisposed,192);
assert.equal(r.result.cleanup.inputTargetsDisposed,2);assert.equal(r.result.cleanup.outputTargetsDisposed,2);assert.equal(r.result.cleanup.inputMaterialDisposed,1);
function half(v){
 if(v===0)return v;const sign=v<0?-1:1,x=Math.abs(v);
 if(x>=65520)return sign*Infinity;
 const exponent=x<2**-14?-14:Math.floor(Math.log2(x)),step=2**(exponent-10),q=x/step,lo=Math.floor(q),fraction=q-lo;
 const rounded=fraction>.5?lo+1:fraction<.5?lo:lo%2?lo+1:lo;return sign*rounded*step;
}
const quant=(v,format)=>format==='float16'?half(Math.fround(v)):Math.fround(v);
function oracle(c){
 const damp=Math.fround(c.damp),threshold=Math.fround(.1);let history=[0,0,0,0],valid=false;
 for(let i=0;i<c.values.length;i++){
  if(i===c.resetAt||i===c.resizeAt){history=[0,0,0,0];valid=false;}
  const x=c.values[i],now=[x,x*.5,x*.25,1].map(n=>quant(n,c.format));
  if(c.mode==='mean'){
   history=now.map((n,k)=>quant(valid?n*(1-damp)+history[k]*damp:n,c.format));valid=true;
  }else history=now.map((n,k)=>quant(Math.max(n,history[k]>threshold?history[k]*damp:0),c.format));
 }
 return history;
}
let maxF32Error=0,maxHalfError=0,totalFrames=0;const checked=[],seen=new Set();
for(const c of r.result.records){
 const key=[c.format,c.sequence,c.damp,c.mode].join('/');assert(!seen.has(key));seen.add(key);
 assert(['float32','float16'].includes(c.format));assert(['after-image','mean'].includes(c.mode));assert([.5,.84,.95].includes(c.damp));
 assert.equal(c.shots.length,2);assert.deepEqual(c.shots[0].rgba,c.shots[1].rgba);
 const expected=oracle(c);let maxError=0;
 for(const shot of c.shots){
  assert.equal(shot.frames.length,c.values.length);assert(shot.frames.every((f,i)=>Number.isInteger(f)&&(i===0||f>shot.frames[i-1])));
  assert.equal(shot.resetApplied,c.resetAt!==null||c.resizeAt!==null);assert.deepEqual(shot.historySize,c.resizeAt===null?[33,33]:[17,17]);
  assert.equal(shot.rgba.length,4);assert(shot.rgba.every(Number.isFinite));totalFrames+=shot.frames.length;
  for(let k=0;k<4;k++){
   const error=Math.abs(shot.rgba[k]-expected[k]);maxError=Math.max(maxError,error);
   const ulp=Math.abs(expected[k])<2**-14?2**-24:2**(Math.floor(Math.log2(Math.abs(expected[k])||1))-10);
   const tolerance=c.format==='float16'?ulp+8e-6*Math.max(1,Math.abs(expected[k])):8e-6*Math.max(1,Math.abs(expected[k]));
   assert(error<=tolerance,key+' channel '+k+' error '+error+' tolerance '+tolerance);
  }
 }
 if(c.format==='float32')maxF32Error=Math.max(maxF32Error,maxError);else maxHalfError=Math.max(maxHalfError,maxError);
 checked.push({key,expected,actual:c.shots[0].rgba,maxError});
}
const mean=r.result.records.find(c=>c.format==='float32'&&c.sequence==='alternating'&&c.damp===.84&&c.mode==='mean');
const maximum=r.result.records.find(c=>c.format==='float32'&&c.sequence==='alternating'&&c.damp===.84&&c.mode==='after-image');
assert(Math.abs(mean.shots[0].rgba[0]-1)<Math.abs(maximum.shots[0].rgba[0]-1));
const review={method:'independent-convex-ema-and-thresholded-maximum-gpu-numeric-review-v1',status:'pass-scoped-numeric',reportSha256:sha256(bytes),
 readerSha256:sha256(await readFile(import.meta.filename)),counts:{records:checked.length,aaPairs:checked.length,rgbaReads:192,renderedSequenceFrames:totalFrames},
 errors:{maxF32Error,maxHalfError},checked,
 scope:{gpuShaderExecuted:true,floatAndHalfHistories:true,explicitPhaseReadbacks:true,flameLookApproved:false,normalMotionQualified:false,
 nativeUi:false,defaultPromotion:false,perFrameVolumeReadback:false,physicalQualification:false,windowsNvidia:false}};
await writeFile(folder+'/review.json',JSON.stringify(review,null,2)+'\n');
console.log(JSON.stringify({status:review.status,counts:review.counts,errors:review.errors}));
