import {prepareGuided} from './flame-guided-probes.mjs';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
import {createInteractionStroke} from '/src/interactions/interactionStroke.ts';
const advance=async(c,count)=>{const e=c.engine;for(let i=0;i<count;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});};
export async function probeWaterSteamBake(c){
 const e=c.engine,result=await runBakeCheckpointCase(c,'water-steam',{
  failures:false,sequenceOptions:{frameCount:2,startTime:.2,fps:4,seed:20261017},prepareCase:async()=>{
   e.clearInteractionParticlePool();await prepareGuided(c,'bois','off');
   Object.assign(c.controls,{paused:true,temporalDenoise:false,embers:0,timelineEnabled:false});e.applyControls(c.controls,true);
   const r=[...e.emitters.values()][0];e.updateEmitterSettings(r.id,{timelineEnabled:false});e.igniteEmitter(r.id);await e.prepareInteractiveMaterials();await advance(c,240);
   const b=r.emissionWorldBounds,point=[(b.min.x+b.max.x)/2,b.max.y+.05,(b.min.z+b.max.z)/2];
   const stroke=createInteractionStroke({id:'water-bake',kind:'water',point,radius:.8,amountPerSecond:1.2,startedAtSimulationTime:e.simulationTime,targetEmitterId:r.id,sustain:true,waterResponse:'visual-water-steam-v1'});
   if(e.queueInteractionStroke(stroke).outcome!=='enqueued')throw Error('Water not queued');await advance(c,12);
   if(!e.waterSteam?.puffs.length||!e.transientFlowForces.length||!(r.envelope<1&&r.envelope>0))throw Error('Missing mid-water CPU state');
   e.uRenderFrameIndex.value=20261010%65536;e.renderPipeline.render();
  },
 });
 return {...result,imagesIdentical:result.beforeImage===result.afterImage,claim:'Real shared-volume bake, prescribed water envelope/steam cadence and protected transient forces restored; twelve-step native fields/CPU continuation. No physical extinction.'};
}
