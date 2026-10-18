import {float16BitsToFloat32} from '/src/volume/fieldMigration.ts';
import {runCancellableBakeTick} from '/src/volume/bakeCancellation.ts';
import {prepareCalibration} from './flame-calibration-probes.mjs';
import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
import {motionFieldMetrics,densePressureResidual} from '../lib/volume-motion-metrics.mjs';
const STEP=1/120;
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',value))].map(v=>v.toString(16).padStart(2,'0')).join('');
const check=(c,m)=>{if(!c)throw new Error(m)};
function base64(a){const pieces=[];for(let i=0;i<a.length;i+=32768)pieces.push(String.fromCharCode(...a.subarray(i,i+32768)));return btoa(pieces.join(''))}
async function encode(values){const packed=await new Response(new Blob([values]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();return {sha256:await hash(values),floatCount:values.length,decodedBytes:values.byteLength,gzip:base64(new Uint8Array(packed))}}
/** Owned staging per explicit diagnostic phase, never installed in a frame loop. */
async function nativeField(c,texture){const device=c.runtime.device,gpu=c.engine.getNativeTexture(texture),grid=[gpu.width,gpu.height,gpu.depthOrArrayLayers];
 check(grid.every((v,i)=>v===c.grid[i]),'Diagnostic requires the fine grid');check(['rgba16float','r32float'].includes(gpu.format),'Unknown diagnostic texture format');
 const channels=gpu.format==='r32float'?1:4,bpp=channels===1?4:8,bytesPerRow=Math.ceil(grid[0]*bpp/256)*256,size=bytesPerRow*grid[1]*grid[2];
 check(size<=128*1024*1024,'Diagnostic staging budget exceeded');const buffer=device.createBuffer({size,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
 try{const encoder=device.createCommandEncoder();encoder.copyTextureToBuffer({texture:gpu},{buffer,bytesPerRow,rowsPerImage:grid[1]},{width:grid[0],height:grid[1],depthOrArrayLayers:grid[2]});device.queue.submit([encoder.finish()]);await buffer.mapAsync(GPUMapMode.READ);
  const raw=buffer.getMappedRange().slice(0),view=new DataView(raw),values=new Float32Array(grid.reduce((a,b)=>a*b,1)*channels);
  for(let z=0;z<grid[2];z++)for(let y=0;y<grid[1];y++)for(let x=0;x<grid[0];x++){const i=(z*grid[1]+y)*grid[0]+x,o=(z*grid[1]+y)*bytesPerRow+x*bpp;for(let k=0;k<channels;k++)values[i*channels+k]=channels===1?view.getFloat32(o,true):float16BitsToFloat32(view.getUint16(o+k*2,true))}
  return {texture,raw,values,bytesPerRow,grid,format:gpu.format};
 }finally{buffer.destroy()}}
function restoreNative(c,field){c.runtime.device.queue.writeTexture({texture:c.engine.getNativeTexture(field.texture)},field.raw,{bytesPerRow:field.bytesPerRow,rowsPerImage:field.grid[1]},{width:field.grid[0],height:field.grid[1],depthOrArrayLayers:field.grid[2]})}
async function checkpoint(c,name,velocity,dye,extra={}){const a=await nativeField(c,velocity),b=await nativeField(c,dye),metrics=motionFieldMetrics(a.values,b.values,c.grid,c.engine.volumeWorldSize.toArray());check(metrics.invalid===0,'Non-finite diagnostic field');return {name,metrics,velocity:await encode(a.values),dye:await encode(b.values),...extra}}
async function compute(c,nodes){await runCancellableBakeTick(c.engine.renderer,undefined,()=>c.engine.renderer.compute(nodes));await c.runtime.device.queue.onSubmittedWorkDone();}
async function fieldsHash(c){const result={};for(const name of ['velocityA','dyeA','flameA','pressureA'])result[name]=await hash((await nativeField(c,c.engine[name])).values);return result}
export async function prepareMotion(c,kind,confinement=0){const e=c.engine;await prepareCalibration(c,kind,'off');
 Object.assign(c.controls,{vorticityConfinement:confinement,pressureIterations:c.profile.defaultPressureIterations,raySteps:c.profile.defaultRaySteps,renderScale:c.profile.defaultRenderScale,denoise:c.profile.defaultDenoise,bloom:c.profile.defaultBloom,sharpen:c.profile.defaultSharpen,qualityPolicy:'fixed',adaptiveSimulationQuality:false,collisionsEnabled:false,autoRotateEmitter:false});
 e.applyControls({...c.controls},false);e.setFlameOptions({enabled:false});e.setFlameRenderOptions({enabled:false,reconstruction:'linear',depthMode:'historical'});await e.setFlameSceneLightOptions({enabled:false});e.setFlamePostEmissionFusion(false);
 if(e.curlNoiseDirty){await compute(c,[e.computeCurlNoisePass]);e.curlNoiseDirty=false}
 c.motion={kind,step:0,dispatches:0,confinement,emitting:true};c.render=()=>{e.applyControls({...c.controls},false);e.updateEmitterLighting(c.controls,0);e.renderPipeline.render()};
 await c.runtime.device.queue.onSubmittedWorkDone();return {controls:{...c.controls},grid:c.grid,quality:c.quality,camera:e.getCameraPose()};}
function step(c){const e=c.engine,s=c.motion,next=e.simulationTime+STEP;e.processEmitterTimeline(c.controls,next);e.simulationTime=next;e.updateTemporalUniforms(next);e.updateCollisionMotionUniforms(STEP);s.dispatches+=e.encodeSimulationStep(c.controls);s.step++;
 if(s.step===360){c.controls.emissionEnabled=false;e.releaseInteractionSustain();e.applyControls({...c.controls},false);s.emitting=false}}
export async function advanceMotion(c,target){check(c.motion&&target>=c.motion.step&&target<=480,'Invalid motion checkpoint');while(c.motion.step<target){await runCancellableBakeTick(c.engine.renderer,undefined,()=>step(c));if(c.motion.step%24===0){await c.runtime.device.queue.onSubmittedWorkDone();await c.engine.renderer.resolveTimestampsAsync('compute')}}await c.runtime.device.queue.onSubmittedWorkDone();}
export async function captureMotion(c){const record=await checkpoint(c,'trajectory',c.engine.velocityA,c.engine.dyeA,{step:c.motion.step,time:c.engine.simulationTime,dispatches:c.motion.dispatches,confinement:c.motion.confinement,emitting:c.motion.emitting});
 record.png=await new Promise((resolve,reject)=>requestAnimationFrame(()=>{try{c.engine.uRenderFrameIndex.value=20261010%65536;c.render();resolve(c.engine.canvas.toDataURL('image/png').split(',')[1])}catch(e){reject(e)}}));await c.engine.renderer.resolveTimestampsAsync('render');return record}
export async function diagnoseMotion(c){const e=c.engine,fields=['velocityA','velocityB','dyeA','dyeB','pressureA','pressureB','divergence'],saved=[];
 for(const name of fields)saved.push(await nativeField(c,e[name]));
 const uniforms=['uBuoyancy','uWeight','uTurbulence','uVelDamping','uDissipation','uCooling','uVorticityConfinement'],values=uniforms.map(name=>e[name].value),wind=e.emitterWindSlots.map(slot=>slot.activity.value),records=[],pressure=[];
 const before=await fieldsHash(c),originalControls={...c.controls},size=e.volumeWorldSize.toArray();let restored=false;
 try{
  for(const name of uniforms)e[name].value=0;for(const slot of e.emitterWindSlots)slot.activity.value=0;e.uDt.value=STEP;
  records.push(await checkpoint(c,'input',e.velocityA,e.dyeA));await compute(c,[e.advectVelocityPass]);records.push(await checkpoint(c,'transport-and-boundary',e.velocityB,e.dyeA));
  const advected=await nativeField(c,e.velocityB);e.uVorticityConfinement.value=.25;await compute(c,[e.vorticityConfinePass,e.vorticityCommitPass]);records.push(await checkpoint(c,'confinement-isolated',e.velocityB,e.dyeA));restoreNative(c,advected);e.uVorticityConfinement.value=0;
  await compute(c,[e.divergenceRawPass,e.divergenceFinalizePass]);const rhs=await nativeField(c,e.divergence),rhsEncoded=await encode(rhs.values),initialPressure=saved[4];
  for(const budget of [2,4,8,16,32]){
   restoreNative(c,initialPressure);const uploadedInitial=await nativeField(c,e.pressureA),actualRhs=await nativeField(c,e.divergence);const initialPressureSha256=await hash(uploadedInitial.values),rhsSha256=await hash(actualRhs.values);check(initialPressureSha256===await hash(initialPressure.values)&&rhsSha256===rhsEncoded.sha256,'Pressure budget did not start from identical uploaded fields');const passes=Array.from({length:budget},(_,i)=>i%2===0?e.jacobiAB:e.jacobiBA);await compute(c,passes);
   const p=await nativeField(c,e.pressureA);await compute(c,[e.projectPass]);const velocity=await checkpoint(c,'projection-'+budget,e.velocityA,e.dyeA);await compute(c,[e.advectDyePass]);const scalar=await checkpoint(c,'scalar-transport-'+budget,e.velocityA,e.dyeB);
   pressure.push({budget,rhsSha256,initialPressureSha256,pressure:await encode(p.values),residual:densePressureResidual(p.values,rhs.values,c.grid,size),velocity,scalar});
  }
  return {method:'held-input-operator-motion-diagnosis-v1',records,pressure,rhs:rhsEncoded,initialPressure:await encode(initialPressure.values),before,uniformsDisabled:uniforms,windDisabled:true,collisionsEnabled:e.uCollisionsEnabled.value,worldSize:size,grid:c.grid,sourceExcluded:true,preservedBoundary:true,boundaryLift:e.uFloorFilmLift.value,historicalBoundaryRetained:e.uFloorFilmLift.value===0};
 }finally{
  for(const field of saved)restoreNative(c,field);uniforms.forEach((name,i)=>e[name].value=values[i]);e.emitterWindSlots.forEach((slot,i)=>slot.activity.value=wind[i]);Object.assign(c.controls,originalControls);e.applyControls({...c.controls},false);await c.runtime.device.queue.onSubmittedWorkDone();
  const after=await fieldsHash(c);restored=JSON.stringify(before)===JSON.stringify(after);check(restored,'Operator diagnosis did not restore canonical fields');c.motionDiagnosisRestore={restored,before,after,savedFieldCount:saved.length};
 }}
export async function renderMotionStudy(c){const e=c.engine,before=await fieldsHash(c),saved={...c.controls},modes=[['profile',saved.raySteps,saved.renderScale],['double-ray-steps',Math.min(256,saved.raySteps*2),saved.renderScale],['larger-render-target',saved.raySteps,Math.min(1,saved.renderScale*1.5)]],records=[];
 try{for(const [name,raySteps,renderScale]of modes){Object.assign(c.controls,{raySteps,renderScale});const png=await new Promise((resolve,reject)=>requestAnimationFrame(()=>{try{e.uRenderFrameIndex.value=20261010%65536;c.render();resolve(e.canvas.toDataURL('image/png').split(',')[1])}catch(e){reject(e)}}));records.push({name,raySteps,renderScale,png});await e.renderer.resolveTimestampsAsync('render')}}
 finally{Object.assign(c.controls,saved);e.applyControls({...c.controls},false)}const after=await fieldsHash(c);check(JSON.stringify(before)===JSON.stringify(after),'Render study changed fields');return {method:'held-motion-fields-render-budget-study-v1',records,before,after,camera:e.getCameraPose()};}
export async function benchmarkMotion(c,kind){const e=c.engine;let frame=0,dispatches=0;
 const b=await benchmarkRenderModes(c,{method:'paired-vorticity-fixed-substeps-whole-frame-v1',modes:['off','confinement'],configure:()=>{},framesPerWindow:121,maxFramesPerSegment:60,warmupFrames:12,rounds:5,
  prepare:async mode=>{await prepareMotion(c,kind,mode==='confinement'?.25:0);await advanceMotion(c,120);await e.renderer.resolveTimestampsAsync('compute');frame=0;dispatches=0;e.uRenderFrameIndex.value=20261010%65536;},
  beforeFrame:()=>{const old=c.motion.dispatches;step(c);step(c);dispatches+=c.motion.dispatches-old;frame++;e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;},
  afterWindow:async(mode,round)=>{await e.renderer.resolveTimestampsAsync('compute');const v=await nativeField(c,e.velocityA),d=await nativeField(c,e.dyeA);return {mode,round,frames:frame,dispatches,step:c.motion.step,time:e.simulationTime,metrics:motionFieldMetrics(v.values,d.values,c.grid,e.volumeWorldSize.toArray()),fields:{velocity:await hash(v.values),dye:await hash(d.values)},errors:[...c.errors]};},
  lastFrameCapture:()=>e.canvas.toDataURL('image/png').split(',')[1]});
 Object.assign(c.controls,{vorticityConfinement:0});e.applyControls({...c.controls},false);return {...b,kind,quality:c.quality,grid:c.grid,substepsPerFrame:2,dt:STEP,initialSimulationTime:1,finalSimulationTime:1+121/60,normalSimulationIncluded:true,readbacks:'explicit segment/window ends',rollbackConfinement:c.controls.vorticityConfinement===0};}
