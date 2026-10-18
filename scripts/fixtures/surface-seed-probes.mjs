import * as THREE from 'three/webgpu';
import { float, uniform, vec3, vec4 } from 'three/tsl';
import { legacySurfaceSeedFalloffNode, upwardDiscSeedFalloffNode } from '/src/volume/surfaceSeedShape.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { EFFECT_LIBRARY, resolveEffectLibraryControls } from '/src/workbench/effectLibrary.ts';
import { createEffectRecipeScene, effectRecipeAsset, verifyEffectRecipeAsset } from '/src/workbench/effectRecipeScene.ts';
import { EFFECT_LIBRARY_FRAMES } from '/src/workbench/effectLibraryFrames.ts';
import { DEFAULT_VOLUME_CONTROLS, VOLUME_PRESETS } from '/src/components/volumeControlConfig.ts';
const sha=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',value))].map(x=>x.toString(16).padStart(2,'0')).join('');
const ss=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export async function probeSurfaceSeedShape(c){
  const e=c.engine,renderer=e.renderer,driver=new FrozenRendererFrames(renderer,()=>e.disposed||e.gpuDeviceLost);
  const target=new THREE.RenderTarget(1,1,{type:THREE.FloatType,depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
  const input=uniform(new THREE.Vector4()),cell=uniform(.09375),radius=input.w,half=radius.mul(1.35);
  const local=input.xyz.add(vec3(0,half.mul(.45),0));
  const material=new THREE.NodeMaterial({toneMapped:false});material.fragmentNode=vec4(legacySurfaceSeedFalloffNode(local,radius,half),upwardDiscSeedFalloffNode(input.xyz,radius,cell),float(0),float(1));
  const quad=new THREE.QuadMesh(material),previous=renderer.getRenderTarget(),records=[];let maxError=0;
  await driver.freeze();try{
    for(const values of [[0,-2,0,.25],[0,-1,0,.25],[0,-.094,0,.25],[0,-.046875,0,.25],[0,0,0,.25],[0,.275,0,.25],[0,.55,0,.25],[.3,0,0,.25],[.1,.1,0,.25],[0,-4,0,1]]){
      input.value.set(...values);const[x,y,z,r]=values,h=r*1.35,ly=y+h*.45,radial=Math.hypot(x,z)/r;
      const shell=1-ss(.35,1.05,Math.hypot(radial,ly/(h*1.65)*.9));
      const disk=(1-ss(r*.3,r*1.1,Math.hypot(x,z)))*(1-ss(0,h*.55,ly));
      const expected=[Math.max(shell,disk*.85),(1-ss(r*.3,r*1.1,Math.hypot(x,z)))*ss(-.09375,0,y)*(1-ss(0,r*2.2,y)),0,1];
      await driver.render(()=>{renderer.setRenderTarget(target);quad.render(renderer);});const actual=[...await renderer.readRenderTargetPixelsAsync(target,0,0,1,1)];
      actual.forEach((v,i)=>{if(!Number.isFinite(v))throw Error('Non-finite seed probe');maxError=Math.max(maxError,Math.abs(v-expected[i]));});records.push({input:values,expected,actual});
    }
    if(maxError>2e-6)throw Error(`Seed probe mismatch ${maxError}`);
    return {method:'production-surface-seed-rgba32float-v1',maxError,records};
  }finally{renderer.setRenderTarget(previous);material.dispose();target.dispose();await driver.release();}
}
export async function prepareWick(c,local){
  const entry=EFFECT_LIBRARY.find(e=>e.id==='torche'),metadata=effectRecipeAsset('torche');
  const file=await verifyEffectRecipeAsset('torche',await(await fetch('/scene-library/'+metadata.fileName)).arrayBuffer());
  const controls=resolveEffectLibraryControls(entry,{default:DEFAULT_VOLUME_CONTROLS,torche:VOLUME_PRESETS.Torche,fumee:VOLUME_PRESETS.Fumée});
  Object.assign(controls,{paused:true,qualityPolicy:'fixed',temporalDenoise:false,volumeShadows:'off',embers:0,
    pressureIterations:c.profile.defaultPressureIterations,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale});
  const snapshot=createEffectRecipeScene(entry,controls,c.quality,{id:'wick-asset',files:[file]},'0.6.6-alpha.3');
  if(!local)delete snapshot.document.emitters[0].settings.vfxSeedShape;
  await c.engine.restoreSceneSessionSnapshot(snapshot,{replaceExisting:true,restoreFields:false,announce:false});
  Object.assign(c.controls,snapshot.document.controls);c.engine.applyControls({...c.controls},false);
  c.engine.applyCameraPose({...EFFECT_LIBRARY_FRAMES.torche,freeFly:false});
  if(c.engine.curlNoiseDirty){await c.engine.renderer.computeAsync(c.engine.computeCurlNoisePass);c.engine.curlNoiseDirty=false;}
}
export async function probeWickFields(c,local){
  await prepareWick(c,local);const e=c.engine,records=[];
  const record=[...e.emitters.values()][0];
  const source={center:record.emissionWorldCenter.toArray(),radius:record.emissionRadius,
    bounds:record.emissionWorldBounds.toArray?.()??{min:record.emissionWorldBounds.min.toArray(),max:record.emissionWorldBounds.max.toArray()},
    uniforms:{center: e.emitterWindSlots[0].centerRadius.value.toArray(),local:e.emitterWindSlots[0].surfaceLocalSeed?.value??0},
    settings:record.settings};
  for(let step=1;step<=360;step++){
    e.simulationTime=step/120;e.processEmitterTimeline(c.controls,e.simulationTime);e.updateTemporalUniforms(e.simulationTime);
    e.encodeSimulationStep(c.controls);if(step%12===0)await c.runtime.device.queue.onSubmittedWorkDone();
    if([1,120,360].includes(step)){
      const dye=await c.read(e.dyeReadNode.value),velocity=await c.read(e.velocityA),[nx,ny,nz]=c.grid,rows=Array.from({length:ny},()=>({maxTemperature:0,heat:0}));
      for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const i=((z*ny+y)*nx+x)*4,t=dye[i+1];if(!Number.isFinite(t))throw Error('Non-finite wick field');rows[y].maxTemperature=Math.max(rows[y].maxTemperature,t);rows[y].heat+=Math.max(t,0);}
      records.push({step,time:e.simulationTime,hashes:{dye:await sha(dye),velocity:await sha(velocity)},rows});
    }
  }
  const modeBefore=e.emitterWindSlots[0].surfaceLocalSeed?.value??0;
  if(e.emitterWindSlots[0].surfaceLocalSeed){
    e.updateEmitterSettings(record.id,{vfxSeedShape:undefined});
    if(e.emitterWindSlots[0].surfaceLocalSeed.value!==0)throw Error('Stale source shape after legacy rollback');
    e.updateEmitterSettings(record.id,{vfxSeedShape:'upward-disc-v1'});
    if(e.emitterWindSlots[0].surfaceLocalSeed.value!==1)throw Error('Source shape did not activate');
    e.removeEmitter(record.id);
    if(e.emitterWindSlots[0].surfaceLocalSeed.value!==0)throw Error('Stale source shape after removal');
  }
  return {source,grid:c.grid,bottom:e.domainBottomY,size:e.volumeWorldSize.toArray(),records,modeLifecycle:{initial:modeBefore,rollbackAndRemovalChecked:!!e.emitterWindSlots[0].surfaceLocalSeed}};
}
export async function probeWickBake(c){
  const {runBakeCheckpointCase}=await import('./flame-bake-checkpoint-probes.mjs');
  const {runCancellableBakeTick}=await import('/src/volume/bakeCancellation.ts');
  return runBakeCheckpointCase(c,'torch-wick',{cache:false,failures:false,sequenceOptions:{frameCount:2,startTime:3,fps:4,seed:20261016},prepareCase:async()=>{
    const e=c.engine;e.clearInteractionParticlePool();await prepareWick(c,true);
    for(let step=1;step<=360;step++)await runCancellableBakeTick(e.renderer,undefined,()=>{
      const time=step/120;e.processEmitterTimeline(c.controls,time);e.simulationTime=time;e.updateTemporalUniforms(time);
      e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(0);
    });await c.runtime.device.queue.onSubmittedWorkDone();e.uRenderFrameIndex.value=20261016%65536;
  }});
}
