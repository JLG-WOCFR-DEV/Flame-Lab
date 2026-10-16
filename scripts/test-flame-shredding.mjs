import assert from 'node:assert/strict';
import { rotateFlameVelocity, FLAME_SHREDDING_METHOD } from '../src/volume/flameShredding.ts';
assert.equal(FLAME_SHREDDING_METHOD, 'flame-gradient-speed-preserving-rotation-v1');
const near = (a,b,tolerance=1e-10) => assert.ok(Math.abs(a-b)<tolerance, `${a} != ${b}`);
const v=[2,3,4];
for (const args of [[[0,0,0],1,10,1/120],[[0,1,0],0,10,1/120],[[0,1,0],1,0,1/120],[[0,1,0],1,10,0]]) {
  assert.deepEqual(rotateFlameVelocity(v,...args),v);
}
const quarter=rotateFlameVelocity([1,0,0],[0,0,1],1,Math.PI*60,1/120);
near(quarter[0],0);near(quarter[1],1);near(quarter[2],0);
assert.deepEqual(rotateFlameVelocity([0,0,0],[1,2,3],1,120,1/120),[0,0,0]);
for(let i=1;i<=500;i++) {
  const velocity=[Math.sin(i)*3,Math.cos(i*.7)*4,Math.sin(i*.3)*2], gradient=[Math.cos(i*.2),Math.sin(i*.4),Math.cos(i*.6)];
  const result=rotateFlameVelocity(velocity,gradient,i/500,80,1/120);
  near(Math.hypot(...result),Math.hypot(...velocity));
  near(result.reduce((s,x,k)=>s+x*gradient[k],0),velocity.reduce((s,x,k)=>s+x*gradient[k],0));
}
assert.ok(rotateFlameVelocity([NaN,2,3],[Infinity,0,1],NaN,Infinity,-1).every(Number.isFinite));
console.log('[flame-shredding:behavior] Rodrigues, degenerate gradients, zero rollback, 500 speed/axis invariants; CPU only.');
