import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createThermalGrid, thermalBalance, thermalTotals, THERMO } from './thermo.mjs';
import { transportThermalMac } from './thermal-mac.mjs';
import { seedThermalTemperatures } from './thermal-initial.mjs';
import { artifactPath } from './artifact-path.mjs';
import { liquidThermalWgsl, THERMAL_FIELDS, THERMAL_META, THERMAL_META_COUNT, THERMAL_FAILURE_STAGE, THERMAL_FAILURE_REASON, THERMAL_ENTRIES, THERMAL_POST_TRANSPORT, THERMAL_ENERGY_FTZ_BOUND_J, THERMAL_FRACTION_FTZ_BOUND } from '../../../src/liquids/shaders/LiquidThermalKernels.ts';
import { ENERGY_FTZ_BOUND_J, FRACTION_FTZ_BOUND } from './thermal-specific-guard.mjs';
import { LIQUID_FIELDS, LIQUID_META, LIQUID_META_BYTES, liquidComputeWgsl } from '../../../src/liquids/shaders/LiquidKernels.ts';
const coldMetaCount=Object.keys(LIQUID_META).length;
const rows = [], test = (name, fn) => { const values = fn(); rows.push({ name, pass: true, ...values }); console.log('PASS', name); };
const controls = s => ({dt: THERMO.maxDt, u: new Float64Array((s.width+1)*s.height), v: new Float64Array(s.width*(s.height+1)),
  waterFluxX: new Float64Array((s.width+1)*s.height), fuelFluxX: new Float64Array((s.width+1)*s.height),
  waterFluxY: new Float64Array(s.width*(s.height+1)), fuelFluxY: new Float64Array(s.width*(s.height+1)) });
const close = (a,b,t=1e-11) => assert.ok(Math.abs(a-b)<=t, `${a} != ${b}`);
const balanced = s => { const b=thermalBalance(s); close(b.massResidual,0); close(b.energyResidual,0,1e-7); return { massResidual:b.massResidual, energyResidual:b.energyResidual }; };

test('zero MAC is identity, no boundary oxygen relaxation',()=>{
  const s=createThermalGrid({width:3,height:3});s.gas.oxygen[4]=0;
  const before=structuredClone(s);transportThermalMac(s,controls(s));
  assert.deepEqual(s.gas,before.gas);assert.deepEqual(s.gasEnergy,before.gasEnergy);return {};
});
test('ambient enters ONLY through open top, with ledger',()=>{
  const s=createThermalGrid({width:3,height:3}),c=controls(s);c.v[3*3+1]=-.1;
  const before=s.gas.oxygen.reduce((a,b)=>a+b,0),r=transportThermalMac(s,c);
  assert.ok(r.boundaryIn.oxygen>0);close(s.gas.oxygen.reduce((a,b)=>a+b,0)-before,r.boundaryIn.oxygen);
  close(s.gas.oxygen[4],1.2*s.V*.233);return balanced(s);
});
test('non-reference ambient inflow carries sensible enthalpy in the boundary ledger',()=>{
  const s=createThermalGrid({width:3,height:3,initialTemperature:300}),c=controls(s);c.v[10]=-.1;c.ambientK=300;
  const r=transportThermalMac(s,c);
  assert.ok(r.energyIn>0);close(r.energyIn,(r.boundaryIn.oxygen*918+r.boundaryIn.inert*1040)*(300-293.15));
  close(r.boundaryIn.fuel,0);close(r.boundaryIn.steam,0);
  return {ambientK:300,boundaryIn:r.boundaryIn,energyIn:r.energyIn,...balanced(s)};
});
test('freed liquid cell does not locally replenish gas',()=>{
  const water=new Float64Array(9);water[4]=1;
  const s=createThermalGrid({width:3,height:3,water}),c=controls(s);
  // Liquid translates right with matched total volume flux. Its vacated cell
  // has no gas flux and remains underdense. This is an explicit model limit.
  c.waterNext=new Float64Array(water);c.waterNext[4]=.9;c.waterNext[5]=.1;
  c.waterFluxX[1*4+2]=.1;c.u[1*4+2]=.1*s.dx/c.dt;
  // Receiver gas must leave through another face to provide physical capacity.
  c.v[2*3+2]=.1*s.dy/c.dt;
  transportThermalMac(s,c);
  close(s.gas.oxygen[4],0);close(s.gas.inert[4],0);return balanced(s);
});
test('two liquid sensible energies follow signed final phase fluxes',()=>{
  const water=new Float64Array(9),fuel=new Float64Array(9);water[4]=.3;water[5]=.3;fuel[4]=.2;fuel[5]=.2;
  const s=createThermalGrid({width:3,height:3,water,fuel,initialTemperature:450}),c=controls(s);
  c.waterNext=new Float64Array(water);c.fuelNext=new Float64Array(fuel);
  c.waterNext[4]-=.04;c.waterNext[5]+=.04;c.fuelNext[4]+=.03;c.fuelNext[5]-=.03;
  c.waterFluxX[6]=.04;c.fuelFluxX[6]=-.03;c.u[6]=.01*s.dx/c.dt;
  const ew=s.waterEnergy[4],ef=s.fuelEnergy[5];
  transportThermalMac(s,c);close(s.waterEnergy[4],ew*(1-.04/.3));close(s.fuelEnergy[5],ef*(1-.03/.2));return balanced(s);
});
test('gas species and enthalpy share the same capacity factor',()=>{
  const s=createThermalGrid({width:3,height:3,initialTemperature:500}),c=controls(s);c.u[6]=.04;
  const o=s.gas.oxygen[4],n=s.gas.inert[4],e=s.gasEnergy[4];
  transportThermalMac(s,c);close(s.gas.oxygen[4]/o,s.gas.inert[4]/n);close(s.gasEnergy[4]/e,s.gas.oxygen[4]/o);
  return balanced(s);
});
test('capacity failure is transactional and does not hide mass',()=>{
  const s=createThermalGrid({width:3,height:3}),c=controls(s);c.waterNext=new Float64Array(9);c.waterNext[4]=1;
  const before=structuredClone(s);assert.throws(()=>transportThermalMac(s,c),/capacity unresolved/);assert.deepEqual(s,before);return {};
});
test('historical energy-only limiter closes hot/cold countercurrent ledger (not current mass-cap acceptance)',()=>{
  const water=new Float64Array(9).fill(.5),fuel=new Float64Array(9).fill(.25);
  const s=createThermalGrid({width:3,height:3,water,fuel}),c=controls(s);
  s.waterEnergy[4]=100;s.fuelEnergy[4]=50;s.ledger.initialEnergy=thermalTotals(s).energy;
  // Two divergence-free loops sharing the hot center. Each liquid transfers
  // 1.6 times its center inventory OUT, compensated by cold incoming liquid.
  // Opposite signs on every face exercise simultaneous phase counterflow.
  for(const [axis,face,sign] of [['x',6,1],['y',8,1],['x',10,-1],['y',7,-1],
    ['x',5,-1],['y',3,-1],['x',1,1],['y',4,1]]){
    const wf=axis==='x'?c.waterFluxX:c.waterFluxY,ff=axis==='x'?c.fuelFluxX:c.fuelFluxY;
    wf[face]=sign*.4;ff[face]=-sign*.2;
    (axis==='x'?c.u:c.v)[face]=(wf[face]+ff[face])*(axis==='x'?s.dx:s.dy)/c.dt;
  }
  const naiveWaterCenter=100-2*.4/.5*100,naiveFuelCenter=50-2*.2/.25*50;
  assert.ok(naiveWaterCenter<0 && naiveFuelCenter<0);
  const r=transportThermalMac(s,c);
  assert.deepEqual(s.water,water);assert.deepEqual(s.fuel,fuel);
  assert.ok(s.waterEnergy.every(x=>x>=0) && s.fuelEnergy.every(x=>x>=0));
  close(s.waterEnergy.reduce((a,b)=>a+b,0),100);close(s.fuelEnergy.reduce((a,b)=>a+b,0),50);
  assert.ok(r.limitedEnergyTransport>=90);
  return {naiveWaterCenter,naiveFuelCenter,limitedEnergyTransport:r.limitedEnergyTransport,
    finalCenterWaterJ:s.waterEnergy[4],finalCenterFuelJ:s.fuelEnergy[4],...balanced(s)};
});
test('phase initialization preserves differently heated subcell rectangles',()=>{
  const seed=seedThermalTemperatures({cells:2,ambientK:310,cellVolume:1e-5,portions:[
    {cell:0,material:'water',fraction:.2,temperatureK:350},
    {cell:0,material:'water',fraction:.3,temperatureK:500},
    {cell:0,material:'fuel',fraction:.25,temperatureK:400}]});
  close(seed.initialWaterK[0],440);close(seed.initialFuelK[0],400);
  close(seed.initialWaterK[1],310);close(seed.initialFuelK[1],310);
  close(seed.EW[0],.5*1e-5*1000*4180*(440-293.15));
  close(seed.EF[0],.25*1e-5*750*2200*(400-293.15));
  close(seed.EG[0],.25*1e-5*1.2*(.233*918+.767*1040)*(310-293.15));
  const shader=liquidThermalWgsl({stride:12,fieldOffset:LIQUID_FIELDS.length,metaOffset:coldMetaCount,ambientK:310});
  assert.ok(shader.includes('TH_INITIAL_W_K') && shader.includes('TH_INITIAL_F_K') && shader.includes('TH_AMBIENT:f32=310;'));
  assert.ok(!shader.includes('TH_INITIAL_K'));
  return {waterK:seed.initialWaterK[0],fuelK:seed.initialFuelK[0],gasK:310,
    EW:seed.EW[0],EF:seed.EF[0],EG:seed.EG[0]};
});
test('thermal WGSL interface fits slab and declared meta without new binding',()=>{
  const thermal=liquidThermalWgsl({stride:12,fieldOffset:LIQUID_FIELDS.length,metaOffset:coldMetaCount});
  const full=liquidComputeWgsl(3,3,.01,.01,.1,12,64)+thermal;
  assert.equal(/\b(?:undefined|NaN)\b/.test(full),false);
  assert.equal(THERMAL_FIELDS.length,new Set(THERMAL_FIELDS).size);
  assert.equal(THERMAL_POST_TRANSPORT.length+3,216);
  assert.equal(THERMAL_POST_TRANSPORT[0],'th_liquidSpecific');
  assert.equal(THERMAL_POST_TRANSPORT[1],'th_liquidFluxX');
  assert.equal(THERMAL_POST_TRANSPORT[2],'th_liquidFluxY');
  assert.ok(THERMAL_FIELDS.includes('LIQUID_SPECIFIC_W')&&THERMAL_FIELDS.includes('LIQUID_SPECIFIC_F'));
  for(const axis of ['X','Y']){
    const flux=thermal.split(`fn th_liquidFlux${axis}(`)[1].split('@compute')[0];
    assert.ok(flux.includes('TH_LIQUID_SPECIFIC_W'));
    assert.ok(!flux.includes('TH_STATE1')&&!flux.includes('th_e/th_a')&&!flux.includes('/th_alpha'));
  }
  assert.equal(THERMAL_POST_TRANSPORT.indexOf('th_evapResolve'),THERMAL_POST_TRANSPORT.indexOf('th_evapBudget')+1);
  assert.equal(THERMAL_POST_TRANSPORT.indexOf('th_evapApply'),THERMAL_POST_TRANSPORT.indexOf('th_evapResolve')+1);
  assert.equal(THERMAL_POST_TRANSPORT.filter(x=>x==='th_gasBudget').length,64);
  assert.equal(THERMAL_META_COUNT,50);
  assert.equal(THERMAL_ENERGY_FTZ_BOUND_J,ENERGY_FTZ_BOUND_J);
  assert.equal(ENERGY_FTZ_BOUND_J,16*2**-126);
  assert.equal(THERMAL_FRACTION_FTZ_BOUND,FRACTION_FTZ_BOUND);
  assert.equal(FRACTION_FTZ_BOUND,9*2**-126);
  assert.deepEqual(['failureAlpha1','failureAlpha2','failureEnergy1','failureEnergy2',
    'failureFluxL','failureFluxR','failureFluxB','failureFluxT',
    'failureEnergyFluxL','failureEnergyFluxR','failureEnergyFluxB','failureEnergyFluxT'].map(k=>THERMAL_META[k]),
  Array.from({length:12},(_,i)=>38+i));
  assert.deepEqual(['failureStage','failureReason','failureCell','failureValue','failureLimit'].map(k=>THERMAL_META[k]),[33,34,35,36,37]);
  assert.equal(THERMAL_FAILURE_STAGE.transport,3);assert.equal(THERMAL_FAILURE_REASON.negativeChannelBase,200);
  assert.ok(thermal.includes('let th_previous=atomicOr(&stateMeta[M_flag],1025u)'));
  assert.ok(thermal.includes('if((th_previous&1024u)==0u)'));
  assert.ok(!thermal.includes('th_fail()'));
  assert.equal(coldMetaCount*4,LIQUID_META_BYTES);
  assert.deepEqual(Object.values(LIQUID_META).sort((a,b)=>a-b),Array.from({length:coldMetaCount},(_,i)=>i));
  const thermalIndices=[...thermal.matchAll(/const TH_M_\w+:u32=(\d+)u;/g)].map(x=>Number(x[1]));
  assert.deepEqual(thermalIndices,Array.from({length:THERMAL_META_COUNT},(_,i)=>coldMetaCount+i));
  const metaBytes=(coldMetaCount+THERMAL_META_COUNT)*4;
  const alignedMetaBytes=Math.ceil(metaBytes/16)*16;
  assert.ok(thermalIndices.every(i=>i>=coldMetaCount && i*4<alignedMetaBytes));
  assert.equal((full.match(/@binding\(/g)||[]).length,3);
  for(const entry of THERMAL_ENTRIES)assert.ok(full.includes(`fn ${entry}(`),entry);
  assert.equal(/\b(?:meta|of|target)\s*[:=]/.test(thermal),false);
  writeFileSync(artifactPath('thermal-combined-review.wgsl'),full);
  return { thermalFields:THERMAL_FIELDS.length, metaBytes, alignedMetaBytes, coldMetaCount, shaderBytes:full.length, dispatchesPerSubstep:THERMAL_POST_TRANSPORT.length+3,
    note:'Source contract only; no WGSL compilation or GPU execution.' };
});
const files=['thermal-initial.mjs','thermal-mac.mjs','thermal-mac-behavior.mjs','../../../src/liquids/shaders/LiquidThermalKernels.ts'];
writeFileSync(artifactPath('thermal-mac-results.json'),JSON.stringify({ scope:'CPU f64 MAC thermal transport, not GPU validation',rows,
  hashes:Object.fromEntries(files.map(p=>[p,createHash('sha256').update(readFileSync(new URL(p,import.meta.url))).digest('hex')]))},null,2));
console.log(`${rows.length}/${rows.length} passed`);
