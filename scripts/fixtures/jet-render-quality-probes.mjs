// User-triggered look study. All budgets recorded; no production default changes.
import {FrozenRendererFrames} from '/src/volume/frozenRendererFrames.ts';
import {prepareJetOffset} from './jet-ray-offset-probes.mjs';
import {advanceSourceLook} from './source-look-calibration-probes.mjs';
import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
const check=(v,m)=>{if(!v)throw new Error(m);};
const hash=async a=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',a))].map(v=>v.toString(16).padStart(2,'0')).join('');
export const prepareJetQuality=prepareJetOffset;
export function qualityVariants(c){const more=c.quality==='safe'?56:80;return [
 {id:'current',patch:{}}, {id:'unfiltered',patch:{denoise:false}},
 {id:'bilateral-light',patch:{denoise:true,denoiseMode:'bilateral',denoiseStrength:0}},
 {id:'gaussian-light',patch:{denoise:true,denoiseMode:'gaussian',denoiseStrength:.08}},
 {id:'gaussian-medium',patch:{denoise:true,denoiseMode:'gaussian',denoiseStrength:.18}},
 {id:'samples',patch:{raySteps:more}},
 {id:'samples-gaussian',patch:{raySteps:more,denoise:true,denoiseMode:'gaussian',denoiseStrength:.08}},
 {id:'reference',patch:{raySteps:160,renderScale:1,denoise:false}},
 ];}
async function fields(c){const out={};for(const key of ['velocityA','dyeA','flameA']){const a=await c.read(c.engine[key]);check(a.every(Number.isFinite),'Non-finite '+key);out[key]=await hash(a);}return out;}
export async function captureJetQuality(c,{seeds=[101,202],backgrounds=['#050508','#d6d6d6']}={}){
 const e=c.engine,clock=e.simulationTime,before=await fields(c),baseline={...c.controls},savedBackground=e.viewportBackgroundColor,savedSeed=e.uRenderFrameIndex.value,floorVisible=e.floor?.visible,roomVisible=e.studioRoom?.visible,records=[];
 const native=e.getNativeTexture(e.dyeA),size=[native.width,native.height,native.depthOrArrayLayers],scratch=[];let backup,blank,backed=false;
 const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);
 const copy=async(from,to)=>{const enc=c.runtime.device.createCommandEncoder();enc.copyTextureToTexture({texture:from},{texture:to},size);c.runtime.device.queue.submit([enc.finish()]);await c.runtime.device.queue.onSubmittedWorkDone();};
 const apply=patch=>{const controls={...baseline,...patch};e.applyControls(controls,true);for(const k of ['raySteps','renderScale','denoise','denoiseMode','denoiseStrength'])if(k in patch)check(e.controlsSnapshot[k]===patch[k],'Candidate clamped '+k);return controls;};
 const frame=async seed=>{let png,frameId,calls;e.uRenderFrameIndex.value=seed;await driver.render(()=>{frameId=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(calls>=3,'Cached frame');return {png,frameId,renderCalls:calls};};
 try{await driver.freeze();if(e.floor)e.floor.visible=false;if(e.studioRoom)e.studioRoom.visible=false;
  backup=c.runtime.device.createTexture({label:'jet-quality-held-dye',size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});scratch.push(backup);blank=c.runtime.device.createTexture({label:'jet-quality-zero-dye',size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST});scratch.push(blank);await copy(native,backup);backed=true;
  for(const background of backgrounds){e.setViewportBackgroundColor(background);for(const v of qualityVariants(c)){const controls=apply(v.patch);for(const seed of seeds)records.push({background,mode:v.id,controls,seed,...await frame(seed)});records.push({background,mode:v.id,controls,seed:seeds[0],repeat:true,...await frame(seeds[0])});}
   apply({});records.push({background,mode:'rollback',seed:seeds[0],...await frame(seeds[0])});await copy(blank,native);try{records.push({background,mode:'empty',seed:seeds[0],...await frame(seeds[0])});}finally{await copy(backup,native);}
  }
 }finally{try{if(backed)await copy(backup,native);}finally{for(const t of scratch)t.destroy();e.applyControls(baseline,true);e.setViewportBackgroundColor(savedBackground);e.uRenderFrameIndex.value=savedSeed;if(e.floor)e.floor.visible=floorVisible;if(e.studioRoom)e.studioRoom.visible=roomVisible;await driver.release();}}
 const after=await fields(c);check(JSON.stringify(before)===JSON.stringify(after),'Fields mutated');check(e.simulationTime===clock,'Clock advanced');check(c.errors.length===0,c.errors.join(';'));return {method:'jet-steps-spatial-filter-held-fields-v1',quality:c.quality,grid:c.grid,steps:Math.round(clock*120),simulationTime:clock,baselineControls:baseline,activeComposite:e.volumeMaterial.flameCompositeMode,domainBoundsWired:Boolean(e.volumeMaterial.flameBoundsMinNode&&e.volumeMaterial.flameBoundsMaxNode),camera:e.getCameraPose(),fieldHashesBefore:before,fieldHashesAfter:after,loopRestored:e.renderer.getAnimationLoop()===null,controlsRestored:JSON.stringify(e.controlsSnapshot)===JSON.stringify(baseline),scratch:{allocated:scratch.length,destroyed:scratch.length,bytes:2*size.reduce((a,b)=>a*b,1)*8},records,errors:[...c.errors]};
}
export async function costJetQuality(c,{ids=['current','bilateral-light','gaussian-light','gaussian-medium','samples','samples-gaussian']}={}){
 const e=c.engine,variants=qualityVariants(c),baseline={...c.controls};let sourceControls;const preparationFrames=[];
 try{const result=await benchmarkRenderModes(c,{method:'jet-steps-filter-prewarmed-fixed-substeps-whole-frame-cost-v2',modes:ids,rounds:3,framesPerWindow:30,warmupFrames:8,maxFramesPerSegment:30,
 async prepare(mode){await prepareJetQuality(c);sourceControls={...c.controls};await advanceSourceLook(c,360);const v=variants.find(v=>v.id===mode);check(v,'Unknown candidate');Object.assign(c.controls,sourceControls,v.patch);e.applyControls(c.controls,true);
  // Prewarm the freshly rebuilt graph before queue markers. No simulated time advances here.
  const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost),frames=[];await driver.freeze();try{for(let i=0;i<8;i++)await driver.render(()=>{const start=e.renderer.info.render.calls;e.renderPipeline.render();const calls=e.renderer.info.render.calls-start;check(calls>=3,'Cached prewarm frame');frames.push({frameId:e.renderer.info.frame,renderCalls:calls});});await c.runtime.device.queue.onSubmittedWorkDone();await e.renderer.resolveTimestampsAsync('render');}finally{await driver.release();}preparationFrames.push({mode,simulationTime:e.simulationTime,frames});
 },configure(mode){const v=variants.find(v=>v.id===mode);for(const [k,value]of Object.entries(v.patch))check(c.controls[k]===value,'Prepared variant mismatch '+k);},
 beforeFrame(){for(let i=0;i<2;i++){const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);}e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;},
 async afterWindow(){return {simulationTime:e.simulationTime,controls:{...c.controls},fieldHashes:await fields(c),errors:[...c.errors]};}});check(c.errors.length===0,c.errors.join(';'));return {...result,quality:c.quality,grid:c.grid,preparationFrames,errors:[...c.errors],scope:'Prewarmed graph per window, complete volume frame, two fixed substeps, same-queue timestamps including submission gaps; reference excluded from cost; no app FPS/SLA'};
 }finally{Object.assign(c.controls,baseline);e.applyControls(baseline,true);}
}
