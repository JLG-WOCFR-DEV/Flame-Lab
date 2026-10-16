import { Fn, instanceIndex, instancedArray, texture3D, vec3, vec4 } from 'three/tsl';
import { createBoundedWarpSampler } from './BoundedWarpSampler.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
async function payload(a){const bytes=new Uint8Array(a.buffer,a.byteOffset,a.byteLength),b=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());let str='';for(let i=0;i<b.length;i+=32768)str+=String.fromCharCode(...b.subarray(i,i+32768));const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');return{format:'little-endian-float32-gzip-v1',values:a.length,uncompressedBytes:bytes.length,sha256:hash,gzipBase64:btoa(str)};}
export async function captureBoundedWarpMatrix(c,target,f1){
 const e=c.engine;await advanceSourceLook(c,Math.round(target*120-e.simulationTime*120));e.setFlameRenderOptions({enabled:f1,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
 const controls={...c.controls},clock=e.simulationTime,camera=e.getCameraPose(),before=await temperatureFieldHashes(c),seed=e.uRenderFrameIndex.value,m=e.volumeMaterial,original=m.flameSampleNode;
 const optics=m.flameOpticalNode,emission=m.scatteringEmissiveNode,scattering=m.scatteringNode,key=m.customProgramCacheKey,ownKey=Object.hasOwn(m,'customProgramCacheKey'),mirror=createBoundedWarpSampler(e,c.grid,null),limited=createBoundedWarpSampler(e,c.grid,4);
 const restore=()=>{m.flameSampleNode=original;if(ownKey)m.customProgramCacheKey=key;else delete m.customProgramCacheKey;m.needsUpdate=true;};
 const configure=mode=>{restore();if(mode==='original'||mode==='return')return;m.flameSampleNode=(mode==='mirror'?mirror:limited).sample;m.customProgramCacheKey=function(){return key.call(this)+':validation-bounded-matrix:'+mode;};m.needsUpdate=true;};
 const selectionField=f1?'flameA':'dyeA',components=f1?1:4,component=f1?0:1,selectionValues=await c.read(e[selectionField]);check(selectionValues.every(Number.isFinite),'Nonfinite selection field');
 const planeSize=c.grid[0]*c.grid[1],mass=[];for(let z=0;z<c.grid[2];z++){let sum=0;for(let i=0;i<planeSize;i++)sum+=Math.max(0,selectionValues[(z*planeSize+i)*components+component]);mass.push(sum);}
 check(Math.max(...mass)>0,'Vacuous selection field');const peak=mass.indexOf(Math.max(...mass)),centre=Math.max(2,Math.min(c.grid[2]-3,peak)),planes=[centre-2,centre,centre+2];
 const selection={field:selectionField,components,component,peak,centre,planes,mass,data:await payload(selectionValues)};
 const channels=['original','mirror','limit4','optical','voxel-uvw','mirror-position','limit4-position','velocity-gate','base-uvw'],nx=Math.ceil(c.grid[0]/2),ny=Math.ceil(c.grid[1]/2),count=nx*ny,slices=[];
 let disposedPasses=0,destroyedAttributes=0;
 for(const z of planes){
  const output=instancedArray(count*9,'vec4'),pass=Fn(()=>{
   const coord=vec3(instanceIndex.mod(nx).mul(2),instanceIndex.div(nx).mul(2),z),uvw=e.coordToUVW(coord),world=uvw.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter),base=world.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).clamp(0,1);
   const raw=e.dyeReadNode.sample(base).level(0),coarse=e.coarseDensityNode?e.coarseDensityNode.sample(base).level(0):vec4(1),gate=coarse.r.add(coarse.g).add(coarse.b).greaterThan(e.uCoarseEmptyThreshold).and(raw.r.greaterThan(e.uEmptySpaceDensityDetail));
   const values=[original({positionRay:world}),mirror.sample({positionRay:world}),limited.sample({positionRay:world}),vec4(optics({positionRay:world}),0,1),vec4(uvw,1),vec4(mirror.coordinates({positionRay:world}),1),vec4(limited.coordinates({positionRay:world}),1),vec4(texture3D(e.velocityA,base,0).xyz,gate.select(1,0)),vec4(base,1)];
   values.forEach((v,i)=>{output.element(instanceIndex.mul(9).add(i)).assign(v);});
  })().compute(count).setName('validation/bounded-matrix-plane-'+z);pass.addEventListener('dispose',()=>disposedPasses++);
  try{const shots=[];for(let i=0;i<2;i++){await c.compute(pass);const values=new Float32Array(await e.renderer.getArrayBufferAsync(output.value));check(values.length===count*36&&values.every(Number.isFinite),'Invalid matrix probe buffer');shots.push(await payload(values));}slices.push({z,width:nx,height:ny,stride:2,channels,shots});}
  finally{pass.dispose();e.renderer.backend.destroyAttribute(output.value);destroyedAttributes++;}
 }
 const records=[],driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);await driver.freeze();
 try{for(const budget of [c.profile.defaultRaySteps,128])for(const mode of ['original','mirror','limit4','return']){
   c.controls={...c.controls,raySteps:budget};e.applyControls(c.controls,false);configure(mode);const shots=[];
   for(let i=0;i<2;i++){let png,frame,calls;await driver.render(()=>{e.uRenderFrameIndex.value=202;frame=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});await c.runtime.device.queue.onSubmittedWorkDone();check(calls>=3,'Stale matrix frame');shots.push({png,frame,calls});}
   records.push({budget,mode,shots,requestedSteps:c.controls.raySteps,effectiveSteps:e.lastEffectiveRaySteps,materialSteps:m.steps,optics:e.getFlameRenderState(),
    targets:{scene:[e.scenePass.renderTarget.width,e.scenePass.renderTarget.height],volume:[e.volumePass.renderTarget.width,e.volumePass.renderTarget.height]}});
  }}finally{restore();c.controls=controls;e.applyControls(c.controls,false);e.uRenderFrameIndex.value=seed;await driver.release();}
 const after=await temperatureFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after)&&e.simulationTime===clock&&JSON.stringify(e.getCameraPose())===JSON.stringify(camera),'Matrix changed held state');check(c.errors.length===0,c.errors.join(';'));
 return{target,clock,camera,grid:[...c.grid],profile:{defaultRaySteps:c.profile.defaultRaySteps,cheapVolumeSampling:c.profile.cheapVolumeSampling},world:{center:e.uVolumeCenter.value.toArray(),size:e.uVolumeWorldSize.value.toArray()},
  selection,slices,records,fieldHashesBefore:before,fieldHashesAfter:after,cleanup:{disposedPasses,destroyedAttributes},status:{samplerRestored:m.flameSampleNode===original,opticsPreserved:m.flameOpticalNode===optics,emissionPreserved:m.scatteringEmissiveNode===emission,scatteringPreserved:m.scatteringNode===scattering,keyRestored:ownKey?m.customProgramCacheKey===key:!Object.hasOwn(m,'customProgramCacheKey')},errors:[...c.errors]};
}
