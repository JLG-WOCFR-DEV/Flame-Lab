import { Fn, instanceIndex, instancedArray, texture3D, vec3, vec4 } from 'three/tsl';
import { createBoundedWarpSampler } from './BoundedWarpSampler.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
async function payload(values){const bytes=new Uint8Array(values.buffer,values.byteOffset,values.byteLength),compressed=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');let text='';for(let i=0;i<compressed.length;i+=32768)text+=String.fromCharCode(...compressed.subarray(i,i+32768));
 return{format:'little-endian-float32-gzip-v1',values:values.length,uncompressedBytes:bytes.length,sha256:hash,gzipBase64:btoa(text)};}
export async function captureBoundedWarp(c){
 const e=c.engine;await advanceSourceLook(c,Math.round(360-e.simulationTime*120));e.setFlameRenderOptions({enabled:true,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
 const controls={...c.controls},clock=e.simulationTime,camera=e.getCameraPose(),before=await temperatureFieldHashes(c),seed=e.uRenderFrameIndex.value,m=e.volumeMaterial,original=m.flameSampleNode;
 const optics=m.flameOpticalNode,emission=m.scatteringEmissiveNode,scattering=m.scatteringNode,key=m.customProgramCacheKey,ownKey=Object.hasOwn(m,'customProgramCacheKey');
 const modes=['original','mirror','limit1','limit2','limit4','bypass','return'],variants={};
 for(const[mode,limit]of[['mirror',null],['limit1',1],['limit2',2],['limit4',4],['bypass',0]])variants[mode]=createBoundedWarpSampler(e,c.grid,limit);
 const restore=()=>{m.flameSampleNode=original;if(ownKey)m.customProgramCacheKey=key;else delete m.customProgramCacheKey;m.needsUpdate=true;};
 const configure=mode=>{restore();if(mode==='original'||mode==='return')return;m.flameSampleNode=variants[mode].sample;m.customProgramCacheKey=function(){return key.call(this)+':validation-bounded-warp:'+mode;};m.needsUpdate=true;};
 const channels=['original','mirror','limit1','limit2','limit4','bypass','optical','voxel-uvw','mirror-position','limit1-position','limit2-position','limit4-position','bypass-position','velocity-gate','base-uvw'];
 const slices=[];let disposedPasses=0,destroyedAttributes=0;
 for(const z of [76,78,80]){
  const count=c.grid[0]*c.grid[1],output=instancedArray(count*channels.length,'vec4');
  const pass=Fn(()=>{
   const coord=vec3(instanceIndex.mod(c.grid[0]),instanceIndex.div(c.grid[0]),z),uvw=e.coordToUVW(coord),world=uvw.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
   const base=world.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).clamp(0,1),raw=e.dyeReadNode.sample(base).level(0),coarse=e.coarseDensityNode?e.coarseDensityNode.sample(base).level(0):vec4(1);
   const gate=coarse.r.add(coarse.g).add(coarse.b).greaterThan(e.uCoarseEmptyThreshold).and(raw.r.greaterThan(e.uEmptySpaceDensityDetail));
   const values=[original({positionRay:world}),...['mirror','limit1','limit2','limit4','bypass'].map(mode=>variants[mode].sample({positionRay:world})),vec4(optics({positionRay:world}),0,1),vec4(uvw,1),
    ...['mirror','limit1','limit2','limit4','bypass'].map(mode=>vec4(variants[mode].coordinates({positionRay:world}),1)),vec4(texture3D(e.velocityA,base,0).xyz,gate.select(1,0)),vec4(base,1)];
   values.forEach((value,i)=>{output.element(instanceIndex.mul(channels.length).add(i)).assign(value);});
  })().compute(count).setName('validation/bounded-warp-plane-'+z);pass.addEventListener('dispose',()=>disposedPasses++);
  try{const shots=[];for(let i=0;i<2;i++){await c.compute(pass);const values=new Float32Array(await e.renderer.getArrayBufferAsync(output.value));check(values.length===count*channels.length*4&&values.every(Number.isFinite),'Invalid bounded probe buffer');shots.push(await payload(values));}slices.push({z,width:c.grid[0],height:c.grid[1],channels,shots});}
  finally{pass.dispose();e.renderer.backend.destroyAttribute(output.value);destroyedAttributes++;}
 }
 const records=[],driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);await driver.freeze();
 try{for(const budget of [40,128])for(const mode of modes){c.controls={...c.controls,raySteps:budget};e.applyControls(c.controls,false);configure(mode);const shots=[];
   for(let i=0;i<2;i++){let png,frame,calls;await driver.render(()=>{e.uRenderFrameIndex.value=202;frame=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(calls>=3,'Stale bounded warp frame');shots.push({png,frame,calls});}
   records.push({mode,budget,shots,requestedSteps:c.controls.raySteps,effectiveSteps:e.lastEffectiveRaySteps,materialSteps:m.steps,
    targets:{scene:[e.scenePass.renderTarget.width,e.scenePass.renderTarget.height],volume:[e.volumePass.renderTarget.width,e.volumePass.renderTarget.height]}});
  }}finally{restore();c.controls=controls;e.applyControls(c.controls,false);e.uRenderFrameIndex.value=seed;await driver.release();}
 const after=await temperatureFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after)&&e.simulationTime===clock&&JSON.stringify(e.getCameraPose())===JSON.stringify(camera),'Held state changed');check(c.errors.length===0,c.errors.join(';'));
 return{clock,camera,grid:[...c.grid],world:{center:e.uVolumeCenter.value.toArray(),size:e.uVolumeWorldSize.value.toArray()},slices,records,fieldHashesBefore:before,fieldHashesAfter:after,
  cleanup:{disposedPasses,destroyedAttributes},status:{samplerRestored:m.flameSampleNode===original,opticsPreserved:m.flameOpticalNode===optics,emissionPreserved:m.scatteringEmissiveNode===emission,scatteringPreserved:m.scatteringNode===scattering,keyRestored:ownKey?m.customProgramCacheKey===key:!Object.hasOwn(m,'customProgramCacheKey')},errors:[...c.errors],
  scope:{explicitProbePhasesOnly:true,worldVelocityWarpOnly:true,physicalQualification:false,performanceQualified:false,scenePerRayWorkObserved:false}};
}
