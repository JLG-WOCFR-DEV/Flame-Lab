// Explicit held-field proof only. Production renderer/defaults remain unchanged.
import * as THREE from 'three/webgpu';
import {FrozenRendererFrames} from '/src/volume/frozenRendererFrames.ts';
import {sceneLightResponse} from '/src/volume/flameSceneLightModel.ts';
import {prepareJetOffset} from './jet-ray-offset-probes.mjs';
import {prepareSourceLook,advanceSourceLook} from './source-look-calibration-probes.mjs';
import {createSourceRecipeSnapshot,sourceRecipeCamera} from '/src/workbench/sourceRecipes.ts';
import {DEFAULT_VOLUME_CONTROLS} from '/src/components/volumeControlConfig.ts';
const check=(v,m)=>{if(!v)throw new Error(m);};
const hash=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
async function fields(c){const out={};for(const key of ['velocityA','dyeA','flameA']){const data=await c.read(c.engine[key]);check(data.every(Number.isFinite),'Nonfinite '+key);out[key]=await hash(data);}return out;}
export async function prepareAnchoredJetLight(c,recipe,steps){
 if(recipe==='animated-jet')await prepareJetOffset(c);
 else {await prepareSourceLook(c,recipe);const loaded=createSourceRecipeSnapshot(recipe,DEFAULT_VOLUME_CONTROLS,c.quality,'light study');for(const key of ['fireIntensity','pointLightIntensity','keyLightIntensity','glowSpread','exposure'])c.controls[key]=loaded.document.controls[key];c.engine.applyControls({...c.controls},false);c.engine.updateEmitterLighting(c.controls,0);c.engine.applyCameraPose({...sourceRecipeCamera(recipe),freeFly:false});}
 await advanceSourceLook(c,steps);check(c.engine.emitters.size===1,'Expected anchored source');return {recipe,quality:c.quality,steps,simulationTime:c.engine.simulationTime,controls:{...c.controls},camera:c.engine.getCameraPose()};
}
async function cache(c){const e=c.engine,s=e.sceneLightCache;await c.runtime.device.queue.onSubmittedWorkDone();
 const partials=Array.from(new Float32Array(await e.renderer.getArrayBufferAsync(s.partials.value))),result=Array.from(new Float32Array(await e.renderer.getArrayBufferAsync(s.result.value)));
 const totals=Array.from({length:8},(_,slot)=>{const v=[0,0,0,0];for(let b=0;b<512;b++)for(let k=0;k<4;k++)v[k]+=partials[(slot*512+b)*4+k];return v;});
 const inputs={worldVolume:e.volumeWorldSize.x*e.volumeWorldSize.y*e.volumeWorldSize.z,sampleCount:32768,strength:c.controls.pointLightIntensity*.35,gain:s.options.gain};
 const reference=totals.flatMap(v=>sceneLightResponse(v.slice(0,3),inputs.worldVolume,inputs.sampleCount,inputs.strength,inputs.gain,undefined,1));let maxRelativeError=0;
 result.forEach((v,i)=>{check(Number.isFinite(v)&&v>=0,'Invalid cache RGB');const error=Math.abs(v-reference[i])/Math.max(1,Math.abs(reference[i]));maxRelativeError=Math.max(maxRelativeError,error);check(error<2e-5,'Response oracle '+i);});
 check(totals.reduce((sum,v)=>sum+v[3],0)===32768,'Anchor sample count');
 return {partials,result,totals,reference,responseInputs:inputs,maxRelativeError,anchors:Array.from(s.anchors.value.array),status:e.getFlameSceneLightStatus()};
}
export async function captureAnchoredJetLight(c,recipe,{zeroKey=false}={}){
 const e=c.engine,clock=e.simulationTime,before=await fields(c),baseline={...c.controls},savedSeed=e.uRenderFrameIndex.value,records=[],driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);
 check(e.volumeMesh,'Volume mesh unavailable');
 const hidden=new Map(),geometry=new THREE.PlaneGeometry(1.25,1.25),material=new THREE.MeshStandardMaterial({color:0x808080,roughness:1,metalness:0,emissive:0,emissiveIntensity:0,envMapIntensity:0,side:THREE.DoubleSide});
 const receiverPipeline=new THREE.RenderPipeline(e.renderer);receiverPipeline.outputNode=e.scenePass.getTextureNode();
 const group=new THREE.Group();group.name='explicit-neutral-light-receivers';
 const cards=[-2.8,0,2.8].map((x,i)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,2.4,-1.2);mesh.name=['source','middle','tip'][i];group.add(mesh);return mesh;});
 const emitterLights=new Set([...e.emitters.values()].map(r=>r.pointLight));e.scene.traverse(o=>{if(o.isLight&&!emitterLights.has(o)){hidden.set(o,o.visible);o.visible=false;}});
 for(const object of [e.floor,e.studioRoom,e.volumeShadowMesh])if(object){hidden.set(object,object.visible);object.visible=false;}
 let failure=null,fieldHashesAfterToggle=null;
 const keyIntensity=e.keyLight.intensity;
 const volumeVisible=e.volumeMesh.visible,root=[...e.emitters.values()][0].root,rootPosition=root.position.clone(),dynamic={};e.scene.add(group);group.updateMatrixWorld(true);
 const frame=async(label,view,repeat=false)=>{if(zeroKey){e.keyLight.visible=true;e.keyLight.intensity=0;}e.volumeMesh.visible=view==='composite';e.uRenderFrameIndex.value=101;let png,frameId,renderCalls;
  await driver.render(()=>{frameId=e.renderer.info.frame;const start=e.renderer.info.render.calls;(view==='receivers'?receiverPipeline:e.renderPipeline).render();renderCalls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(renderCalls>=2,'Cached frame');
  const boxes=cards.map(mesh=>{const points=[[-.625,-.625],[.625,-.625],[.625,.625],[-.625,.625]].map(([x,y])=>mesh.localToWorld(new THREE.Vector3(x,y,0)).project(e.camera)).map(p=>[(p.x+1)*e.canvas.width/2,(1-p.y)*e.canvas.height/2]);return {name:mesh.name,bounds:[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))]};});
  return {label,view,repeat,png,frameId,renderCalls,simulationTime:e.simulationTime,boxes,status:e.getFlameSceneLightStatus()};};
 const capturePair=async(label,view)=>{records.push(await frame(label,view),await frame(label,view,true));};
 try{await driver.freeze();
  for(const [label,enabled]of [['off-before',false],['on',true],['off-after',false]]){
   await e.setFlameSceneLightOptions({enabled});e.updateEmitterLighting(c.controls,0);
   // Rebuild warm frames are excluded from received A/A pairs.
   for(let i=0;i<3;i++)await frame('warm', 'composite');
   const response=enabled?await cache(c):null;
   if(enabled){if(recipe==='blown-smoke')check(response.result.every(v=>v===0),'Cold smoke generated a lamp');else check(response.result.some((v,i)=>i%4<3&&v>0),'Hot anchored jet generated no lamp');dynamic.hot=response;}
   for(const view of ['composite','receivers']){await frame('warm',view);await capturePair(label,view);}
  }
  fieldHashesAfterToggle=await fields(c);check(JSON.stringify(before)===JSON.stringify(fieldHashesAfterToggle),'Light toggle mutated fields');check(e.simulationTime===clock,'Clock advanced');
  if(recipe==='animated-jet'){
   c.controls.fireHue=baseline.fireHue+90;e.applyControls({...c.controls},false);await e.setFlameSceneLightOptions({enabled:true});dynamic.paletteImmediate=await cache(c);dynamic.paletteUniform={requestedHue:c.controls.fireHue,activeHue:e.controlsSnapshot.fireHue,uniformHue:e.uFireHue.value,rendererFrame:e.renderer.info.frame};dynamic.paletteImmediateChanged=dynamic.paletteImmediate.result.some((v,i)=>i%4<3&&Math.abs(v-dynamic.hot.result[i])>1e-5);await frame('palette-refresh','composite');await e.setFlameSceneLightOptions({enabled:true});dynamic.palette=await cache(c);check(dynamic.palette.result.some((v,i)=>i%4<3&&Math.abs(v-dynamic.hot.result[i])>1e-5),'Palette unchanged after real frame');await frame('warm','receivers');await capturePair('palette','receivers');
   Object.assign(c.controls,baseline,{emissionEnabled:false});e.applyControls({...c.controls},false);await e.setFlameSceneLightOptions({enabled:true});dynamic.cut=await cache(c);check(dynamic.cut.result.some((v,i)=>i%4<3&&v>0),'Source cut erased hot gas RGB');await frame('warm','receivers');await capturePair('cut-hot-gas','receivers');
   root.position.x+=1;root.updateMatrixWorld(true);e.updateEmitterLighting(c.controls,0);dynamic.moved=await cache(c);await frame('warm','receivers');await capturePair('moved-anchor','receivers');
   dynamic.fieldsAfterHeldChanges=await fields(c);check(JSON.stringify(before)===JSON.stringify(dynamic.fieldsAfterHeldChanges),'Held changes mutated fields');check(e.simulationTime===clock,'Held change advanced time');
   e.reset();e.updateEmitterLighting(c.controls,0);await e.setFlameSceneLightOptions({enabled:true});dynamic.cold=await cache(c);check(dynamic.cold.result.every(v=>v===0),'Reset retained light');await frame('warm','receivers');await capturePair('reset-cold','receivers');
  }
 }catch(error){failure=error.stack||String(error);}
 finally{
  await e.setFlameSceneLightOptions({enabled:false});Object.assign(c.controls,baseline);e.applyControls({...c.controls},false);root.position.copy(rootPosition);root.updateMatrixWorld(true);e.volumeMesh.visible=volumeVisible;e.uRenderFrameIndex.value=savedSeed;for(const [object,visible]of hidden)object.visible=visible;e.keyLight.intensity=keyIntensity;e.scene.remove(group);receiverPipeline.dispose();geometry.dispose();material.dispose();await driver.release();
 }
 const errors=[...(failure?[failure]:[]),...c.errors];
 return {status:errors.length?'fail':'pass',method:'anchored-source-neutral-receivers-held-light-v1',recipe,quality:c.quality,grid:c.grid,clockBefore:clock,fieldHashesBefore:before,fieldHashesAfterToggle,dynamic,receiverDefinition:{positions:cards.map(m=>m.position.toArray()),size:[1.25,1.25],color:0x808080,roughness:1,envMapIntensity:0,otherLightsHidden:true,simulationCollision:false,zeroIntensityKeyVisible:zeroKey,receiverPass:'scene-pass-only-without-volume-composite-v1'},records,cleanup:{removed:!e.scene.children.includes(group),geometryDisposed:true,materialDisposed:true,loopRestored:e.renderer.getAnimationLoop()===null,cacheDisabled:!e.getFlameSceneLightStatus().enabled},errors,scope:'Development fixture; no native/exports/cost/physical power claim; reset is a separate destructive explicit phase before disposable fixture cleanup'};
}
