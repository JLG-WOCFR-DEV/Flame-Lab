/** Independent f32 / FTZ review of th_exchange. Does not patch GPU runtime. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';
import { liquidThermalWgsl, THERMAL_FAILURE_STAGE, THERMAL_FAILURE_REASON } from '../../../src/liquids/shaders/LiquidThermalKernels.ts';
const F=Math.fround,ftz=x=>{const v=F(x);return Math.abs(v)<2**-126?0:v;};
export function exchangeF32({ca,cb,ea,eb,h,dt,flush=false,limitTransfer=false}){
  const R=flush?ftz:F;ca=R(ca);cb=R(cb);ea=R(ea);eb=R(eb);h=R(h);dt=R(dt);
  if(ca<=0||cb<=0||h<=0)return {q:0,ea,eb,skipped:true};
  const inv=R(R(1/ca)+R(1/cb)),difference=R(R(ea/ca)-R(eb/cb));
  const exponential=R(Math.exp(R(R(-h*dt)*inv)));
  let q=R(R(difference*R(1-exponential))/inv);
  const candidate=q;
  if(limitTransfer){
    if(!Number.isFinite(q))throw new RangeError('nonfinite heat transfer');
    const source=q>=0?ea:eb;
    if(!Number.isFinite(source)||source<0)throw new RangeError('invalid heat source');
    q=q>=0?Math.min(q,source):-Math.min(-q,source);
  }
  const nextA=R(ea-q),nextB=R(eb+q);
  return {q,candidate,ea:nextA,eb:nextB,capacityRatio:ca/cb,sourceEnergy:q>=0?ea:eb,
    excess:Math.max(0,Math.abs(candidate)-(candidate>=0?ea:eb)),energyResidual:nextA+nextB-ea-eb,
    oldEnergy:ea+eb,skipped:false};
}
let seed=0x48eeda;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
const reports=[];
for(const flush of [false,true]){
  let count=0,negative=0,nonfinite=0,maxRelativeExcess=0,maxFixedResidual=0;
  const examples=[];
  for(let i=0;i<30000;i++){
    const ca=F(10**(-30+33*random())),cb=F(10**(-30+33*random()));
    const ea=i%2===0?0:F(ca*(1+5000*random())),eb=i%2===0?F(cb*(1+5000*random())):0;
    const input={ca,cb,ea,eb,h:F(10**(-20+20*random())),dt:F(1/120),flush};
    const old=exchangeF32(input),fixed=exchangeF32({...input,limitTransfer:true});
    if(!Number.isFinite(old.q)){nonfinite++;continue;}
    count++;
    if(old.ea<0||old.eb<0){negative++;if(examples.length<3)examples.push({input,old,fixed});}
    if(old.sourceEnergy>0)maxRelativeExcess=Math.max(maxRelativeExcess,old.excess/old.sourceEnergy);
    assert.ok(fixed.ea>=0&&fixed.eb>=0);
    assert.ok(Math.abs(fixed.q)<=fixed.sourceEnergy);
    const relative=Math.abs(fixed.energyResidual)/Math.max(fixed.oldEnergy,2**-126);
    maxFixedResidual=Math.max(maxFixedResidual,relative);assert.ok(relative<3e-7);
  }
  assert.ok(negative>0);
  reports.push({mode:flush?'FTZ':'gradual',count,negative,nonfinite,maxRelativeExcess,maxFixedResidual,examples});
}
const edgeInputs=[
  {ca:1,cb:1e-30,ea:0,eb:1e-27,h:1,dt:1/120},
  {ca:1e-30,cb:1,ea:1e-27,eb:0,h:1,dt:1/120},
  {ca:1,cb:1,ea:0,eb:0,h:1,dt:1/120},
  {ca:1,cb:1,ea:0,eb:1,h:0,dt:1/120},
];
for(const input of edgeInputs){const next=exchangeF32({...input,limitTransfer:true});assert.ok(next.ea>=0&&next.eb>=0);}
assert.throws(()=>exchangeF32({ca:1,cb:1,ea:Infinity,eb:0,h:1,dt:1/120,limitTransfer:true}),/nonfinite heat transfer/);
const shader=liquidThermalWgsl({stride:16,fieldOffset:44,metaOffset:37});
const exchange=shader.split('fn th_exchange(')[1].split('@compute')[0];
assert.equal(THERMAL_FAILURE_STAGE.heatExchange,10);assert.equal(THERMAL_FAILURE_REASON.invalidHeatTransfer,1100);
assert.ok(exchange.indexOf('if(!valid(th_q))')<exchange.indexOf('th_q=min(th_q,th_source)'));
assert.ok(exchange.includes('th_q=-min(-th_q,th_source)'));
assert.ok(exchange.includes('slab[th_ea]-=th_q;slab[th_eb]+=th_q;'));
assert.ok(!exchange.includes('max(0.0,slab[th_ea]')&&!exchange.includes('max(0.0,slab[th_eb]'));
const report={scope:'CPU mirror/counterexamples plus generated WGSL source contract; not GPU compilation',reports,edgeInputs,
  candidate:'Bound one shared signed transfer by its source sensible energy; never clamp final stock.',
  limitations:['Math.exp rounded to f32 is not the complete WGSL transcendental accuracy envelope.',
    'Random samples use normal positive capacities; subnormal-capacity flush-to-zero may skip an exchange.',
    'A bound on source energy alone does not qualify all local-temperature accuracy or GPU scheduling.']};
writeFileSync(artifactPath('heat-exchange-f32-review.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
