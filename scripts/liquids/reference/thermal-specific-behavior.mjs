import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';
import { specificGuard, ENERGY_FTZ_BOUND_J } from './thermal-specific-guard.mjs';
const F=Math.fround,ftz=x=>{const v=F(x);return Math.abs(v)<2**-126?0:v;};
const rows=[];
{
  const donorAlpha=F(2.05904637e-28),donorEnergy=F(3.0726409e-31),q=F(3.01092324056e-36);
  const expected=F(q*F(donorEnergy/donorAlpha)),flushed=ftz(expected);
  assert.ok(expected>0&&expected<2**-126);assert.equal(flushed,0);
  const guard=specificGuard({oldAlpha:0,oldEnergy:0,outgoing:0,incoming:[{alpha:donorAlpha,energy:donorEnergy,flux:q}],alpha:q,energy:flushed});
  assert.equal(guard.ok,true);
  rows.push({name:'observed subnormal final energy accepts bounded FTZ only',expected,flushed,guard});
  const normalQ=F(2.50599948577872e-36),normalAlpha=F(1e-23),normalE=F(normalAlpha*69.0619);
  const normalExpected=normalQ*(normalE/normalAlpha);
  const rejected=specificGuard({oldAlpha:0,oldEnergy:0,outgoing:0,incoming:[{alpha:normalAlpha,energy:normalE,flux:normalQ}],alpha:normalQ,energy:0});
  assert.ok(normalExpected>900*ENERGY_FTZ_BOUND_J);assert.equal(rejected.ok,false);
  rows.push({name:'previous normal expected energy must still reject zero flux',normalExpected,rejected});
}
{
  // Conservative mixed-FTZ scenario: the mass gather flushes a subnormal
  // phase face while its energy evaluation preserves q and produces normal J.
  // This isolates the fraction-error * upstream-specific term in the guard.
  const a=F(1e-36),E=F(a*1000),q=F(2**-127),faceE=F(q*1000),E2=F(E+faceE);
  const guard=specificGuard({oldAlpha:a,oldEnergy:E,outgoing:0,
    incoming:[{alpha:a,energy:E,flux:q}],alpha:a,energy:E2});
  assert.ok(q<2**-126&&faceE>2**-126);
  assert.ok(E2>guard.highEnergy+guard.relativeEnergyMargin+guard.directEnergyFtzJ);
  assert.equal(guard.ok,true);
  rows.push({name:'fraction FTZ term is necessary independently of energy FTZ',q,faceE,E2,guard});
}
{
  // Instrumented q was a normal f32, so a final-result FTZ excuse is invalid.
  // A Float32Array models the storage boundary; the flux pass has no access
  // to donor E/alpha and cannot reconstruct the underflowing intermediate.
  const q=F(2.50599948577872e-36),a=F(1e-23),E=F(a*69.0619);
  for(const [mode,R] of [['gradual',F],['flush-subnormal',ftz]]){
    const scratch=new Float32Array([R(E/a)]),flux=R(q*scratch[0]);
    const reassociated=R(R(q*E)/a);
    assert.equal(reassociated,0);assert.ok(flux>2**-126);
    assert.ok(Math.abs(flux-q*(E/a))/(q*(E/a))<3e-7);
    rows.push({name:'separate quotient storage prevents qE underflow for observed normal face flux',mode,q,alpha:a,energy:E,specific:scratch[0],flux,reassociated});
  }
}
for(const [mode,R] of [['gradual',F],['flush-subnormal',ftz]]){
  const a=R(1e-26),E=R(a*1e6),q=R(a*.999),a2=R(a-q);
  const bad=R(R(q*E)/a),good=R(q*R(E/a));
  const badE=R(E-bad),goodE=R(E-good);
  const badGuard=specificGuard({oldAlpha:a,oldEnergy:E,outgoing:q,incoming:[],alpha:a2,energy:badE});
  const guard=specificGuard({oldAlpha:a,oldEnergy:E,outgoing:q,incoming:[],alpha:a2,energy:goodE});
  assert.equal(bad,0);assert.equal(badGuard.ok,false);assert.equal(guard.ok,true);
  rows.push({name:'trace flux division precedes multiplication',mode,alpha:a,energy:E,flux:q,bad,good,badGuard,guard});
}
assert.equal(specificGuard({oldAlpha:0,oldEnergy:0,outgoing:0,incoming:[],alpha:0,energy:1e-30}).ok,false);
assert.equal(specificGuard({oldAlpha:0,oldEnergy:0,outgoing:0,incoming:[],alpha:0,energy:0}).ok,true);
{
  const alpha=ftz(1e-36),V=ftz(1e-5),rho=750,cp=2200;
  const serial=ftz(ftz(ftz(alpha*V)*rho)*cp),grouped=ftz(alpha*ftz(ftz(V*rho)*cp));
  assert.equal(serial,0);assert.ok(grouped>0);
  rows.push({name:'separate capacity-order FTZ counterexample, runtime unchanged',alpha,serial,grouped});
}
let seed=0xabc123,samples=0,maxRelativeExcursion=0;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
for(const R of [F,ftz])for(let i=0;i<2000;i++){
  const a=R(10**(-27+26*random())),spec=R(1+1e6*random()),E=R(a*spec),q=R(a*.999*random());
  const donorAlpha=R(10**(-27+26*random())),donorE=R(donorAlpha*(1+1e6*random())),incoming=R(donorAlpha*.9*random());
  const outE=R(q*R(E/a)),inE=R(incoming*R(donorE/donorAlpha));
  const a2=R(a+R(incoming-q)),E2=R(E+R(inE-outE));
  const guard=specificGuard({oldAlpha:a,oldEnergy:E,outgoing:q,incoming:[{alpha:donorAlpha,energy:donorE,flux:incoming}],alpha:a2,energy:E2});
  assert.equal(guard.ok,true,JSON.stringify({i,a,E,q,guard}));
  maxRelativeExcursion=Math.max(maxRelativeExcursion,Math.max(0,guard.specific-guard.high,guard.low-guard.specific)/guard.high);samples++;
}
const report={scope:'CPU fround and simulated FTZ guard constructions; no GPU proof',samples,maxRelativeExcursion,rows};
writeFileSync(artifactPath('thermal-specific-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
