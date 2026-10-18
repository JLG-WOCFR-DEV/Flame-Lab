import {prepareCandle} from './candle-look-probes.mjs';
import {runBakeCheckpointCase} from './flame-bake-checkpoint-probes.mjs';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
export async function probeMiniatureCandleBake(c){
 const e=c.engine;
 const result=await runBakeCheckpointCase(c,'miniature-candle',{cache:false,failures:false,sequenceOptions:{frameCount:2,startTime:.2,fps:4,seed:20261017},prepareCase:async()=>{
  await prepareCandle(c,1,{controls:{temporalDenoise:false}});
  if(!e.controlsSnapshot.miniatureDomain||e.uVolumeEmissionGain.value!==32)throw Error('Miniature candle controls are not active');
  for(let i=0;i<36;i++)await runCancellableBakeTick(e.renderer,undefined,()=>{const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);});
  e.uRenderFrameIndex.value=20261010%65536;
 }});
 if(result.beforeImage!==result.afterImage)throw Error('Candle image not restored after bake');
 return {...result,imagesIdentical:true};
}
