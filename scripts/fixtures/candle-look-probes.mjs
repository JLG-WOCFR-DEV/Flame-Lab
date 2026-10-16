import { CANDLE_RECIPE } from '/src/workbench/candleRecipe.ts';
import { resolveEffectLibraryControls } from '/src/workbench/effectLibrary.ts';
import { DEFAULT_VOLUME_CONTROLS, VOLUME_PRESETS } from '/src/components/volumeControlConfig.ts';
import { effectRecipeAsset, verifyEffectRecipeAsset, createEffectRecipeScene } from '/src/workbench/effectRecipeScene.ts';
import { EFFECT_LIBRARY_FRAMES } from '/src/workbench/effectLibraryFrames.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { encodeVolumeSceneBundle } from '/src/scene/scenePersistence.ts';
import { runCancellableBakeTick } from '/src/volume/bakeCancellation.ts';
const b64=bytes=>{let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);};
export async function probeCandleLook(c, gain=1){
 const metadata=effectRecipeAsset('bougie'),file=await verifyEffectRecipeAsset('bougie',await(await fetch('/scene-library/'+metadata.fileName)).arrayBuffer());
 const controls=resolveEffectLibraryControls(CANDLE_RECIPE,{default:DEFAULT_VOLUME_CONTROLS,torche:VOLUME_PRESETS.Torche,fumee:VOLUME_PRESETS.Fumée});
 Object.assign(controls,{paused:true,qualityPolicy:'fixed',temporalDenoise:true,temporalDenoiseDamp:.84,
  pressureIterations:c.profile.defaultPressureIterations,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale,volumeShadows:'off'});
 const snapshot=createEffectRecipeScene(CANDLE_RECIPE,controls,c.quality,{id:'candle-asset',files:[file]},'0.6.6-alpha.3');snapshot.document.controls.paused=true;
 const bundle=await encodeVolumeSceneBundle(snapshot);
 await c.engine.restoreSceneSessionSnapshot(snapshot,{replaceExisting:true,restoreFields:false,announce:false});
 Object.assign(c.controls,snapshot.document.controls);const e=c.engine;e.applyControls({...c.controls},false);e.uFireIntensity.value*=gain;e.applyCameraPose({...EFFECT_LIBRARY_FRAMES.bougie,freeFly:false});
 if(e.curlNoiseDirty){await e.renderer.computeAsync(e.computeCurlNoisePass);e.curlNoiseDirty=false;}
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost),captures=[];
 const scratch=document.createElement('canvas');scratch.width=e.canvas.width;scratch.height=e.canvas.height;const ctx=scratch.getContext('2d');
 await driver.freeze();try{
  for(let step=1;step<=720;step++){
   await runCancellableBakeTick(e.renderer,undefined,()=>{e.simulationTime=step/120;e.processEmitterTimeline(c.controls,e.simulationTime);e.updateTemporalUniforms(e.simulationTime);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);});
   if([44,360,720].includes(step)){
    const dye=await c.read(e.dyeReadNode.value);if(!dye.every(Number.isFinite))throw Error('Non-finite candle field');
    let peakTemperature=0;for(let i=1;i<dye.length;i+=4)peakTemperature=Math.max(peakTemperature,dye[i]);
    for(let frame=0;frame<90;frame++)await driver.render(()=>{e.uRenderFrameIndex.value++;e.renderPipeline.render();if(frame===89)ctx.drawImage(e.canvas,0,0);});
    captures.push({step,time:e.simulationTime,peakTemperature,controls:{...c.controls},camera:e.getCameraPose(),png:scratch.toDataURL('image/png').split(',')[1]});
   }
  }
  return {method:'candle-first-native-look-v1',scope:'Proposed VFX scene. A render-uniform gain prototype is not represented by the bundle. No adoption or user verdict.',renderGainPrototype:gain,bundle:b64(new Uint8Array(await bundle.arrayBuffer())),captures,scene:e.getEmitterSceneInfo()};
 }finally{await driver.release();}
}
