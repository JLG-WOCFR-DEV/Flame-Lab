import * as THREE from 'three/webgpu';
import { float, vec2, vec4, texture, fract, screenCoordinate, interleavedGradientNoise, saturation } from 'three/tsl';
import { afterImage } from 'three/addons/tsl/display/AfterimageNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { temporalMean } from './TemporalMeanNode.mjs';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';

const check = (value, message) => { if (!value) throw Error(message); };

// Mirror the current composite and downstream bloom/tone graph. The mirror
// must render byte-identically to the untouched pipeline before interpretation.
function beautyNode(e) {
  const volume = e.blurredVolumePass || e.volumePass;
  if (e.controlsSnapshot.compositeMode === 'transmittance') {
    const color = vec4(saturation(volume.rgb, e.uSaturation), volume.a);
    return vec4(e.scenePass.rgb.mul(float(1).sub(color.a).clamp(0, 1)).add(color.rgb), 1);
  }
  const adjusted = vec4(saturation(volume.rgb, e.uSaturation), volume.a).mul(.36);
  return e.scenePass.mul(1.18).max(adjusted.mul(.5)).add(adjusted);
}

function qaOutput(e, history) {
  let beauty = beautyNode(e), temporal, light;
  if (history === 'mean') { temporal = temporalMean(beauty, .84); beauty = temporal; }
  if (history === 'after-image') { temporal = afterImage(beauty, float(.84)); beauty = temporal; }
  let output = beauty;
  if (e.controlsSnapshot.bloom && e.controlsSnapshot.bloomStrength > .02) {
    light = bloom(beauty); light.setResolutionScale(.25);
    light.threshold.value = e.controlsSnapshot.bloomThreshold;
    light.strength.value = e.controlsSnapshot.bloomStrength;
    light.radius.value = e.controlsSnapshot.bloomRadius;
    output = beauty.add(light);
  }
  check(!e.controlsSnapshot.sharpen, 'Held pilot excludes RCAS');
  output = vec4(output.rgb.sub(.5).mul(e.uToneContrast).add(.5).add(e.uToneLift).max(0), output.a);
  if (temporal) check(temporal.textureNode.isRTTNode && temporal.textureNode.renderTarget && temporal.textureNode._quadMesh?.material, 'Pinned RTT ownership API absent');
  return { output, temporal, light, input: temporal?.textureNode };
}

function temporalOffset(e, quality) {
  const tile = e.blueNoiseTexture.image.width;
  check(Number.isInteger(tile) && tile > 0, 'Blue-noise dimensions unavailable');
  const scroll = vec2(e.uRenderFrameIndex.mul(.7548776662466927), e.uRenderFrameIndex.mul(.5698402909980532));
  const noise = texture(e.blueNoiseTexture, fract(screenCoordinate.xy.div(tile).add(scroll))).r;
  return quality === 'safe' ? noise.mul(.4) : fract(noise.mul(.9).add(interleavedGradientNoise(screenCoordinate).mul(.1)));
}


import { prepareSceneDye } from './scene-dye-transport-probes.mjs';
import { collectEngineLoop, loopEndpoint } from './lifetime-warp-loop-v2-probes.mjs';

function clearHistory(e,node,mode) {
 if(!node)return;
 if(mode.startsWith('mean')){node.resetHistory();return;}
 const target=e.renderer.getRenderTarget(),color=e.renderer.getClearColor(new THREE.Color()).clone(),alpha=e.renderer.getClearAlpha();
 try{e.renderer.setRenderTarget(node._oldRT);e.renderer.setClearColor(0,0);e.renderer.clear();}
 finally{e.renderer.setRenderTarget(target);e.renderer.setClearColor(color,alpha);}
}
export async function prepareTemporalMotion(c,document,camera,mode) {
 check(['original','mean','after-image','mean-camera-reset'].includes(mode),'Unknown history mode');
 const e=c.engine;check(!e.running,'Fresh engine required');
 const prepared=await prepareSceneDye(c,document,camera,{scheme:'maccormack',f1:true});
 c.controls={...c.controls,paused:true,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale};
 e.applyControls(c.controls,false);await advanceSourceLook(c,360);
 e.setFlameRenderOptions({enabled:true,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
 const initialFields=await temperatureFieldHashes(c),originalOutput=e.renderPipeline.outputNode;
 const material=e.volumeMaterial,originalOffset=material.offsetNode,key=material.customProgramCacheKey,ownKey=Object.hasOwn(material,'customProgramCacheKey');
 const graph=mode==='original'?null:qaOutput(e,mode==='mean-camera-reset'?'mean':mode),candidateOffset=graph?temporalOffset(e,c.quality):originalOffset;
 if(graph){
  material.offsetNode=candidateOffset;material.customProgramCacheKey=function(){return key.call(this)+':qa-temporal-grain-offset-v1';};material.needsUpdate=true;
  e.renderPipeline.outputNode=graph.output;e.renderPipeline.needsUpdate=true;
 }
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);const warm=[];
 await driver.freeze();
 try{
  if(graph) {await driver.render(()=>{e.uRenderFrameIndex.value=202;e.renderPipeline.render();});clearHistory(e,graph.temporal,mode);}
  for(let i=0;i<64;i++)await driver.render(()=>{e.uRenderFrameIndex.value=202+i;const start=e.renderer.info.render.calls;e.renderPipeline.render();warm.push({frame:e.renderer.info.frame,seed:e.uRenderFrameIndex.value,calls:e.renderer.info.render.calls-start});});
  await c.runtime.device.queue.onSubmittedWorkDone();
 }finally{await driver.release();}
 const after=await temperatureFieldHashes(c);check(JSON.stringify(initialFields)===JSON.stringify(after),'Warmup changed fields');
 const study={mode,prepared,material,graph,originalOutput,originalOffset,candidateOffset,key,ownKey,initialFields,warm,manualResets:0,disposed:false};
 
 const originalRender=e.renderPipeline.render;
 if(mode==='mean-camera-reset'){
  e.camera.updateMatrixWorld();
  const view=new Float64Array(e.camera.matrixWorld.elements),projection=new Float64Array(e.camera.projectionMatrix.elements);
  study.automaticResets=0;study.viewResets=0;study.projectionResets=0;
  e.renderPipeline.render=function(){
   e.camera.updateMatrixWorld();let viewChanged=false,projectionChanged=false;
   for(let i=0;i<16;i++){
    if(Math.abs(view[i]-e.camera.matrixWorld.elements[i])>1e-9)viewChanged=true;
    if(Math.abs(projection[i]-e.camera.projectionMatrix.elements[i])>1e-12)projectionChanged=true;
   }
   if(viewChanged||projectionChanged){study.graph.temporal.resetHistory();study.automaticResets++;if(viewChanged)study.viewResets++;if(projectionChanged)study.projectionResets++;}
   view.set(e.camera.matrixWorld.elements);projection.set(e.camera.projectionMatrix.elements);
   return originalRender.call(this);
  };
 }
 study.originalRender=originalRender;

 study.alignment={status:()=>({mode,outputInstalled:e.renderPipeline.outputNode===(graph?.output||originalOutput),offsetInstalled:material.offsetNode===candidateOffset,manualResets:study.manualResets,automaticResets:study.automaticResets||0,viewResets:study.viewResets||0,projectionResets:study.projectionResets||0})};
 return study;
}
export { collectEngineLoop, loopEndpoint };
export async function cameraPauseMotion(c,study,{milliseconds=1600,amplitude=2.8}={}) {
 const e=c.engine,home=e.getCameraPose(),clock=e.simulationTime,before=await temperatureFieldHashes(c);
 const marker=document.querySelector('#motion-phase-marker'),caption=document.querySelector('#motion-phase-label');
 marker.style.backgroundColor='#ff8000';const start=performance.now(),trace=[];
 const metrics=()=>({wallSeconds:(performance.now()-start)/1000,simulatedSeconds:e.simulationTime,renderIndex:e.uRenderFrameIndex.value,
  camera:e.getCameraPose(),paused:c.controls.paused,history:study.alignment.status(),materialSteps:e.volumeMaterial.steps,renderScale:e.controlsSnapshot.renderScale});
 await new Promise((resolve,reject)=>{
  let raf;const deadline=setTimeout(()=>{cancelAnimationFrame(raf);reject(Error('Camera phase timeout'));},15000);
  const tick=()=>{try{
   check(document.visibilityState==='visible'&&!e.gpuDeviceLost&&!e.disposed,'Camera loop unavailable');
   const elapsed=performance.now()-start,t=Math.min(1,elapsed/milliseconds),shift=amplitude*Math.sin(Math.PI*t);
   check(e.applyCameraPose({...home,position:[home.position[0]+shift,home.position[1],home.position[2]]}),'Camera pose rejected');
   // Refresh the CPU control identity to keep paused camera feedback at the
   // actual renderer cadence, without allocating simulation resources.
   c.controls={...c.controls,paused:true};trace.push(metrics());caption.textContent=study.mode+' camera | wall='+trace.at(-1).wallSeconds.toFixed(2)+'s';
   if(t===1){clearTimeout(deadline);resolve();}else raf=requestAnimationFrame(tick);
  }catch(err){clearTimeout(deadline);reject(err);}};
  raf=requestAnimationFrame(tick);
 });
 e.applyCameraPose(home);await c.runtime.device.queue.onSubmittedWorkDone();
 const after=await temperatureFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after),'Camera changed fields');
 check(clock===e.simulationTime,'Paused camera advanced simulation');
 return{method:'paused-wall-time-camera-out-and-back-qa-v1',home,clock,milliseconds,amplitude,wallSeconds:(performance.now()-start)/1000,trace,
  fieldsBefore:before,fieldsAfter:after,cameraReturned:e.getCameraPose(),automaticHistoryInvalidation:study.mode==='mean-camera-reset'};
}
export async function captureHistoryReset(c,study) {
 const e=c.engine,clock=e.simulationTime,camera=e.getCameraPose(),before=await temperatureFieldHashes(c),seed=e.uRenderFrameIndex.value,records=[];
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);
 document.querySelector('#motion-phase-marker').style.backgroundColor='#222';
 document.querySelector('#motion-phase-label').textContent=study.mode+' explicit history reset';
 await driver.freeze();
 try{
  for(const mode of ['history-current','instantaneous-control','manual-reset']){
   if(mode==='instantaneous-control'){e.renderPipeline.outputNode=study.originalOutput;e.renderPipeline.needsUpdate=true;}
   else{e.renderPipeline.outputNode=study.graph?.output||study.originalOutput;e.renderPipeline.needsUpdate=true;}
   if(mode==='manual-reset'&&study.graph){clearHistory(e,study.graph.temporal,study.mode);study.manualResets++;}
   let png,frame,calls;
   await driver.render(()=>{e.uRenderFrameIndex.value=777;frame=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});
   await c.runtime.device.queue.onSubmittedWorkDone();records.push({mode,png,frame,calls,seed:777});
  }
 }finally{e.renderPipeline.outputNode=study.graph?.output||study.originalOutput;e.renderPipeline.needsUpdate=true;e.uRenderFrameIndex.value=seed;await driver.release();}
 const after=await temperatureFieldHashes(c);
 check(JSON.stringify(before)===JSON.stringify(after)&&clock===e.simulationTime,'Reset changed fields/clock');
 check(JSON.stringify(camera)===JSON.stringify(e.getCameraPose()),'Reset moved camera');
 return{clock,camera,fieldsBefore:before,fieldsAfter:after,records,manualResets:study.manualResets,automaticHistoryInvalidation:study.mode==='mean-camera-reset'};
}
export function disposeTemporalMotion(c,study) {
 if(study.disposed)throw Error('Study disposed twice');study.disposed=true;
 const e=c.engine;e.renderPipeline.render=study.originalRender;e.renderPipeline.outputNode=study.originalOutput;e.renderPipeline.needsUpdate=true;
 e.volumeMaterial.offsetNode=study.originalOffset;
 if(study.ownKey)e.volumeMaterial.customProgramCacheKey=study.key;else delete e.volumeMaterial.customProgramCacheKey;
 e.volumeMaterial.needsUpdate=true;
 const result={outputRestored:e.renderPipeline.outputNode===study.originalOutput,offsetRestored:e.volumeMaterial.offsetNode===study.originalOffset,
  cacheKeyRestored:study.ownKey?e.volumeMaterial.customProgramCacheKey===study.key:!Object.hasOwn(e.volumeMaterial,'customProgramCacheKey'),temporalNodesDisposed:0,bloomNodesDisposed:0,inputTargetsDisposed:0,inputMaterialsDisposed:0};
 if(study.graph){
  study.graph.temporal.dispose();result.temporalNodesDisposed++;if(study.mode.startsWith('mean'))check(study.graph.temporal.disposeCalls===1,'Mean lifecycle');
  if(study.graph.light){study.graph.light.dispose();result.bloomNodesDisposed++;}
  study.graph.input.renderTarget.dispose();study.graph.input._quadMesh.material.dispose();result.inputTargetsDisposed++;result.inputMaterialsDisposed++;
 }
 return result;
}
