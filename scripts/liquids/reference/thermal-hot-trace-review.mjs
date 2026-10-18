/** Local analytical counterexamples and committed-snapshot inspection only.
 * Does not identify the rejected GPU stage without failure instrumentation.
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';
const ref=293.15,cpL=2200,cpV=2000,L=300000,mass=1e-6;
const examples=[1000,1793.15,2213,3000].map(T=>{
  const E=mass*cpL*(T-ref),onset=340;
  // Assume ample interface/receiver demand, then apply the CURRENT energy
  // bound exactly. This avoids attributing an inadmissible requested dm to GPU.
  const maximum=Math.min(mass,Math.max(0,E-mass*cpL*(onset-ref))/(L+cpV*(T-ref)-cpL*(onset-ref)));
  const dm=maximum*(1-1e-6);
  const removed=dm*(L+cpV*(T-ref)),remainingEnergy=E-removed;
  const afterK=ref+remainingEnergy/((mass-dm)*cpL);
  const commonExcess=(E-L*dm)/(cpL*(mass-dm)+cpV*dm);
  const commonLiquid=(mass-dm)*cpL*commonExcess,commonVapour=dm*cpV*commonExcess;
  assert.ok(commonLiquid>=0&&commonVapour>=0&&commonExcess<1.11*(T-ref));
  assert.ok(Math.abs(commonLiquid+commonVapour+L*dm-E)<1e-12);
  return {T,effectiveLatent:L+(cpV-cpL)*(T-ref),mass,dm,beforeEnergy:E,remainingEnergy,afterK,
    proposedCommonK:ref+commonExcess,proposedRemainingEnergy:commonLiquid,
    // Formation + vapor sensible + liquid sensible remains conserved exactly
    // up to f64 rounding despite an inadmissible local temperature response.
    energyResidual:remainingEnergy+dm*cpV*(T-ref)+dm*L-E};
});
assert.ok(examples[2].remainingEnergy>0&&examples[2].afterK>1e7);
assert.ok(examples.every(x=>Math.abs(x.energyResidual)<1e-12));
const raw=JSON.parse(readFileSync(new URL('../../../artifacts/liquids/browser-64-thermal-heating-first/heated.json',import.meta.url),'utf8'));
const structure=Object.fromEntries(Object.entries(raw).filter(([,v])=>!Array.isArray(v)).map(([k,v])=>[k,v&&typeof v==='object'?Object.keys(v):v]));
const fields=raw.thermal.fields,V=raw.dx*raw.dy*raw.depth;
const hottestFuel=raw.alphaF.map((a,i)=>({cell:i,x:i%raw.width,y:Math.floor(i/raw.width),alpha:a,
  energy:fields.fuelEnergyJ[i],capacity:a*V*750*cpL,
  K:a>0?ref+fields.fuelEnergyJ[i]/(a*V*750*cpL):ref})).sort((a,b)=>b.K-a.K).slice(0,8);
const hottestGas=fields.gasEnergyJ.map((E,i)=>{
  const C=fields.fuelVapourKg[i]*2000+fields.oxygenKg[i]*918+fields.productsKg[i]*1500+fields.steamKg[i]*1860+fields.inertKg[i]*1040;
  return {cell:i,energy:E,capacity:C,K:C>0?ref+E/C:ref};
}).sort((a,b)=>b.K-a.K).slice(0,4);
// Independent transport mechanism: final phase outflow can spend incoming
// stock, while explicit energy outflow cannot yet spend its incoming energy.
const transport={oldMass:1,inMass:1,outMass:2-1e-6,oldEnergy:1,inEnergy:10};
transport.finalMass=transport.oldMass+transport.inMass-transport.outMass;
transport.rawOutEnergy=transport.outMass*transport.oldEnergy/transport.oldMass;
transport.limitedOutEnergy=Math.min(transport.oldEnergy,transport.rawOutEnergy);
transport.finalEnergy=transport.oldEnergy+transport.inEnergy-transport.limitedOutEnergy;
transport.finalSpecificEnergy=transport.finalEnergy/transport.finalMass;
assert.ok(transport.finalSpecificEnergy>1e6);
// Report structure first; committed data cannot reconstruct the uncommitted
// failure candidate or the historical maximum's exact operator provenance.
const report={scope:'CPU local closure counterexamples; no GPU launch',criticalFuelK:ref+L/(cpL-cpV),examples,hottestFuel,hottestGas,transport,snapshotStructure:structure};
writeFileSync(artifactPath('thermal-hot-trace-review.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
