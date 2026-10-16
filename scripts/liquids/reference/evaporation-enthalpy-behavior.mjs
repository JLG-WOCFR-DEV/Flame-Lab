import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';
import { resolveEvaporation } from './evaporation-enthalpy.mjs';
const F=Math.fround,ref=293.15,rows=[];
const materials={water:{rho:1000,cpLiquid:4180,cpVapour:1860,latent:2260000},fuel:{rho:750,cpLiquid:2200,cpVapour:2000,latent:300000}};
let sampled=0,maxRelativeEnergyResidual=0,maxRelativeMassResidual=0;
for(const [material,props] of Object.entries(materials))for(const exponent of [0,-3,-10,-20,-30])for(const T of [400,1000,1793.15,2213,3000,50000]){
  const alpha=F(10**exponent),volume=F(1e-5),mass=F(F(alpha*volume)*props.rho),energy=F(F(mass*props.cpLiquid)*F(T-ref));
  // The accepted request is capped by energy as well as inventory. A zero
  // request at low water T is legitimate; temperatures are numerical fixtures.
  const maximum=Math.min(mass*(1-4e-6),energy/props.latent*.8),moved=F(maximum);
  const transfers=[.1,.15,.2,.25,.3].map(s=>F(moved*s));
  const next=resolveEvaporation({alpha,volume,energy,transfers,...props,f32:true});
  assert.ok(next.alpha>=0&&next.energy>=0&&Number.isFinite(next.excessK));
  assert.ok(next.excessK<=1.000001*(T-ref)*Math.max(1,props.cpLiquid/props.cpVapour));
  const er=Math.abs(next.energyResidual)/Math.max(energy,1e-38),mr=Math.abs(next.massResidual)/Math.max(mass,1e-38);
  maxRelativeEnergyResidual=Math.max(maxRelativeEnergyResidual,er);maxRelativeMassResidual=Math.max(maxRelativeMassResidual,mr);
  assert.ok(er<8e-7,`energy ${material}/${T}/${exponent}: ${er}`);assert.ok(mr<4e-7,`mass ${mr}`);sampled++;
}
for(const material of ['water','fuel']){
  const props=materials[material],volume=1,alpha=1,T=5000,mass=alpha*volume*props.rho,energy=mass*props.cpLiquid*(T-ref);
  const next=resolveEvaporation({alpha,volume,energy,transfers:[mass],...props,f32:true});
  assert.equal(next.alpha,0);assert.equal(next.energy,0);assert.ok(Number.isFinite(next.excessK));
  rows.push({name:'complete conversion has no orphan sensible energy',material,...next});
}
{
  const identity=resolveEvaporation({alpha:.25,volume:1,energy:0,transfers:[0,0],...materials.fuel,f32:true});
  assert.equal(identity.energy,0);assert.equal(identity.alpha,.25);
  assert.throws(()=>resolveEvaporation({alpha:.1,volume:1,energy:1,transfers:[1],...materials.fuel}),/budget/);
}
{
  const mass=1e-6,T=2213,props=materials.fuel;
  const next=resolveEvaporation({alpha:mass/props.rho,volume:1,energy:mass*props.cpLiquid*(T-ref),transfers:[mass*(1-1e-6)],...props});
  assert.ok(ref+next.excessK<2300);assert.ok(Math.abs(next.energyResidual)<1e-12);
  rows.push({name:'hot fuel counterexample now remains finite',temperatureK:ref+next.excessK,...next});
}
const report={scope:'CPU f32/f64 local enthalpy closure; not compiled GPU',sampled,maxRelativeEnergyResidual,maxRelativeMassResidual,rows};
writeFileSync(artifactPath('evaporation-enthalpy-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
