import {prepareCandle} from './candle-look-probes.mjs';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
const snapshot=e=>{const s=e.matchInteraction;return s?{...s,warmth:[...s.warmth.entries()]}:null;};
const advance=async(c,n)=>{const e=c.engine;for(let i=0;i<n;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});};
export async function probeMatchBake(c){
 const e=c.engine,restoreChecks=[],bake=e.bakeDeterministicFlipbook;
 e.bakeDeterministicFlipbook=async function(...args){const before=snapshot(this),result=await bake.apply(this,args),after=snapshot(this);if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Match CPU dose/source did not restore exactly');restoreChecks.push({before,after});return result;};
 try{
  const result=await runBakeCheckpointCase(c,'visual-match',{cache:false,failures:false,sequenceOptions:{frameCount:3,startTime:.2,fps:4,seed:20261017},prepareCase:async()=>{
   await prepareCandle(c,1,{controls:{temporalDenoise:false}});const r=[...e.emitters.values()][0];
   e.updateEmitterSettings(r.id,{timelineEnabled:false,ignitionDuration:.25,extinctionDuration:.2});e.updateEmitterMaterial(r.id,{presetId:'wood-v1'});e.extinguishEmitter(r.id);
   await advance(c,60);if(r.lifecycle!=='off')throw Error('Match fixture must start cold');
   await e.prepareMatchSource();e.setMatchSource([r.emissionWorldCenter.x,r.emissionWorldBounds.max.y,r.emissionWorldCenter.z],.45);
   await advance(c,54);const dose=e.matchInteraction.warmth.get(r.id);if(!(dose>.4&&dose<.48)||r.lifecycle!=='off')throw Error('Match fixture must be below its proximity threshold');e.uRenderFrameIndex.value=20261010%65536;
  }});
  if(result.beforeImage!==result.afterImage)throw Error('Match image not restored');
  const emitters=result.futureAfterBake.cpu.document.emitters;if(!emitters.every(r=>r.lifecycle==='igniting'||r.lifecycle==='burning'))throw Error('Restored match dose must ignite during the next twelve real steps');
  return {...result,matchRestoreChecks:restoreChecks,imagesIdentical:true,claim:'Actual shared-volume bake; proximity dose and pointer source restored; twelve-step ignition/fields continuation exact. No gas-to-solid thermal coupling.'};
 }finally{e.bakeDeterministicFlipbook=bake;}
}
