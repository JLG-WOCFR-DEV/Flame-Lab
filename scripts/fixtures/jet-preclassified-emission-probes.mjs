// Explicit experiment: reconstruct world-space emitted RGB, preserving the
// current law at grid centres. This is not ray-segment preintegration.
import * as THREE from 'three/webgpu';
import {Fn,If,float,instanceIndex,instancedArray,mix,texture3D,textureStore,vec2,vec3,vec4} from 'three/tsl';
import {FrozenRendererFrames} from '/src/volume/frozenRendererFrames.ts';
import {float32ToFloat16Bits,float16BitsToFloat32} from '/src/volume/fieldMigration.ts';
import {sampleQuadraticFiltered8,temperatureFieldHashes as emissionFieldHashes,
  prepareTemperatureJet as prepareEmissionJet,advanceTemperatureJet as advanceEmissionJet}
  from './jet-temperature-reconstruction-probes.mjs';
import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
const check=(value,message)=>{if(!value)throw new Error(message);};
const hash=async values=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',values))].map(v=>v.toString(16).padStart(2,'0')).join('');
export const emissionModes=['current','preclassified-linear','preclassified-quadratic','preclassified-half'];

function createEmissionField(c){
  const e=c.engine,material=e.volumeMaterial,originalSample=material.flameSampleNode,originalEmission=material.scatteringEmissiveNode;
  check(e.uFlameOpticalActive.value===0,'This experiment requires historical emission, optical mode off');
  const texture=new THREE.Storage3DTexture(...c.grid);
  texture.name='validation/jet-preclassified-emission';texture.format=THREE.RGBAFormat;texture.type=THREE.HalfFloatType;
  texture.minFilter=THREE.LinearFilter;texture.magFilter=THREE.LinearFilter;
  texture.wrapS=texture.wrapT=texture.wrapR=THREE.ClampToEdgeWrapping;texture.generateMipmaps=false;
  let disposed=false,disposeEvents=0,dispatches=0;
  texture.addEventListener('dispose',()=>disposeEvents++);
  const sample=texture3D(texture);
  const direct=world=>originalEmission({positionRay:world,volumeSample:originalSample({positionRay:world}),flameOpticalSample:vec2(1,0)});
  const pass=Fn(()=>{
    const coord=e.getVoxelCoord(instanceIndex),uvw=e.coordToUVW(coord);
    const world=uvw.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
    // Preserve the signed RGB law; observed half-float range is checked during
    // explicit readback. Do not silently clamp overflows or negative colours.
    textureStore(texture,coord,vec4(direct(world),0)).toWriteOnly();
  })().compute(c.n).setName('validation/jet-preclassified-emission-grid');
  return {texture,sample,pass,direct,originalSample,originalEmission,
    bytes:c.n*8,get dispatches(){return dispatches;},get disposed(){return disposed;},get disposeEvents(){return disposeEvents;},
    async build(){check(!disposed,'Emission field disposed');check(e.volumeMaterial===material,'Material replaced');check(e.uFlameOpticalActive.value===0,'Optical mode changed');await c.compute(pass);dispatches++;},
    update(){check(!disposed,'Emission field disposed');e.renderer.compute(pass);dispatches++;},
    async stats(){const values=await c.read(texture);check(values.every(Number.isFinite),'Non-finite emission field');let min=Infinity,max=-Infinity,nonzero=0,alphaZero=true;for(let i=0;i<values.length;i+=4){for(let k=0;k<3;k++){min=Math.min(min,values[i+k]);max=Math.max(max,values[i+k]);if(values[i+k]!==0)nonzero++;}alphaZero&&=values[i+3]===0;}return {sha256:await hash(values),min,max,nonzero,alphaZero};},
    dispose(){if(disposed)return;disposed=true;texture.dispose();}};
}

function variants(c,field){
  const e=c.engine,material=e.volumeMaterial,original=field.originalEmission;
  const originalKey=material.customProgramCacheKey,hadOwn=Object.hasOwn(material,'customProgramCacheKey');
  const nodes={current:original};
  // Rebuild a plain parameter object when forwarding a TSL proxy. Forwarding
  // the proxy itself is interpreted as an array by the pinned Fn dispatcher.
  nodes['emission-identity']=Fn(({positionRay,volumeSample,flameOpticalSample})=>original({positionRay,volumeSample,flameOpticalSample}));
  nodes['emission-zero-control']=Fn(()=>vec3(0));
  for(const mode of emissionModes.slice(1))nodes[mode]=Fn(({positionRay,volumeSample,flameOpticalSample})=>{
    const result=vec3(0).toVar();
    If(volumeSample.x.add(volumeSample.y).add(volumeSample.w).greaterThan(e.uEmptySpaceDensityEmissive),()=>{
      // The grid already evaluates velocity warp at world-space centres;
      // sample it in world coordinates, without applying the warp twice.
      const uvw=positionRay.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).clamp(0,1);
      const rgb=mode==='preclassified-quadratic'?sampleQuadraticFiltered8(field.sample,c.grid,uvw).rgb:field.sample.sample(uvw).level(0).rgb;
      result.assign(mode==='preclassified-half'?mix(original({positionRay,volumeSample,flameOpticalSample}),rgb,float(.5)):rgb);
    });return result;
  });
  const restore=()=>{material.scatteringEmissiveNode=original;if(hadOwn)material.customProgramCacheKey=originalKey;else delete material.customProgramCacheKey;material.needsUpdate=true;};
  return {original,configure(mode){check(e.volumeMaterial===material,'Material replaced');check(nodes[mode],'Unknown emission mode');if(mode==='current'){restore();return;}material.scatteringEmissiveNode=nodes[mode];material.customProgramCacheKey=function(){return originalKey.call(this)+':jet-preclassified-study:'+mode;};material.needsUpdate=true;},restore};
}

export async function preclassifiedEmissionProbes(c){
  const e=c.engine;check(typeof e.renderer.getArrayBufferAsync==='function'&&typeof e.renderer.backend.destroyAttribute==='function','Pinned buffer read/disposal API unavailable');
  const threshold=e.uCoarseEmptyThreshold.value,controls={...c.controls},field=createEmissionField(c),cases=[];
  const coords=[[0,0,0],c.grid.map(n=>n-1),c.grid.map(n=>Math.floor(n/2))];
  for(let i=1;i<=29;i++)coords.push(c.grid.map((n,a)=>(i*[7,11,13][a])%n));
  const output=instancedArray(coords.length*2,'vec4');
  try{
    Object.assign(c.controls,{fireIntensity:26,fireHue:0,paused:true});e.applyControls(c.controls,false);e.uCoarseEmptyThreshold.value=-1;
    c.seed(e.velocityA,[0,0,0,0]);
    const probe=Fn(()=>{
      const coord=vec3(0).toVar();coords.forEach((p,i)=>If(instanceIndex.equal(i),()=>coord.assign(vec3(...p))));
      const uvw=coord.add(.5).div(vec3(...c.grid)),world=uvw.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
      output.element(instanceIndex.mul(2)).assign(vec4(field.direct(world),0));
      output.element(instanceIndex.mul(2).add(1)).assign(field.sample.sample(uvw).level(0));
    })().compute(coords.length).setName('validation/jet-preclassified-centres');
    for(const pattern of ['cold','constant-hot','alternating']){
      c.seed(e.dyeA,(x,y,z)=>[.3,pattern==='cold'?0:pattern==='constant-hot'?4:(x+y+z)%2?10:.5,.25,0]);
      await field.build();await c.compute(probe);
      const values=new Float32Array(await e.renderer.getArrayBufferAsync(output.value));
      const stats=await field.stats();check(stats.alphaZero,'Emission alpha not zero');
      const records=coords.map((coord,i)=>{
        const direct=Array.from(values.slice(i*8,i*8+3)),filtered=Array.from(values.slice(i*8+4,i*8+7));
        const quantized=direct.map(v=>float16BitsToFloat32(float32ToFloat16Bits(v)));
        const errors=filtered.map((v,k)=>Math.abs(v-quantized[k])),limits=quantized.map(v=>.002+Math.abs(v)*.0025);
        check([...direct,...filtered].every(Number.isFinite)&&errors.every((v,k)=>v<=limits[k]),pattern+' preclassified centre mismatch');
        return {coord,direct,quantized,filtered,errors,limits};
      });
      check(pattern==='cold'?stats.nonzero===0:stats.nonzero>100,'Vacuous emission probe');cases.push({pattern,stats,records});
    }
  }finally{field.dispose();e.renderer.backend.destroyAttribute(output.value);e.uCoarseEmptyThreshold.value=threshold;Object.assign(c.controls,controls);e.applyControls(c.controls,false);}
  check(c.errors.length===0,c.errors.join(';'));
  return {method:'preclassified-emission-original-gpu-law-half-centre-probe-v1',grid:c.grid,cases,forcedCoarseThreshold:-1,independentCpuEmissionOracle:false,owned:{textureDisposeEvents:field.disposeEvents,bufferDestroyed:true},errors:[...c.errors]};
}

export async function capturePreclassifiedEmission(c,{seeds=[101,202,303,404],backgrounds=['#050508','#d6d6d6']}={}){
  const e=c.engine,clock=e.simulationTime,before=await emissionFieldHashes(c),field=createEmissionField(c),v=variants(c,field);
  const saved={background:e.viewportBackgroundColor,seed:e.uRenderFrameIndex.value,floor:e.floor?.visible,room:e.studioRoom?.visible};
  const native=e.getNativeTexture(e.dyeA),size=[native.width,native.height,native.depthOrArrayLayers];
  const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost),scratch=[],records=[];let backup,blank,backed=false,stats;
  const copy=async(from,to)=>{const encoder=c.runtime.device.createCommandEncoder();encoder.copyTextureToTexture({texture:from},{texture:to},size);c.runtime.device.queue.submit([encoder.finish()]);await c.runtime.device.queue.onSubmittedWorkDone();};
  const frame=async seed=>{let png,frameId,renderCalls;e.uRenderFrameIndex.value=seed;await driver.render(()=>{frameId=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();renderCalls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(renderCalls>=3,'Cached volume frame');return {png,frameId,renderCalls};};
  try{
    await driver.freeze();if(e.floor)e.floor.visible=false;if(e.studioRoom)e.studioRoom.visible=false;await field.build();stats=await field.stats();check(stats.nonzero>100&&stats.alphaZero,'Invalid emission field');
    for(const label of ['held','zero'])scratch.push(c.runtime.device.createTexture({label:'jet-preclassified-'+label,size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST}));
    [backup,blank]=scratch;await copy(native,backup);backed=true;
    for(const background of backgrounds){e.setViewportBackgroundColor(background);
      for(const mode of emissionModes){v.configure(mode);for(const seed of seeds)records.push({background,mode,seed,...await frame(seed)});records.push({background,mode,seed:seeds[0],repeat:true,...await frame(seeds[0])});}
      v.configure('emission-identity');for(const seed of seeds)records.push({background,mode:'emission-identity',seed,...await frame(seed)});
      v.configure('emission-zero-control');records.push({background,mode:'emission-zero-control',seed:seeds[0],...await frame(seeds[0])});
      v.restore();records.push({background,mode:'current',seed:seeds[0],rollback:true,...await frame(seeds[0])});
      await copy(blank,native);try{records.push({background,mode:'empty',seed:seeds[0],...await frame(seeds[0])});}finally{await copy(backup,native);}
    }
  }finally{try{if(backed)await copy(backup,native);}finally{for(const t of scratch)t.destroy();v.restore();field.dispose();e.setViewportBackgroundColor(saved.background);if(e.floor)e.floor.visible=saved.floor;if(e.studioRoom)e.studioRoom.visible=saved.room;e.uRenderFrameIndex.value=saved.seed;await driver.release();}}
  const after=await emissionFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after),'Fields mutated');check(e.simulationTime===clock,'Clock advanced');check(c.errors.length===0,c.errors.join(';'));
  return {method:'jet-world-emission-grid-held-fields-v1',quality:c.quality,grid:c.grid,steps:Math.round(clock*120),simulationTime:clock,controls:{...c.controls},fieldHashesBefore:before,fieldHashesAfter:after,originalEmissionRestored:e.volumeMaterial.scatteringEmissiveNode===v.original,loopRestored:e.renderer.getAnimationLoop()===null,scratch:{allocated:scratch.length,destroyed:scratch.length,bytes:2*c.n*8},emissionField:{stats,bytes:field.bytes,disposeEvents:field.disposeEvents,dispatches:field.dispatches},plateMethod:'solid-background-hidden-studio-v1',records,errors:[...c.errors]};
}

export async function costPreclassifiedEmission(c){
  const e=c.engine,field=createEmissionField(c),v=variants(c,field);let selected='current',windowDispatches=0;
  const lifecycle={bytes:field.bytes,frameDispatchesIncludedInQueueSpan:true,disposeEvents:0,disposed:false};
  try{
    const result=await benchmarkRenderModes(c,{method:'jet-preclassified-fixed-substeps-whole-frame-cost-v1',modes:['current-open',...emissionModes.slice(1),'current-close'],rounds:4,framesPerWindow:30,warmupFrames:8,maxFramesPerSegment:30,
      async prepare(){await prepareEmissionJet(c);await advanceEmissionJet(c,360);await field.build();},
      configure(mode){selected=mode.startsWith('current-')?'current':mode;windowDispatches=0;v.configure(selected);},
      beforeFrame(){for(let i=0;i<2;i++){const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);}e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);if(selected!=='current'){field.update();windowDispatches++;}e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;},
      async afterWindow(mode,round){return {mode,round,simulationTime:e.simulationTime,fieldHashes:await emissionFieldHashes(c),emissionFrameDispatches:windowDispatches,emissionStats:selected==='current'?null:await field.stats(),memory:{...e.renderer.info.memory},errors:[...c.errors]};}});
    check(c.errors.length===0,c.errors.join(';'));
    return {...result,quality:c.quality,grid:c.grid,emissionField:lifecycle,errors:[...c.errors],scope:'Chrome development complete frame including two fixed substeps and one emission dispatch per candidate frame; queue spans include submission gaps, no native FPS/SLA'};
  }finally{v.restore();field.dispose();lifecycle.disposeEvents=field.disposeEvents;lifecycle.disposed=field.disposed;}
}

/** Bounded offline snapshots, not a runtime readback loop or an FPS test.
 * Volume reads occur only at the beginning/end of each replay. */
export async function sequencePreclassifiedEmission(c){
  const e=c.engine,field=createEmissionField(c),v=variants(c,field),windows=[];
  const saved={background:e.viewportBackgroundColor,seed:e.uRenderFrameIndex.value,floor:e.floor?.visible,room:e.studioRoom?.visible};
  const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);
  const frame=async seed=>{let png,frameId,renderCalls;e.uRenderFrameIndex.value=seed;await driver.render(()=>{frameId=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();renderCalls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(renderCalls>=3,'Cached sequence snapshot');return {png,frameId,renderCalls};};
  try{
    await driver.freeze();
    for(const mode of [...emissionModes,'current-replay']){
      v.restore();await prepareEmissionJet(c);await advanceEmissionJet(c,360);
      if(e.floor)e.floor.visible=false;if(e.studioRoom)e.studioRoom.visible=false;e.setViewportBackgroundColor('#050508');
      const startHashes=await emissionFieldHashes(c),dispatchStart=field.dispatches;
      await field.build();v.configure(mode==='current-replay'?'current':mode);
      const records=[];
      for(let i=0;i<24;i++){
        if(i>0){await advanceEmissionJet(c,15);if(!mode.startsWith('current'))await field.build();}
        records.push({index:i,steps:Math.round(e.simulationTime*120),simulationTime:e.simulationTime,seed:101+i,...await frame(101+i)});
      }
      records.push({index:23,steps:Math.round(e.simulationTime*120),simulationTime:e.simulationTime,seed:124,repeat:true,...await frame(124)});
      const endHashes=await emissionFieldHashes(c),stats=mode.startsWith('current')?null:await field.stats();
      windows.push({mode,startHashes,endHashes,emissionDispatches:field.dispatches-dispatchStart,emissionStats:stats,records});
    }
  }finally{v.restore();field.dispose();e.setViewportBackgroundColor(saved.background);if(e.floor)e.floor.visible=saved.floor;if(e.studioRoom)e.studioRoom.visible=saved.room;e.uRenderFrameIndex.value=saved.seed;await driver.release();}
  check(c.errors.length===0,c.errors.join(';'));
  return {method:'jet-preclassified-offline-motion-snapshots-v1',quality:c.quality,grid:c.grid,controls:{...c.controls},snapshotsPerSimulatedSecond:8,continuousAnimationFpsQualified:false,volumeReadbackAtReplayBoundariesOnly:true,originalEmissionRestored:e.volumeMaterial.scatteringEmissiveNode===v.original,loopRestored:e.renderer.getAnimationLoop()===null,emissionField:{bytes:field.bytes,disposeEvents:field.disposeEvents},windows,errors:[...c.errors]};
}
export {prepareEmissionJet,advanceEmissionJet};
