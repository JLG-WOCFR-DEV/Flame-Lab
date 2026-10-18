import {prepareGuided} from './flame-guided-probes.mjs';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
import {createInteractionStroke,flamethrowerFillLight} from '/src/interactions/interactionStroke.ts';
import {flamethrowerStrength} from '/src/interactions/flamethrowerGesture.ts';
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(v=>v.toString(16).padStart(2,'0')).join('');
async function digest(e){const p=e.interactionParticlePool;return{phase:structuredClone(e.flamethrowerGesture),pool:p?await hash(Object.fromEntries(Object.entries(p).map(([k,v])=>[k,ArrayBuffer.isView(v)?[...v]:v]))):null};}
async function advance(c,n){const e=c.engine;for(let i=0;i<n;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});await c.runtime.device.queue.onSubmittedWorkDone();}
export async function probeFlamethrowerBake(c,released=false){
 const e=c.engine,checks=[],lighting=[],original=e.bakeDeterministicFlipbook,render=e.renderPipeline.render.bind(e.renderPipeline);let baking=false;
 e.renderPipeline.render=()=>{if(baking&&e.flamethrowerGesture){const expected=flamethrowerFillLight(e.interactionSustainStroke,e.simulationTime,flamethrowerStrength(e.flamethrowerGesture,e.simulationTime));lighting.push({time:e.simulationTime,actual:e.interactionFillLight.intensity,expected:expected.intensity,oldestParticle:Math.max(...e.interactionParticlePool.ages)});}return render();};
 e.bakeDeterministicFlipbook=async function(...args){const before=await digest(this);baking=true;let artifact;try{artifact=await original.apply(this,args);}finally{baking=false;}const after=await digest(this);if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Jet envelope or particle pool not restored');checks.push({before,after});return artifact;};
 try{
  const result=await runBakeCheckpointCase(c,'held-jet',{cache:false,failures:false,sequenceOptions:{frameCount:2,startTime:.2,fps:4,seed:20261016},prepareCase:async()=>{
   e.clearInteractionParticlePool();await prepareGuided(c,'bois','off');
   Object.assign(c.controls,{paused:true,timelineEnabled:false,embers:0,temporalDenoise:false,volumeShadows:'off'});e.applyControls({...c.controls});
   for(const r of e.emitters.values())e.updateEmitterSettings(r.id,{timelineEnabled:false});await e.prepareInteractiveMaterials();e.setInteractiveMaterialsEnabled(true);
   const stroke=createInteractionStroke({id:'bake-lance',kind:'flamethrower',startedAtSimulationTime:0,point:[3.64,2.50,6.60],direction:[-.13,-.24,-.96],streamLength:6.74,radius:.45,amountPerSecond:1,seed:42,sustain:true,flamethrowerEnvelope:'smooth-flamethrower-v1',cameraShake:true});
   const queued=e.queueInteractionStroke(stroke);if(queued.outcome!=='enqueued')throw Error('Jet fixture not queued');await advance(c,24);
   if(released){e.releaseInteractionSustain();await advance(c,12);}
   e.uRenderFrameIndex.value=20261016%65536;
  }});
  if(!checks[0]?.before.phase||(checks[0].before.phase.releasedAt!==null)!==released)throw Error('Requested jet phase was not exercised');
  if(!released&&(!lighting.length||lighting.some(r=>Math.abs(r.actual-r.expected)>1e-10)||!lighting.some(r=>r.oldestParticle>.15)))throw Error('Bake jet light/particles did not follow simulated time: '+JSON.stringify(lighting));
  result.phaseChecks=checks;result.lighting=lighting;result.released=released;result.imagesIdentical=result.beforeImage===result.afterImage;
  if(!result.imagesIdentical)throw Error('Held image differs after bake');
  return result;
 }finally{e.bakeDeterministicFlipbook=original;e.renderPipeline.render=render;}
}
