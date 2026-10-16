/** Explicit fixed-scene replay; no observers installed in the app loop. */
import {decodeVolumeSceneBundle} from '/src/scene/scenePersistence.ts';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
import {createInteractionStroke,interactionPointForFlamethrower,flamethrowerStreamLength,flamethrowerFillLight} from '/src/interactions/interactionStroke.ts';
import {Vector3} from 'three/webgpu';
export async function captureFlamethrowerReference(c,input){
 const e=c.engine,snapshot=await decodeVolumeSceneBundle(await(await fetch(input.url)).blob(),c.controls);
 // Keep the fixed reference's sources, look and camera. Restart its logical
 // scene at zero, rather than treating a checkpoint's fields as a cold scene.
 await e.restoreSceneSessionSnapshot(snapshot,{replaceExisting:true,restoreFields:false,announce:false});
 Object.assign(c.controls,snapshot.document.controls,{paused:true,qualityPolicy:'fixed',temporalDenoise:true,temporalDenoiseDamp:.84});
 e.applyControls({...c.controls},false);e.applyCameraPose(input.camera);e.reset({rewindTimeline:true});
 await e.prepareInteractiveMaterials();e.setInteractiveMaterialsEnabled(true);
 if(e.curlNoiseDirty){await runCancellableBakeTick(e.renderer,undefined,()=>e.renderer.compute(e.computeCurlNoisePass));e.curlNoiseDirty=false;}
 const captures=[];let stroke;
 for(let step=1;step<=720;step++){
  if(step===241){
   const rect=e.canvas.getBoundingClientRect(),target=new Vector3(1,e.domainBottomY,.5).project(e.camera);
   const hit=e.pickInteractionTarget(rect.left+(target.x+1)*rect.width/2,rect.top+(1-target.y)*rect.height/2);
   if(!hit)throw Error('Fixed reference has no target');
   const nozzle=interactionPointForFlamethrower(hit.origin,hit.direction,hit.point);
   stroke=createInteractionStroke({id:'reference-jet',kind:'flamethrower',startedAtSimulationTime:e.simulationTime,
    point:nozzle,direction:hit.direction,streamLength:flamethrowerStreamLength(nozzle,hit.point),radius:.45,amountPerSecond:1,seed:42,sustain:true,
    ...(input.enhanced?{flamethrowerEnvelope:'smooth-flamethrower-v1'}:{})});
   if(e.queueInteractionStroke(stroke).outcome!=='enqueued')throw Error('Reference jet not queued');
   if(!input.enhanced){const p=flamethrowerFillLight(stroke);input.legacyLight={position:[p.x,p.y,p.z],intensity:p.intensity,distance:p.distance};}
  }
  await runCancellableBakeTick(e.renderer,undefined,()=>{const t=step/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;
   e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);
   e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);
   // Historical live light is normally updated by the main animation loop.
   if(!input.enhanced&&e.interactionFillLight&&stroke){const {position,intensity,distance}=input.legacyLight;
    e.interactionFillLight.position.fromArray(position);e.interactionFillLight.intensity=intensity;e.interactionFillLight.distance=distance;}
  });
  if(step===360||step===720){
   e.uRenderFrameIndex.value=20261016;
   for(let i=0;i<60;i++)await runCancellableBakeTick(e.renderer,undefined,()=>e.renderPipeline.render());
   captures.push({time:e.simulationTime,camera:e.getCameraPose(),capsules:e.interactionCapsuleCount,stroke,
    light:{position:e.interactionFillLight.position.toArray(),intensity:e.interactionFillLight.intensity},
    png:e.canvas.toDataURL('image/png').split(',')[1]});
  }
 }
 if(c.errors.length)throw Error(c.errors.join(';'));return captures;
}
