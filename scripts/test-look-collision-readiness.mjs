import assert from 'node:assert/strict';
import { waitForLookCollision } from '../src/diagnostics/waitForLookCollision.ts';
let time=0,reads=0,waits=[];
const states=[{collisionStatus:'dirty',generation:2},{collisionStatus:'building',generation:2},{collisionStatus:'ready',generation:3}];
const staleHud={collisionStatus:'ready',generation:1};
const actual=await waitForLookCollision(()=>states[Math.min(reads++,2)],()=>true,{now:()=>time,wait:async ms=>{waits.push(ms);time+=ms;}});
assert.equal(actual,states[2]);assert.notEqual(actual,staleHud);assert.equal(reads,3);assert.deepEqual(waits,[50,50]);
for(const status of ['ready','disabled','error','future']) {
 const view={collisionStatus:status};let calls=0;
 assert.equal(await waitForLookCollision(()=>view,()=>true,{wait:async()=>{calls++;}}),view);
 assert.equal(calls,0,'Refusals and ready states must retain their original status');
}
assert.equal(await waitForLookCollision(()=>null,()=>true),null);
time=0;reads=0;
await assert.rejects(()=>waitForLookCollision(()=>{reads++;return states[0];},()=>true,{timeoutMs:120,now:()=>time,wait:async ms=>{time+=ms;}}),/ne s’est pas stabilisée/);
assert.equal(time,120);assert.equal(reads,4);
time=0;reads=0;
await assert.rejects(()=>waitForLookCollision(()=>{reads++;return states[0];},()=>time===0,{now:()=>time,wait:async ms=>{time+=ms;}}),/viewport a changé/);
assert.equal(reads,1,'A replaced viewport is never sampled again');
console.log('[look-collision-readiness] fresh view vs stale HUD, refusal preservation, bounded timeout and viewport replacement PASS; CPU only');
