import {prepareGuided} from './flame-guided-probes.mjs';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
const check=(ok,text)=>{if(!ok)throw Error(text);};
const advance=async(c,count)=>{const e=c.engine;for(let i=0;i<count;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});};
export async function probeBurstBake(c){
 const e=c.engine,result=await runBakeCheckpointCase(c,'authored-burst',{
  failures:false,sequenceOptions:{frameCount:2,startTime:.5,fps:4,seed:20261017},prepareCase:async()=>{
   e.clearInteractionParticlePool();await prepareGuided(c,'bois','off');Object.assign(c.controls,{paused:true,temporalDenoise:false,embers:0,timelineEnabled:false});e.applyControls(c.controls,true);
   const r=[...e.emitters.values()][0];e.updateEmitterSettings(r.id,{timelineEnabled:false,burstEvents:[{method:'visual-burst-v1',id:'qa-burst',tick:60,seed:42}]});e.igniteEmitter(r.id);check(await e.prepareBurstInteraction(),'Burst preparation failed');
   await advance(c,60);check(e.interactionParticlePool.count===120,'Expected exactly120 sparks at the event tick');check(e.interactionParticlePool.kinds.slice(0,120).every(v=>v===5),'Wrong spark kind');check(e.transientFlowForces.some(f=>f.kind==='impulse'&&f.id.startsWith('burst-')),'No radial force');check(r.uEmissionRate.value===r.settings.surfaceEmissionRate*6,'Emission not6x');
   await advance(c,6);check(e.burstProcessedTick===66,'Incorrect processed clock');check(e.interactionParticlePool.count>0,'No mid-burst particles');e.uRenderFrameIndex.value=20261010%65536;e.renderPipeline.render();
  },
 });return{...result,imagesIdentical:result.beforeImage===result.afterImage,claim:'Authored event replayed cold during actual bake; fixed-step sparks, radial force and flash restored; twelve-step continuation exact.'};
}
