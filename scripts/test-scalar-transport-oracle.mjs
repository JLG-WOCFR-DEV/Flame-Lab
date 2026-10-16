import assert from 'node:assert/strict';
import {roundBinary16,transportProfile,binomialProfile,profileMoments,gaussianProfile} from './reference/scalar-transport-oracle.mjs';
const close=(a,b,t=1e-12)=>assert(Math.abs(a-b)<=t,`${a} != ${b}`);
for(const [a,b] of [[0,0],[2**-25,0],[3*2**-25,2**-23],[1+2**-11,1],[1+3*2**-11,1+2**-9],[2-2**-11,2],[65504,65504],[-1-2**-11,-1]])assert.equal(roundBinary16(a),b);
assert(Object.is(roundBinary16(-0),-0));for(const v of [NaN,Infinity,-Infinity,65505])assert.throws(()=>roundBinary16(v));
const impulse=new Float64Array(64);impulse[16]=1;
for(const c of [-.5,.25,.5]){
 const ideal=binomialProfile(impulse,c,16),actual=transportProfile(impulse,{courant:c,steps:16,format:'float64'}),m=profileMoments(ideal);
 actual.forEach((v,i)=>close(v,ideal[i]));close(m.sum,1);close(m.center,16+16*c);close(m.variance,16*Math.abs(c)*(1-Math.abs(c)));
}
for(const format of ['float16','float32']){
 const g=gaussianProfile(64,16,2,.75,format);
 for(const scheme of ['semi-lagrangian','maccormack']){
  assert.deepEqual(transportProfile(g,{courant:0,steps:32,scheme,format}),g);
  const shifted=transportProfile(impulse,{courant:1,steps:32,scheme,format});assert.equal(shifted[48],1);close(profileMoments(shifted).sum,1);
  const scalar=transportProfile(g,{courant:.5,steps:32,scheme,format});assert(scalar.every(v=>v>=0&&v<=.75));
 }
 const affine=Float64Array.from({length:64},(_,i)=>i/64);
 const shiftedAffine=transportProfile(affine,{courant:.25,steps:1,scheme:'maccormack',format});
 for(let i=2;i<62;i++)close(shiftedAffine[i],(i-.25)/64);
 const sl=profileMoments(transportProfile(g,{courant:.5,steps:32,format})),mc=profileMoments(transportProfile(g,{courant:.5,steps:32,scheme:'maccormack',format})),initial=profileMoments(g);
 assert(sl.variance>initial.variance+7.8);assert(mc.peak>sl.peak);assert(Math.abs(sl.sum/initial.sum-1)<.01);
}
for(const options of [{courant:1.1,steps:1},{courant:0,steps:129},{courant:0,steps:-1},{courant:NaN,steps:1},{courant:0,steps:1,format:'bad'},{courant:0,steps:1,scheme:'bad'}])assert.throws(()=>transportProfile(impulse,options));
assert.throws(()=>transportProfile([1,-1],{courant:0,steps:1}));assert.throws(()=>profileMoments([0,0]));
console.log('[scalar-transport-oracle] storage ties, identity, translation, binomial moments, bounded limiter and input budgets pass; CPU only.');
