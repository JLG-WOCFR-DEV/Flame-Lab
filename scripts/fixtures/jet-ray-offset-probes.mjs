// Explicit study only. No runtime default, serialized setting or per-frame readback.
import {float,fract,texture,screenCoordinate,interleavedGradientNoise,vec2} from 'three/tsl';
import {FrozenRendererFrames} from '/src/volume/frozenRendererFrames.ts';
import {prepareSourceLook,advanceSourceLook} from './source-look-calibration-probes.mjs';
import {sourceRecipeCamera,createSourceRecipeSnapshot} from '/src/workbench/sourceRecipes.ts';
import {DEFAULT_VOLUME_CONTROLS} from '/src/components/volumeControlConfig.ts';
import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
const check=(v,m)=>{if(!v)throw new Error(m);};
const hash=async a=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',a))].map(v=>v.toString(16).padStart(2,'0')).join('');
export const offsetModes=['current','centered-040','centered-020','midpoint'];
export async function prepareJetOffset(c){
 const snapshot=await prepareSourceLook(c,'animated-jet');
 const loaded=createSourceRecipeSnapshot('animated-jet',DEFAULT_VOLUME_CONTROLS,c.quality,'jet offset study');
 for(const k of ['fireIntensity','glowSpread','keyLightIntensity','pointLightIntensity','exposure'])snapshot.document.controls[k]=loaded.document.controls[k];
 Object.assign(c.controls,snapshot.document.controls,{temporalDenoise:false,paused:true});
 c.engine.applyControls(c.controls,false);c.engine.applyCameraPose({...sourceRecipeCamera('animated-jet'),freeFly:false});
 c.engine.updateEmitterLighting(c.controls,0);
 return snapshot;
}
export function offsets(c){
 const e=c.engine,tile=float(e.blueNoiseTexture.image.width),uv=screenCoordinate.xy.div(tile);
 const stable=texture(e.blueNoiseTexture,fract(uv)).r;
 const scroll=vec2(e.uRenderFrameIndex.mul(.7548776662466927),e.uRenderFrameIndex.mul(.5698402909980532));
 const animated=fract(texture(e.blueNoiseTexture,fract(uv.add(scroll))).r.mul(.9).add(interleavedGradientNoise(screenCoordinate).mul(.1)));
 const noise=c.profile.cheapVolumeSampling?stable:animated;
 return {'current':e.volumeMaterial.offsetNode,'centered-040':float(.5).add(noise.sub(.5).mul(.4)), 'centered-020':float(.5).add(noise.sub(.5).mul(.2)),midpoint:float(.5)};
}
async function fields(c){const out={};for(const key of ['velocityA','dyeA','flameA']){const a=await c.read(c.engine[key]);check(a.every(Number.isFinite),'Non-finite '+key);out[key]=await hash(a);}return out;}
export async function captureJetOffset(c,{seeds=[101,202,303,404],backgrounds=['#050508','#d6d6d6']}={}){
 const e=c.engine,clock=e.simulationTime,before=await fields(c),nodes=offsets(c),savedBackground=e.viewportBackgroundColor,savedSeed=e.uRenderFrameIndex.value;
 const native=e.getNativeTexture(e.dyeA),size=[native.width,native.height,native.depthOrArrayLayers],scratch=[],records=[];
 let backup,blank,backed=false;
 const floorVisible=e.floor?.visible,roomVisible=e.studioRoom?.visible;
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);
 const copy=async(from,to)=>{const encoder=c.runtime.device.createCommandEncoder();encoder.copyTextureToTexture({texture:from},{texture:to},size);c.runtime.device.queue.submit([encoder.finish()]);await c.runtime.device.queue.onSubmittedWorkDone();};
 const frame=async seed=>{let png,frameId,calls;e.uRenderFrameIndex.value=seed;await driver.render(()=>{frameId=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(calls>=3,'Cached volume frame');return {png,frameId,renderCalls:calls};};
 try{
  await driver.freeze();
  if(e.floor)e.floor.visible=false;if(e.studioRoom)e.studioRoom.visible=false;
  backup=c.runtime.device.createTexture({label:'jet-offset-held-dye',size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});scratch.push(backup);
  blank=c.runtime.device.createTexture({label:'jet-offset-zero-dye',size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});scratch.push(blank);await copy(native,backup);backed=true;
  for(const background of backgrounds){e.setViewportBackgroundColor(background);
   for(const mode of offsetModes){e.volumeMaterial.offsetNode=nodes[mode];e.volumeMaterial.needsUpdate=true;
    for(const seed of seeds)records.push({background,mode,seed,...await frame(seed)});
    records.push({background,mode,seed:seeds[0],repeat:true,...await frame(seeds[0])});
   }
   await copy(blank,native);try{records.push({background,mode:'empty',seed:seeds[0],...await frame(seeds[0])});}finally{await copy(backup,native);}
  }
 }finally{try{if(backed)await copy(backup,native);}finally{for(const s of scratch)s.destroy();e.volumeMaterial.offsetNode=nodes.current;e.volumeMaterial.needsUpdate=true;e.setViewportBackgroundColor(savedBackground);if(e.floor)e.floor.visible=floorVisible;if(e.studioRoom)e.studioRoom.visible=roomVisible;e.uRenderFrameIndex.value=savedSeed;await driver.release();}}
 const after=await fields(c);check(JSON.stringify(before)===JSON.stringify(after),'Fields mutated');check(e.simulationTime===clock,'Clock advanced');check(c.errors.length===0,c.errors.join(';'));
 return {method:'jet-ray-start-offset-held-fields-v1',quality:c.quality,grid:c.grid,steps:Math.round(clock*120),simulationTime:clock,controls:{...c.controls},fieldHashesBefore:before,fieldHashesAfter:after,scratch:{allocated:scratch.length,destroyed:scratch.length,bytes:2*size.reduce((a,b)=>a*b,1)*8},plateMethod:'solid-background-hidden-studio-v1',originalOffsetRestored:e.volumeMaterial.offsetNode===nodes.current,loopRestored:e.renderer.getAnimationLoop()===null,records,errors:[...c.errors]};
}
export async function costJetOffset(c){
 const e=c.engine,nodes=offsets(c);
 try{const result=await benchmarkRenderModes(c,{method:'jet-ray-offset-fixed-substeps-whole-frame-cost-v1',modes:offsetModes,rounds:3,framesPerWindow:30,warmupFrames:8,maxFramesPerSegment:30,
 async prepare(){await prepareJetOffset(c);await advanceSourceLook(c,360);},configure(mode){e.volumeMaterial.offsetNode=nodes[mode];e.volumeMaterial.needsUpdate=true;},
 beforeFrame(){for(let i=0;i<2;i++){const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);}e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;},
 async afterWindow(){return {simulationTime:e.simulationTime,fieldHashes:await fields(c),errors:[...c.errors]};}});
 check(c.errors.length===0,c.errors.join(';'));return {...result,quality:c.quality,grid:c.grid,errors:[...c.errors],scope:'Chrome development complete volume frame with two fixed simulation substeps; queue span includes submission gaps; no app FPS or SLA'};
 }finally{e.volumeMaterial.offsetNode=nodes.current;e.volumeMaterial.needsUpdate=true;}
}
