import {prepareGuided} from './flame-guided-probes.mjs';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
async function ambientDigest(e){
  const saved=e.captureAmbientEmberPresentation(),p=saved.pool;
  const data={states:[...saved.states],counters:saved.counters,pool:p?Object.fromEntries(Object.entries(p).map(([key,value])=>[key,ArrayBuffer.isView(value)?Array.from(value):value])):null};
  return {sha256:await hash(JSON.stringify(data)),count:p?.ambientCount??0,states:saved.states.size};
}
async function prepareWood(c){
  const e=c.engine;e.clearInteractionParticlePool();
  await prepareGuided(c,'bois','off');
  Object.assign(c.controls,{embers:.6,flickerAmount:1,pointLightIntensity:8,temporalDenoise:false,volumeShadows:'off',paused:true});
  e.applyControls({...c.controls});
  for(let step=0;step<360;step++)await runCancellableBakeTick(e.renderer,undefined,()=>{
    const time=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,time);e.simulationTime=time;
    e.updateTemporalUniforms(time);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);
    e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(0);
  });
  await c.runtime.device.queue.onSubmittedWorkDone();e.uRenderFrameIndex.value=20261016%65536;
}
export async function probeAmbientBake(c){
  const e=c.engine;await e.prepareInteractiveMaterials();
  const original=e.bakeDeterministicFlipbook,checks=[];
  e.bakeDeterministicFlipbook=async function(...args){
    const before=await ambientDigest(this),artifact=await original.apply(this,args),after=await ambientDigest(this);
    checks.push({before,after,identical:before.sha256===after.sha256});
    if(!checks.at(-1).identical)throw Error('Ambient CPU pool/RNG not restored after bake');
    return artifact;
  };
  try{
    const result=await runBakeCheckpointCase(c,'bois',{cache:false,failures:false,prepareCase:()=>prepareWood(c),
      sequenceOptions:{frameCount:2,startTime:3,fps:4,seed:20261016}});
    if(!checks.length||!checks.every(row=>row.identical&&row.before.count>0))throw Error('Active ambient checkpoint not exercised');
    result.ambientChecks=checks;return result;
  }finally{e.bakeDeterministicFlipbook=original;}
}
