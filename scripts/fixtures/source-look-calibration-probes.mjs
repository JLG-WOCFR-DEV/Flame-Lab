import {createSourceRecipeSnapshot,sourceRecipeCamera} from '/src/workbench/sourceRecipes.ts';
import {DEFAULT_VOLUME_CONTROLS} from '/src/components/volumeControlConfig.ts';
import {sanitizeVolumeControls} from '/src/scene/sceneDocument.ts';
const check=(v,m)=>{if(!v)throw new Error(m);};
const hash=async a=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',a))].map(v=>v.toString(16).padStart(2,'0')).join('');
export const baselineCamera={position:[3.4,4,7.2],target:[-2.2,2.5,0],fov:34,freeFly:false};
export const wideCamera={position:[0,4.7,7.5],target:[0,3.2,0],fov:50,freeFly:false};
export const sourceLookVariants={
 'animated-jet':[
  {id:'current',controls:{},camera:'current'},
  {id:'wide',controls:{},camera:'wide'},
  {id:'gentle',controls:{fireIntensity:14},camera:'wide'},
  {id:'tongues',controls:{fireIntensity:18,glowSpread:3},camera:'wide'},
  {id:'warm',controls:{fireIntensity:18,blackbodyTemperatureK:4000,glowSpread:3},camera:'wide'},
  {id:'balanced',controls:{fireIntensity:26,glowSpread:3.5},camera:'wide'},
  {id:'samples',controls:{fireIntensity:26,glowSpread:3.5,raySteps:56},camera:'wide'},
 ],
 'blown-smoke':[
  {id:'current',controls:{},camera:'current'},
  {id:'wide',controls:{},camera:'wide'},
  {id:'key',controls:{keyLightIntensity:180},camera:'wide'},
  {id:'fill',controls:{keyLightIntensity:180,shadowAmbient:.85,shadowAbsorption:.7,exposure:1.65},camera:'wide'},
  {id:'strong',controls:{keyLightIntensity:320,shadowAmbient:.8,shadowAbsorption:.7,exposure:1.65,pointLightIntensity:0},camera:'wide'},
 ],
};
export async function prepareSourceLook(c,id){const e=c.engine;await e.prepareInteractiveMaterials();const snapshot=createSourceRecipeSnapshot(id,DEFAULT_VOLUME_CONTROLS,c.quality,'source look calibration');Object.assign(snapshot.document.controls,{fireIntensity:id==='blown-smoke'?0:35,glowSpread:4.05,keyLightIntensity:65,pointLightIntensity:3.2,...(id==='blown-smoke'?{shadowAmbient:.55,shadowAbsorption:1.1,exposure:1.5}:{})});Object.assign(snapshot.document.controls,{qualityPolicy:'fixed',adaptiveSimulationQuality:false,pressureIterations:c.profile.defaultPressureIterations,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale,denoise:c.profile.defaultDenoise,bloom:c.profile.defaultBloom,sharpen:c.profile.defaultSharpen});Object.assign(c.controls,snapshot.document.controls);await e.restoreSceneSessionSnapshot(snapshot,{restoreFields:false,announce:false});e.applyCameraPose(baselineCamera);e.setFlameOptions({enabled:false});e.setFlameRenderOptions({enabled:false,reconstruction:'linear',depthMode:'historical'});e.setFlamePostEmissionFusion(false);await e.setFlameSceneLightOptions({enabled:false});if(e.curlNoiseDirty){await c.compute(e.computeCurlNoisePass);e.curlNoiseDirty=false;}return snapshot;}
export async function advanceSourceLook(c,steps){for(let i=0;i<steps;i++){const e=c.engine,t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);e.updateEmitterLighting(c.controls,1/120);e.updateInteractionParticles(1/120);if(i%12===11)await c.runtime.device.queue.onSubmittedWorkDone();}await c.runtime.device.queue.onSubmittedWorkDone();}
async function fields(c){const out={};for(const name of ['velocityA','dyeA','flameA']){const a=await c.read(c.engine[name]);check(a.every(Number.isFinite),'Non-finite '+name);out[name]=await hash(a);if(name==='dyeA'){let smoke=0,heat=0,fuel=0;for(let i=0;i<a.length;i+=4){smoke+=a[i];heat+=a[i+1];fuel+=a[i+3];}out.summary={smoke,heat,fuel};}}return out;}
export async function captureSourceLook(c,id,baselineControls){
 const e=c.engine,before=await fields(c),clock=e.simulationTime,records=[],native=e.getNativeTexture(e.dyeA),size=[native.width,native.height,native.depthOrArrayLayers],scratch=[];let backup,blank,backedUp=false,restored=false;
 const copy=async(from,to)=>{const encoder=c.runtime.device.createCommandEncoder();encoder.copyTextureToTexture({texture:from},{texture:to},size);c.runtime.device.queue.submit([encoder.finish()]);await c.runtime.device.queue.onSubmittedWorkDone();};
 const frame=async()=>{e.uRenderFrameIndex.value=20261011%65536;return new Promise((resolve,reject)=>requestAnimationFrame(()=>{try{e.renderPipeline.render();resolve(e.canvas.toDataURL('image/png').split(',')[1]);}catch(error){reject(error);}}));};
 try{
  backup=c.runtime.device.createTexture({label:'source-look-held-dye',size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});scratch.push(backup);
  blank=c.runtime.device.createTexture({label:'source-look-zero-dye',size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});scratch.push(blank);await copy(native,backup);backedUp=true;
  const loaded=createSourceRecipeSnapshot(id,DEFAULT_VOLUME_CONTROLS,c.quality,'loaded recipe');const keys=['fireIntensity','glowSpread','keyLightIntensity','pointLightIntensity','shadowAmbient','shadowAbsorption','exposure'];const variants=[...sourceLookVariants[id],{id:'loaded',controls:Object.fromEntries(keys.map(k=>[k,loaded.document.controls[k]])),camera:'loaded'}];
  for(const v of variants){
   const controls=sanitizeVolumeControls({...baselineControls,...v.controls},DEFAULT_VOLUME_CONTROLS);for(const [key,value]of Object.entries(v.controls))check(controls[key]===value,'Candidate clamped: '+key);e.applyControls(controls,false);const camera=v.camera==='loaded'?{...sourceRecipeCamera(id),freeFly:false}:v.camera==='wide'?wideCamera:baselineCamera;e.applyCameraPose(camera);e.updateEmitterLighting(controls,0);
   const png=await frame();await c.runtime.device.queue.onSubmittedWorkDone();let empty;try{await copy(blank,native);empty=await frame();await c.runtime.device.queue.onSubmittedWorkDone();}finally{await copy(backup,native);restored=true;}
   records.push({id:v.id,controlsPatch:v.controls,controls,camera,png,empty,lights:[...e.emitters.values()].map(r=>({temperature:r.settings.temperature,intensity:r.pointLight.intensity})),simulationTime:e.simulationTime});
  }
 }finally{try{if(backedUp)await copy(backup,native);}finally{for(const texture of scratch)texture.destroy();e.applyControls(baselineControls,false);e.applyCameraPose(baselineCamera);}}
 const after=await fields(c);check(JSON.stringify(before)===JSON.stringify(after)&&e.simulationTime===clock,'Look capture changed simulation');await c.runtime.device.queue.onSubmittedWorkDone();await new Promise(r=>setTimeout(r,0));check(c.errors.length===0,c.errors.join(';'));
 return {recipe:id,quality:c.quality,grid:c.grid,steps:Math.round(clock*120),simulationTime:clock,fieldHashesBefore:before,fieldHashesAfter:after,referenceMethod:'GPU-dye-backup-zero-render-restore-v1',scratch:{allocated:scratch.length,destroyed:scratch.length,restored,bytes:2*size.reduce((a,b)=>a*b,1)*8},records,errors:[...c.errors]};
}
