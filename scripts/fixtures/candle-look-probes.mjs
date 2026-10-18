import { CANDLE_RECIPE } from '/src/workbench/candleRecipe.ts';
import { resolveEffectLibraryControls } from '/src/workbench/effectLibrary.ts';
import { DEFAULT_VOLUME_CONTROLS, VOLUME_PRESETS } from '/src/components/volumeControlConfig.ts';
import { effectRecipeAsset, verifyEffectRecipeAsset, createEffectRecipeScene } from '/src/workbench/effectRecipeScene.ts';
import { EFFECT_LIBRARY_FRAMES } from '/src/workbench/effectLibraryFrames.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { encodeVolumeSceneBundle } from '/src/scene/scenePersistence.ts';
import { runCancellableBakeTick } from '/src/volume/bakeCancellation.ts';
const b64=bytes=>{let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);};
export async function prepareCandle(c, gain=1, options={}){
 const metadata=effectRecipeAsset('bougie'),file=await verifyEffectRecipeAsset('bougie',await(await fetch('/scene-library/'+metadata.fileName)).arrayBuffer());
 const controls=resolveEffectLibraryControls(CANDLE_RECIPE,{default:DEFAULT_VOLUME_CONTROLS,torche:VOLUME_PRESETS.Torche,fumee:VOLUME_PRESETS.Fumée});
 Object.assign(controls,{paused:true,qualityPolicy:'fixed',temporalDenoise:true,temporalDenoiseDamp:.84,
  pressureIterations:c.profile.defaultPressureIterations,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale,volumeShadows:'off'});
 Object.assign(controls,options.controls??{});
 const snapshot=createEffectRecipeScene(CANDLE_RECIPE,controls,c.quality,{id:'candle-asset',files:[file]},'0.6.6-alpha.3');snapshot.document.controls.paused=true;
 Object.assign(snapshot.document.emitters[0].settings.directionalSource,options.source??{});
 const bundle=await encodeVolumeSceneBundle(snapshot);
 await c.engine.restoreSceneSessionSnapshot(snapshot,{replaceExisting:true,restoreFields:false,announce:false});
 Object.assign(c.controls,snapshot.document.controls);const e=c.engine;e.applyControls({...c.controls},false);e.uFireIntensity.value*=gain;e.applyCameraPose({...EFFECT_LIBRARY_FRAMES.bougie,freeFly:false});
 if(options.blueScale!==undefined)e.uFlameBlueColor.value.multiplyScalar(options.blueScale);
 if(options.environmentPrototype!==undefined)e.scene.environmentIntensity=options.environmentPrototype;
 // QA-only world-metric counterfactual. The returned bundle deliberately
 // remains the normal recipe; this prototype is never presented as portable.
 if(options.domainPrototype){
  e.volumeWorldSize.fromArray(options.domainPrototype);e.volumeCenter.y=e.domainBottomY+e.volumeWorldSize.y/2;e.volumeDiagonal=e.volumeWorldSize.length();e.updateDomainBounds();
  for(const [key,value]of[['uVolumeWorldSize',e.volumeWorldSize],['uVolumeCenter',e.volumeCenter],['uInverseCellSize',e.inverseCellSize],['uInverseCellSizeSquared',e.inverseCellSizeSquared]])e[key].value.copy(value);
  e.uVolumeDiagonal.value=e.volumeDiagonal;e.uPressureDenominator.value=e.pressureDenominator;
  for(const mesh of[e.volumeMesh,e.volumeShadowMesh,e.domainBoundsHelper])if(mesh){mesh.position.copy(e.volumeCenter);mesh.scale.copy(e.volumeWorldSize);mesh.updateMatrixWorld(true);}
  e.domainPressureDirty=true;e.curlNoiseDirty=true;
 }
 if(options.warpBypass)e.uEmptySpaceDensityDetail.value=1e9;
 if(e.curlNoiseDirty){await e.renderer.computeAsync(e.computeCurlNoisePass);e.curlNoiseDirty=false;}
 return {bundle};
}
export async function probeCandleLook(c, gain=1, options={}){
 const {bundle}=await prepareCandle(c,gain,options),e=c.engine;
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost),captures=[];
 const scratch=document.createElement('canvas');scratch.width=e.canvas.width;scratch.height=e.canvas.height;const ctx=scratch.getContext('2d');
 await driver.freeze();try{
  const checkpoints=options.checkpoints??[44,360,720];
  for(let step=1;step<=Math.max(...checkpoints);step++){
   await runCancellableBakeTick(e.renderer,undefined,()=>{e.simulationTime=step/120;e.processEmitterTimeline(c.controls,e.simulationTime);e.updateTemporalUniforms(e.simulationTime);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);});
   if(checkpoints.includes(step)){
    const dye=await c.read(e.dyeReadNode.value);if(!dye.every(Number.isFinite))throw Error('Non-finite candle field');
    const velocity=await c.read(e.velocityA),sha=async values=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',values))].map(v=>v.toString(16).padStart(2,'0')).join('');
    const fieldHashes={dye:await sha(dye),velocity:await sha(velocity)};
    let peakTemperature=0;for(let i=1;i<dye.length;i+=4)peakTemperature=Math.max(peakTemperature,dye[i]);
    const [nx,ny,nz]=c.grid,low=[nx,ny,nz],high=[-1,-1,-1];let activeCells=0;
    for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++)if(dye[((z*ny+y)*nx+x)*4+1]>=peakTemperature*.2){activeCells++;for(const [a,v]of[x,y,z].entries()){low[a]=Math.min(low[a],v);high[a]=Math.max(high[a],v);}}
    const activeWorldSize=high.map((v,a)=>(v-low[a]+1)*e.volumeWorldSize.getComponent(a)/c.grid[a]);
    for(let frame=0;frame<90;frame++)await driver.render(()=>{e.uRenderFrameIndex.value++;e.renderPipeline.render();if(frame===89)ctx.drawImage(e.canvas,0,0);});
    // Screen-space presence/shape proxy, not an artistic acceptance or a
    // calibrated physical size. Exclude the wax and inspect above the wick.
    const {Vector3}=await import('three/webgpu'),center=[...e.emitters.values()][0].emissionWorldCenter;
    const corners=[[-.4,.06],[.4,1.6]].map(([x,y])=>new Vector3(center.x+x,center.y+y,center.z).project(e.camera));
    const x0=Math.max(0,Math.floor((Math.min(...corners.map(p=>p.x))+1)*scratch.width/2)),x1=Math.min(scratch.width,Math.ceil((Math.max(...corners.map(p=>p.x))+1)*scratch.width/2));
    const y0=Math.max(0,Math.floor((1-Math.max(...corners.map(p=>p.y)))*scratch.height/2)),y1=Math.min(scratch.height,Math.ceil((1-Math.min(...corners.map(p=>p.y)))*scratch.height/2));
    const pixels=ctx.getImageData(x0,y0,x1-x0,y1-y0),xs=[],ys=[];
    for(let y=0;y<pixels.height;y++)for(let x=0;x<pixels.width;x++){const i=(y*pixels.width+x)*4,[r,g,b]=pixels.data.subarray(i,i+3);if((r+g+b)/3>=180&&r>b*1.1&&g>b){xs.push(x);ys.push(y);}}
    const bounds=xs.length?{width:Math.max(...xs)-Math.min(...xs)+1,height:Math.max(...ys)-Math.min(...ys)+1}:null;
    captures.push({step,time:e.simulationTime,peakTemperature,fieldHashes,actual:{worldSize:e.volumeWorldSize.toArray(),cellSize:e.cellWorldSize.toArray(),detailThreshold:e.uEmptySpaceDensityDetail.value,materialSteps:e.volumeMaterial.steps,temporal:!!e.temporalPass,temporalValid:e.temporalPass?.historyValid.value,temporalWeight:e.temporalPass?.damp.value,jitter:e.uTemporalJitter.value},fieldShape:{threshold:peakTemperature*.2,activeCells,low,high,activeWorldSize,aspect:activeWorldSize[1]/Math.max(activeWorldSize[0],activeWorldSize[2])},proxy:{roi:[x0,y0,x1-x0,y1-y0],yellowPixels:xs.length,bounds,aspect:bounds?bounds.height/bounds.width:null},controls:{...c.controls},source:[...e.emitters.values()][0].settings.directionalSource,camera:e.getCameraPose(),png:scratch.toDataURL('image/png').split(',')[1]});
   }
  }
  return {method:'candle-first-native-look-v1',scope:'Proposed VFX scene. Explicit QA render gain, blue scale, environment, world-metric and warp-bypass overrides are not represented by the bundle. No adoption or user verdict.',renderGainPrototype:gain,blueScalePrototype:options.blueScale??1,environmentPrototype:options.environmentPrototype??null,domainPrototype:options.domainPrototype??null,warpBypass:options.warpBypass??false,bundle:b64(new Uint8Array(await bundle.arrayBuffer())),captures,scene:e.getEmitterSceneInfo()};
 }finally{await driver.release();}
}
