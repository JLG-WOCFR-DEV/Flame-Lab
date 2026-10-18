import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {createInteractionStroke} from '../src/interactions/interactionStroke.ts';
import {createWaterSteamState,createSteamPuff,pruneSteamPuffs,steamStrength,steamImpulse,appendSteamCapsules,WATER_STEAM_METHOD} from '../src/interactions/waterSteam.ts';
import {packInteractionCapsules} from '../src/interactions/interactionCapsuleBuffer.ts';
const state=createWaterSteamState(),puff=createSteamPuff(state,[0,1,0],.5,1,0);
assert.equal(steamStrength(puff,0),1);assert.equal(steamStrength(puff,-1),0);assert.equal(steamStrength(puff,.4),0);assert(steamStrength(puff,.2)>0);
const water=createInteractionStroke({id:'water',kind:'water',point:[0,1,0],radius:.5,amountPerSecond:1,startedAtSimulationTime:0,waterResponse:WATER_STEAM_METHOD,sustain:true});
const packed=packInteractionCapsules([water]),original=packed.data.slice(0,12);appendSteamCapsules(packed,state,.1);
assert.equal(packed.count,2);assert.deepEqual(packed.data.slice(0,12),original);assert.equal(packed.data[17],5);assert(packed.data[16]>0);
const full=packInteractionCapsules(Array.from({length:8},(_,i)=>({...water,id:'water-'+i}))),before=full.data.slice();appendSteamCapsules(full,state,.1);assert.equal(full.count,8);assert.deepEqual(full.data,before,'Steam cannot displace a user gesture');
for(let i=0;i<100;i++)createSteamPuff(state,[0,1,0],.5,1,.1);assert.equal(state.puffs.length,8);
const finite=structuredClone(state);assert.equal(createSteamPuff(state,[NaN,0,0],1,1,1),null);assert.deepEqual(state,finite);pruneSteamPuffs(state,2);assert.equal(state.puffs.length,0);
const vite=await createServer({appType:'custom',logLevel:'silent',server:{middlewareMode:true,hmr:false}});
try{
 const THREE=await vite.ssrLoadModule('three/webgpu');
 const force=await vite.ssrLoadModule('/src/volume/engine/volumeFlowForceOps.ts');
 const {createAuthoredFlowForce}=await vite.ssrLoadModule('/src/volume/authoredFlowForces.ts');
 const ops=await vite.ssrLoadModule('/src/volume/engine/volumeWaterSteamOps.ts');
 const appearance=await vite.ssrLoadModule('/src/volume/engine/volumeSteamAppearance.ts');
 const {volumeInteractionOps}=await vite.ssrLoadModule('/src/volume/engine/volumeInteractionOps.ts');
 const {volumeEmitterSceneOps}=await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
 const host={};force.createFlowForceUniforms(host);
 appearance.createSteamAppearanceUniforms(host);host.interactiveMaterialsEnabled=true;host.waterSteam=createWaterSteamState();createSteamPuff(host.waterSteam,[0,1,0],.5,1,0);appearance.syncSteamAppearance(host,.5);
 assert.equal(host.uSteamActiveCount.value,1);assert(host.steamAppearanceSlots[0].strength.value>0);assert(host.steamAppearanceSlots[0].positionRadius.value.y>1.15);
 appearance.syncSteamAppearance(host,2);assert.equal(host.uSteamActiveCount.value,0);host.waterSteam=null;
 const authored=Array.from({length:7},(_,i)=>createAuthoredFlowForce('wind','author-'+i));force.setAuthoredFlowForces(host,authored);const authorBefore=structuredClone(host.authoredFlowForces);
 assert(force.queueTransientFlowForce(host,steamImpulse(puff)));force.syncAuthoredFlowForces(host,1/120,1/120);assert.equal(host.authoredFlowForceSlots[7].gain.value,1);
 force.syncAuthoredFlowForces(host,2/120,1/120);assert.equal(host.authoredFlowForceSlots[7].gain.value,0,'Steam impulse fires once at fixed time');
 const second={...steamImpulse(puff),id:'second',start:.2};assert(force.queueTransientFlowForce(host,second));assert.deepEqual(host.transientFlowForces.map(f=>f.id),['second']);assert.deepEqual(host.authoredFlowForces,authorBefore);
 force.setAuthoredFlowForces(host,[...authored,createAuthoredFlowForce('wind','author-7')]);assert.equal(host.transientFlowForces.length,0);assert.equal(force.queueTransientFlowForce(host,second),false);assert.equal(host.authoredFlowForces.length,8);
 assert.throws(()=>force.queueTransientFlowForce(host,{...second,axis:[0,0,0]}));force.setAuthoredFlowForces(host,[]);
 const record={id:'source',lifecycle:'burning',envelope:1,settings:{temperature:8},emissionWorldBounds:new THREE.Box3(new THREE.Vector3(-1,0,-1),new THREE.Vector3(1,2,1))};
 Object.assign(host,{emitters:new Map([['source',record]]),controlsSnapshot:{emissionEnabled:true},interactiveMaterialsEnabled:true,interactionSustainStroke:{...water,targetEmitterId:'source'},interactionStrokeQueue:[],floorStain:null,
  simulationTime:1/120,updateEmitterUniforms(){},applyEmitterLifecycleRuntime(r,v){volumeEmitterSceneOps.applyEmitterLifecycleRuntime.call(this,r,v);}});
 assert.equal(ops.advanceWaterSteam(host,1/120),false,'Old scenes allocate no water state');ops.prepareWaterSteam(host);ops.advanceWaterSteam(host,1/120);
 assert(record.envelope<1&&record.envelope>0);assert.equal(record.lifecycle,'extinguishing');assert.equal(host.waterSteam.puffs.length,1);
 const paused=structuredClone(host.waterSteam),pausedEnvelope=record.envelope;ops.advanceWaterSteam(host,0);assert.deepEqual(host.waterSteam,paused);assert.equal(record.envelope,pausedEnvelope);
 const clone=structuredClone(host.waterSteam);assert.deepEqual(clone,host.waterSteam,'CPU checkpoint owns cadence and puffs');
 host.interactionSustainStroke={...water,targetEmitterId:'source',points:[{x:100,y:100,z:100}]};host.simulationTime=.2;ops.advanceWaterSteam(host,1/120);assert.equal(record.envelope,pausedEnvelope,'A stale target ID cannot smother a distant source');
 host.interactionSustainStroke={...water,targetEmitterId:'source'};
 for(let i=1;i<=240;i++){host.simulationTime=i/120;ops.advanceWaterSteam(host,1/120);force.syncAuthoredFlowForces(host,host.simulationTime,1/120);}
 assert.equal(record.envelope,0);assert.equal(record.lifecycle,'off');assert.equal(host.waterSteam.puffs.length,0);assert.equal(host.transientFlowForces.length,0);
 host.waterSteam=createWaterSteamState();host.simulationTime=2;ops.advanceWaterSteam(host,1/120);assert.equal(host.waterSteam.puffs.length,0,'Cold targets cannot create prescribed hot-contact steam');
 for(const patch of[{waterResponse:'future'},{kind:'ignition',waterResponse:WATER_STEAM_METHOD}])assert.equal(volumeInteractionOps.queueInteractionStroke.call(host,{...water,...patch}).outcome,'rejected-invalid');
 console.log('[water-steam] PASS: finite cold puffs, eight shared slots/user priority, one-shot fixed-time impulse, protected author forces, source envelope, pause, remote/cold targets and invalid method refusals. CPU VFX only.');
}finally{await vite.close();}
