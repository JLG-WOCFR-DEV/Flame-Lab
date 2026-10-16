// Scoped model from the received Metal probe: half-rounded filter returns,
// then toward-zero storage conversion. Not a universal WebGPU contract.
import {roundBinary16,sampleLinearClamped} from './scalar-transport-oracle.mjs';
export function truncateBinary16(v){if(!Number.isFinite(v)||Math.abs(v)>65504)throw new Error('Finite half range required');if(v===0)return v;const a=Math.abs(v),step=a<2**-14?2**-24:2**(Math.floor(Math.log2(a))-10);return Math.sign(v)*Math.floor(a/step)*step;}
export function transportObservedHalf(initial,{courant,steps,scheme}){
 if(!Number.isFinite(courant)||Math.abs(courant)>1||!Number.isInteger(steps)||steps<0||steps>128||!['semi-lagrangian','maccormack'].includes(scheme))throw new Error('Invalid bounded observed model');
 let a=Float64Array.from(initial);if(a.length<2||a.length>4096||!a.every(v=>Number.isFinite(v)&&v>=0&&v<=12))throw new Error('Invalid profile');
 const filtered=(v,p)=>roundBinary16(sampleLinearClamped(v,p)),at=(v,i)=>v[Math.max(0,Math.min(v.length-1,i))];
 for(let n=0;n<steps;n++){
  const forward=Float64Array.from(a,(_,i)=>truncateBinary16(filtered(a,i-courant)));
  if(scheme==='semi-lagrangian'){a=forward;continue;}
  const corrected=Float64Array.from(forward,(v,i)=>{const estimate=Math.fround(v+Math.fround(Math.fround(a[i]-filtered(forward,i+courant))*.5)),lo=Math.floor(i-courant),left=at(a,lo),right=at(a,lo+1);return truncateBinary16(Math.max(Math.min(left,right),Math.min(Math.max(left,right),estimate)));});a=corrected;
 }
 return a;
}
