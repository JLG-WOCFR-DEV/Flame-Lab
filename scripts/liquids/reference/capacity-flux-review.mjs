/** Final-flux admissibility oracle: no runtime edits and no GPU execution.
 * Endpoints are cell indices, -1 is an external reservoir. Each signed face
 * holds two phase volumes normalized by cell volume. One scale affects both.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';
const sum=a=>a.reduce((s,x)=>s+x,0), F=Math.fround;
function inventory(w,f,faces,scales){const n=w.length,plus=Array.from({length:n},()=>[0,0]),minus=Array.from({length:n},()=>[0,0]);
  for(let j=0;j<faces.length;j++){const face=faces[j];for(let k=0;k<2;k++){
    const q=face.flux[k]*scales[j],d=q>=0?face.a:face.b,r=q>=0?face.b:face.a;
    if(d>=0)minus[d][k]+=Math.abs(q);if(r>=0)plus[r][k]+=Math.abs(q);
  }}return {plus,minus};}
export function limitFinalPhaseFluxes(w,f,faces,{sweeps=64,headroom=1e-6}={}){
  const scale=new Float64Array(faces.length).fill(1),n=w.length;
  for(let iteration=0;iteration<sweeps;iteration++){
    const {plus,minus}=inventory(w,f,faces,scale),donor=Array.from({length:n},()=>[1,1]),receiver=new Float64Array(n).fill(1);
    for(let i=0;i<n;i++){
      for(let k=0;k<2;k++){
        const room=Math.max(0,(k===0?w[i]:f[i])+plus[i][k]);
        if(minus[i][k]>room&&minus[i][k]>0)donor[i][k]=room/minus[i][k]*(1-headroom);
      }
      // Keep signed void before adding outgoing volume: a previously accepted
      // trace overfill must be corrected, not permanently hidden by max(void,0).
      const room=Math.max(0,1-w[i]-f[i]+sum(minus[i])),incoming=sum(plus[i]);
      if(incoming>room&&incoming>0)receiver[i]=room/incoming*(1-headroom);
    }
    for(let j=0;j<faces.length;j++){
      let ratio=1;const face=faces[j];
      for(let k=0;k<2;k++)if(face.flux[k]!==0){const d=face.flux[k]>=0?face.a:face.b,r=face.flux[k]>=0?face.b:face.a;
        if(d>=0)ratio=Math.min(ratio,donor[d][k]);if(r>=0)ratio=Math.min(ratio,receiver[r]);}
      scale[j]*=ratio;
    }
  }
  const {plus,minus}=inventory(w,f,faces,scale),nextW=w.map((v,i)=>v+(plus[i][0]-minus[i][0])),nextF=f.map((v,i)=>v+(plus[i][1]-minus[i][1]));
  let violation=0;for(let i=0;i<n;i++)violation=Math.max(violation,-nextW[i],-nextF[i],nextW[i]+nextF[i]-1);
  return {water:nextW,fuel:nextF,scale:Array.from(scale),violation,admissible:violation<=1e-12,
    conservationWater:sum(nextW)-sum(w),conservationFuel:sum(nextF)-sum(f)};
}
const rows=[];
// A low-order update in a full cell is 1-dt*div. FCT's anti-diffusion is zero
// for this full donor; limiting that zero correction cannot repair the base.
{
  let low=1;const values=[];for(let i=0;i<30;i++){low=F(low+F(2e-7));values.push(low);}
  assert.ok(values[4]>1+1e-6);const candidate=limitFinalPhaseFluxes([1,1],[0,0],[{a:0,b:1,flux:[2e-7,0]}]);
  assert.equal(candidate.violation,0);assert.deepEqual(candidate.water,[1,1]);
  rows.push({name:'full-cell compressive base cannot be fixed by zero anti-diffusion',lowOrderFirst:values[0],lowOrderAt5:values[4],lowOrderAt30:values[29],candidate});
}
{
  const w=[.9,.2,.3,.4],f=[.1,.8,.7,.6],volumes=[.0200005,.02,.0199995,.02];
  const faces=volumes.map((q,i)=>({a:i,b:(i+1)%4,flux:[q*w[i],q*f[i]]}));
  const candidate=limitFinalPhaseFluxes(w,f,faces);assert.ok(Math.abs(candidate.conservationWater)<1e-14);assert.ok(Math.abs(candidate.conservationFuel)<1e-14);
  // Do not silently certify incomplete iterative convergence.
  rows.push({name:'two-phase circulation with dt-divergence at most 5e-7, finite-budget result',candidate});
}
{
  const count=130,w=Array(count).fill(1),f=Array(count).fill(0),faces=Array.from({length:count-1},(_,i)=>({a:i,b:i+1,flux:[5e-6,0]}));w[0]=.5;
  const short=limitFinalPhaseFluxes(w,f,faces,{sweeps:64}),long=limitFinalPhaseFluxes(w,f,faces,{sweeps:160});
  assert.ok(short.violation>1e-6);assert.equal(long.violation,0);assert.equal(long.conservationWater,0);
  rows.push({name:'long full chain proves 64 sweeps are not a general convergence theorem',short:{violation:short.violation,admissible:short.admissible},long:{violation:long.violation,admissible:long.admissible}});
}
{
  const incoming=F(5e-8),outgoing=F(5e-8),old=F(1);
  const serial=F(F(old+incoming)-outgoing),grouped=F(old+F(incoming-outgoing));
  assert.notEqual(serial,grouped);
  rows.push({name:'f32 gather associates small fluxes before the stock',serial,grouped,realDelta:incoming-outgoing});
}
{
  // A divergence-free two-phase circulation is already admissible globally.
  // Any sequential transfer requiring pre-existing recipient void rejects its
  // first face (and therefore all faces), although material advection is real.
  const w=[.9,.2,.3,.4],f=[.1,.8,.7,.6],q=.02;
  const exact=w.map((a,i)=>a+q*w[(i+3)%4]-q*a);
  const pairwise=[...w];let acceptedFaces=0;
  for(let i=0;i<4;i++){const j=(i+1)%4;const room=Math.max(0,1-pairwise[j]-f[j]);if(room>0)acceptedFaces++;}
  assert.equal(acceptedFaces,0);assert.ok(exact.some((a,i)=>Math.abs(a-w[i])>1e-4));
  rows.push({name:'pairwise void-only fallback freezes a valid full-cell circulation',initialWater:w,divergenceFreeWater:exact,pairwiseWater:pairwise,acceptedFaces});
}
writeFileSync(artifactPath('capacity-flux-review.json'),JSON.stringify({scope:'CPU construction/oracle, no GPU claim',rows},null,2));
console.log(JSON.stringify(rows,null,2));
