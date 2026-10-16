import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { THERMAL_FORCE as C, thermalVolumeForce, thermalFaceAcceleration, thermalTopAcceleration,
  thermalForceDt, liquidThermalForcesWgsl } from '../../../src/liquids/shaders/LiquidThermalForces.ts';
import { artifactPath } from './artifact-path.mjs';
const rows=[],test=(name,fn)=>{rows.push({name,pass:true,...fn()});console.log('PASS',name);};
const force=(T,alpha=1,ambient=293.15)=>thermalVolumeForce({gasFraction:alpha,gasCapacity:1,gasEnergy:T-C.referenceK,ambientK:ambient});
const near=(a,b,t=1e-12)=>assert.ok(Math.abs(a-b)<=t,`${a} != ${b}`);
test('ambient temperature, zero gas fraction and unfilled gas volume give zero force',()=>{
  near(force(293.15),0);near(force(500,1,500),0);near(force(2000,0),0);
  near(thermalVolumeForce({gasFraction:1,gasEnergy:0,gasCapacity:0,ambientK:350}),0);return {};
});
test('small temperature anomaly tends to linear buoyancy with known nonlinear correction',()=>{
  const ambient=310,delta=.01,exact=thermalTopAcceleration(force(ambient+delta,1,ambient),C.rhoAir);
  const linear=C.gravity*delta/ambient,relativeError=Math.abs(exact-linear)/linear;
  near(relativeError,delta/(ambient+delta),1e-10);assert.ok(relativeError<3.3e-5);
  return {acceleration:exact,linear,relativeError};
});
test('high temperature saturates below g and a cold anomaly is explicitly bounded',()=>{
  const hot=thermalTopAcceleration(force(1e12),C.rhoAir);
  const cold=thermalTopAcceleration(force(293.15,1,1000),C.rhoAir);
  assert.ok(hot<C.gravity && hot>.999999*C.gravity);near(cold,-C.gravity);return {hot,cold};
});
test('same mechanical beta suppresses force in dense mixture and across liquid interface',()=>{
  const hot=force(1500),air=thermalTopAcceleration(hot,1.2);
  const fraction=.01,rho=1.2+(1000-1.2)*.99;
  const dense=thermalTopAcceleration(force(1500,fraction),rho);
  const interfaceA=thermalFaceAcceleration(hot,0,1.2,1000);
  near(dense/air,fraction*1.2/rho);assert.ok(dense<air*1.3e-5);assert.ok(interfaceA<air*.0012);
  return {air,dense,interfaceA,denseRatio:dense/air};
});
test('all valid temperature/fraction states obey absolute acceleration bound',()=>{
  let maximum=0;
  for(const ambient of [293.15,310,600,1000])for(const T of [293.15,310,400,1000,3000,1e12])for(const alpha of [0,.01,.5,1]){
    const a=thermalTopAcceleration(force(T,alpha,ambient),1.2+(1000-1.2)*(1-alpha));
    assert.ok(Number.isFinite(a)&&Math.abs(a)<=C.maxThermalAcceleration*(1+1e-12));maximum=Math.max(maximum,Math.abs(a));
  }
  return {maximum};
});
test('frozen quadratic dt includes both gravity bounds before source mutation',()=>{
  let maximumCfl=0;
  for(const dy of [.005,.015,.1])for(const rate of [0,1,20,5000]){
    const dt=thermalForceDt({rate,dy});const bounded=dt*rate+dt*dt*C.maxCombinedAcceleration/dy;
    assert.ok(bounded<=.45*(1+1e-12));assert.ok(dt<=thermalForceDt({rate,dy,enabled:false}));maximumCfl=Math.max(maximumCfl,bounded);
  }
  return {maximumCfl,bound:C.maxCombinedAcceleration};
});
test('invalid inventory and coefficient fail rather than silently removing a force',()=>{
  for(const change of [{gasEnergy:NaN},{gasEnergy:-1},{gasCapacity:-1},{gasFraction:1.1},{ambientK:290}])
    assert.throws(()=>thermalVolumeForce({gasFraction:1,gasEnergy:0,gasCapacity:1,ambientK:293.15,...change}),RangeError);
  assert.throws(()=>thermalVolumeForce({gasFraction:1,gasEnergy:1,gasCapacity:0,ambientK:293.15}),RangeError);
  assert.throws(()=>thermalFaceAcceleration(1,1,.1,1.2),RangeError);return {};
});
test('helper WGSL declares no bindings, entry points or activation',()=>{
  const shader=liquidThermalForcesWgsl({ambientK:310});assert.ok(shader.includes('THF_AMBIENT:f32=310;'));
  assert.ok(!shader.includes('@binding')&&!shader.includes('@compute'));
  writeFileSync(artifactPath('thermal-forces-review.wgsl'),shader);return {shaderBytes:shader.length};
});
const files=['../../../src/liquids/shaders/LiquidThermalForces.ts','thermal-forces-behavior.mjs'];
writeFileSync(artifactPath('thermal-forces-results.json'),JSON.stringify({scope:'CPU algebra and helper generation; no GPU execution or circulation proof',rows,
  hashes:Object.fromEntries(files.map(p=>[p,createHash('sha256').update(readFileSync(new URL(p,import.meta.url))).digest('hex')]))},null,2));
console.log(`${rows.length}/${rows.length} passed`);
