/** Scalar f32 graph oracle for final shared-face repair. Not a WGSL compiler
 * or GPU memory-model test. Four slots follow left/right/bottom/top gather.
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';
const F=Math.fround, add=(a,b)=>F(a+b), sub=(a,b)=>F(a-b), mul=(a,b)=>F(a*b);
const total=a=>a.reduce((s,v)=>s+v,0), epsilon=2**-23;
function cellFluxes(n,faces){
  const q=Array.from({length:n},()=>[Array(4).fill(0),Array(4).fill(0)]);
  for(const face of faces)for(let k=0;k<2;k++){
    if(face.a>=0)q[face.a][k][face.axis==='y'?3:1]=face.flux[k];
    if(face.b>=0)q[face.b][k][face.axis==='y'?2:0]=face.flux[k];
  }
  return q;
}
function gather(w,f,faces){
  const q=cellFluxes(w.length,faces),next=[w,f].map((a,k)=>a.map((v,i)=>
    add(v,sub(add(q[i][k][0],q[i][k][2]),add(q[i][k][1],q[i][k][3])))));
  let violation=0;
  for(let i=0;i<w.length;i++)violation=Math.max(violation,-next[0][i],-next[1][i],sub(add(next[0][i],next[1][i]),1));
  return {water:next[0],fuel:next[1],violation};
}
export function repairF32(w,f,input,{sweeps=10}={}){
  w=w.map(F);f=f.map(F);
  const faces=input.map(x=>({...x,flux:x.flux.map(F)}));
  let state=gather(w,f,faces),iterations=0,limitedFaces=0;
  if(state.violation<=0)return {...state,faces,iterations,limitedFaces,failed:false};
  for(let s=0;s<sweeps;s++){
    const q=cellFluxes(w.length,faces);
    const ratios=q.map((phase,i)=>{
      const signed=phase.map(a=>[a[0],-a[1],a[2],-a[3]]);
      const inout=a=>[a.map(x=>Math.max(0,x)).reduce(add,0),a.map(x=>Math.max(0,-x)).reduce(add,0)];
      const [iw,ow]=inout(signed[0]),[iff,of]=inout(signed[1]);
      const [it,ot]=inout(signed[0].map((v,j)=>add(v,signed[1][j])));
      const ratio=(room,out)=>{const r=out>0?Math.min(1,F(Math.max(0,room)/out)):1;return r<1?mul(r,F(1-2e-6)):r;};
      return [ratio(add(w[i],iw),ow),ratio(add(f[i],iff),of),ratio(add(sub(sub(1,w[i]),f[i]),ot),it)];
    });
    for(const face of faces){
      let scale=1;
      for(let k=0;k<2;k++){
        const donor=face.flux[k]>0?face.a:face.flux[k]<0?face.b:-1;
        if(donor>=0)scale=Math.min(scale,ratios[donor][k]);
      }
      const qtotal=add(...face.flux),receiver=qtotal>0?face.b:qtotal<0?face.a:-1;
      if(receiver>=0)scale=Math.min(scale,ratios[receiver][2]);
      if(scale<1)limitedFaces++;
      face.flux=face.flux.map(v=>mul(v,scale));
    }
    state=gather(w,f,faces);iterations=s+1;
    if(state.violation<=epsilon)break;
  }
  return {...state,faces,iterations,limitedFaces,failed:state.violation>epsilon};
}
// Four cells around a square, with signed face directions in canonical slots.
const square=q=>[
  {a:0,b:1,axis:'x',flux:q[0]}, {a:1,b:3,axis:'y',flux:q[1]},
  {a:2,b:3,axis:'x',flux:q[2].map(x=>-x)}, {a:0,b:2,axis:'y',flux:q[3].map(x=>-x)},
];
const rows=[];
{
  const tiny=F(5e-8),faces=square(Array.from({length:4},()=>[tiny,0]));
  let w=[1,1,1,1],f=[0,0,0,0],serial=1,attempts=0;
  for(let step=0;step<2000;step++){
    const next=repairF32(w,f,faces);assert.equal(next.failed,false);attempts+=Number(next.iterations>0);w=next.water;f=next.fuel;
    serial=sub(add(serial,tiny),tiny);
  }
  assert.deepEqual(w,[1,1,1,1]);assert.equal(attempts,0);
  rows.push({name:'2000 balanced tiny-flux steps preserve full stock with canonical gather',water:w,attempts,serialOneCell:serial});
}
for(const sweeps of [6,10,226]){
  let w=[.75,.25,.5,.125].map(F),f=w.map(x=>sub(1,x)),attempts=0,maxViolation=0,maxIterations=0;
  const initial=[total(w),total(f)];let rejected=null,committedSteps=0;
  for(let step=0;step<2000;step++){
    const order=[0,1,3,2],q=order.map(i=>[mul(.02,w[i]),mul(.02,f[i])]);
    // A small compressive mismatch exercises the repair without abandoning
    // a nonuniform material circulation; alternating sign avoids biased drive.
    q[0]=q[0].map(x=>mul(x,step%2?1.00002:0.99998));
    const next=repairF32(w,f,square(q),{sweeps});
    if(next.failed){rejected={step,candidateViolation:next.violation,iterations:next.iterations,oldWater:w,oldFuel:f};break;}
    attempts+=Number(next.iterations>0);maxIterations=Math.max(maxIterations,next.iterations);committedSteps++;
    maxViolation=Math.max(maxViolation,next.violation);w=next.water;f=next.fuel;
  }
  const residuals=[total(w)-initial[0],total(f)-initial[1]];
  assert.ok(residuals.every(x=>Math.abs(x)<2e-4));assert.ok(committedSteps>0);
  if(rejected)assert.ok(rejected.candidateViolation>epsilon);
  rows.push({name:'bounded attempt of 2000 full mixed circulation steps with residual compression',sweeps,committedSteps,rejected,water:w,fuel:f,attempts,maxIterations,maxViolation,massFractionResiduals:residuals});
}
{
  const next=repairF32([.1],[.2],[{a:0,b:-1,axis:'y',flux:[.15,.3]}]);
  assert.equal(next.failed,false);assert.ok(next.water[0]>=0&&next.fuel[0]>=0);
  const outlet=next.faces[0].flux;
  assert.ok(Math.abs(next.water[0]+outlet[0]-.1)<1e-8);
  assert.ok(Math.abs(next.fuel[0]+outlet[1]-.2)<2e-8);
  assert.equal(F(outlet[1]/outlet[0]),2);
  rows.push({name:'open top limits common donor factor and accounts outlet',water:next.water,fuel:next.fuel,outlet,iterations:next.iterations});
}
{
  const next=repairF32([F(1+5e-7)],[0],[],{sweeps:10});
  assert.equal(next.failed,true);assert.equal(next.water[0],F(1+5e-7));
  rows.push({name:'preexisting overfill with no transport is refused, never clamped',water:next.water,violation:next.violation,iterations:next.iterations,failed:next.failed});
}
writeFileSync(artifactPath('capacity-flux-f32.json'),JSON.stringify({scope:'CPU fround scalar graph oracle; no GPU compilation or runtime proof',epsilon,rows},null,2));
console.log(JSON.stringify(rows,null,2));
