import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { artifactPath } from './artifact-path.mjs';
import { reactF32 } from './reaction-f32.mjs';
const F=Math.fround,bits=new Uint32Array(1),floats=new Float32Array(bits.buffer);
let seed=0x5eed1234,count=0,oldFailures=0,firstOldFailure=null,maxRelativeResidual=0;
for(let exponent=1;exponent<250;exponent+=3)for(let trial=0;trial<1000;trial++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  bits[0]=(exponent<<23)|(seed&0x7fffff);const oxygen=floats[0],fuel=F(oxygen/2);
  const oldCandidate=F(oxygen/3),oldRest=F(oxygen-F(3*oldCandidate)),oldFused=F(oxygen-3*oldCandidate);
  if(oldRest<0||oldFused<0){oldFailures++;firstOldFailure??={oxygen,oldCandidate,oldRest,oldFused};}
  const next=reactF32(fuel,oxygen);
  assert.ok(next.fuel>=0&&next.oxygen>=0&&next.fusedOxygen>=0);
  assert.ok(next.burned<=fuel&&3*next.burned<=oxygen);
  const scale=fuel+oxygen;
  maxRelativeResidual=Math.max(maxRelativeResidual,Math.abs(next.massResidual)/scale);
  assert.ok(Math.abs(next.massResidual)<=scale*3e-7);
  count++;
}
assert.ok(oldFailures>0);
const edges=[reactF32(0,1),reactF32(1,0),reactF32(1e-30,1e-10),reactF32(1e-10,1e-30),reactF32(1e-8,1e-7,.01),reactF32(2**-149,2**-149)];
for(const next of edges)assert.ok(next.fuel>=0&&next.oxygen>=0&&next.fusedOxygen>=0);
const report={scope:'CPU f32 scalar and fused-subtraction bounds; not GPU compilation',count,oldFailures,firstOldFailure,maxRelativeResidual,edges};
writeFileSync(artifactPath('reaction-f32-results.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
