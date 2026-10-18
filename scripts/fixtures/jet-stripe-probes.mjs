import { Fn, instanceIndex, instancedArray, texture3D, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';
const check=(v,m)=>{if(!v)throw Error(m);};
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
async function payload(values){
  const bytes=new Uint8Array(values.buffer,values.byteOffset,values.byteLength),compressed=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let text='';for(let i=0;i<compressed.length;i+=32768)text+=String.fromCharCode(...compressed.subarray(i,i+32768));
  return {format:'little-endian-float32-gzip-v1',values:values.length,uncompressedBytes:bytes.length,sha256:await hash(bytes),gzipBase64:btoa(text)};
}
export async function diagnoseJetStripes(c){
  const e=c.engine;await advanceSourceLook(c,Math.round(360-e.simulationTime*120));
  e.setFlameRenderOptions({enabled:true,opacity:.9,brightness:4,reconstruction:'linear',depthMode:'historical'});
  const clock=e.simulationTime,camera=e.getCameraPose(),before=await temperatureFieldHashes(c),controls={...c.controls},seed=e.uRenderFrameIndex.value;
  const m=e.volumeMaterial,volume=m.flameSampleNode,optics=m.flameOpticalNode,emission=m.scatteringEmissiveNode,scattering=m.scatteringNode;
  const key=m.customProgramCacheKey,ownKey=Object.hasOwn(m,'customProgramCacheKey'),zero=Fn(()=>vec3(0));
  check(e.uFlameOpticalActive.value===1&&e.controlsSnapshot.emissionReconstruction===false,'Required original optical path absent');
  const film=({positionRay,volumeSample})=>emission({positionRay,volumeSample,flameOpticalSample:vec2(1,0)});
  const lifeGain=uniform(4),densityGain=uniform(1);
  const gas=Fn(({positionRay,volumeSample,flameOpticalSample})=>emission({positionRay,volumeSample,flameOpticalSample}).sub(film({positionRay,volumeSample}))),filmNode=Fn(film),lifeNode=Fn(({flameOpticalSample})=>vec3(flameOpticalSample.y).mul(lifeGain)),densityNode=Fn(({volumeSample})=>vec3(volumeSample.x).mul(densityGain));
  const restore=()=>{m.scatteringEmissiveNode=emission;m.scatteringNode=scattering;if(ownKey)m.customProgramCacheKey=key;else delete m.customProgramCacheKey;m.needsUpdate=true;};
  const configure=mode=>{restore();if(mode==='original'||mode==='return')return;
    m.scatteringNode=mode==='scatter-only'?scattering:zero;
    m.scatteringEmissiveNode=mode==='emission-only'?emission:mode==='gas-only'?gas:mode==='film-only'?filmNode:mode==='life-only'?lifeNode:mode==='density-only'?densityNode:zero;
    m.customProgramCacheKey=function(){return key.call(this)+':validation-stripe-contribution:'+mode;};m.needsUpdate=true;};
  const fields=[],rawFields={};
  for(const name of ['dyeA','flameA','velocityA']){const values=await c.read(e[name]);check(values.every(Number.isFinite),'Nonfinite '+name);rawFields[name]=values;fields.push({name,components:name==='flameA'?1:4,grid:[...c.grid],data:await payload(values)});}
  const planeMass=[];for(let z=0;z<c.grid[2];z++){let sum=0;for(let i=0;i<c.grid[0]*c.grid[1];i++)sum+=Math.max(0,rawFields.flameA[z*c.grid[0]*c.grid[1]+i]);planeMass.push(sum);}
  const peak=planeMass.indexOf(Math.max(...planeMass)),centre=Math.max(2,Math.min(c.grid[2]-3,peak)),sliceIndices=[centre-2,centre,centre+2];
  const slices=[];let disposedPasses=0,destroyedAttributes=0,gasLuminance=0,opticalSum=0,densitySum=0;
  const channels=['coordinates','raw-dye','medium','optical','full-emission','film-emission','gas-emission'];
  for(const z of sliceIndices){
    const count=c.grid[0]*c.grid[1],output=instancedArray(count*channels.length,'vec4');
    const pass=Fn(()=>{
      const coord=vec3(instanceIndex.mod(c.grid[0]),instanceIndex.div(c.grid[0]),z),uvw=e.coordToUVW(coord);
      const world=uvw.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter),sample=volume({positionRay:world}).toVar(),optical=optics({positionRay:world}).toVar();
      const args={positionRay:world,volumeSample:sample,flameOpticalSample:optical},full=emission(args).toVar(),fuel=film(args).toVar();
      const values=[vec4(uvw,1),texture3D(e.dyeA).sample(uvw).level(0),sample,vec4(optical,0,1),vec4(full,1),vec4(fuel,1),vec4(full.sub(fuel),1)];
      values.forEach((value,i)=>{output.element(instanceIndex.mul(channels.length).add(i)).assign(value);});
    })().compute(count).setName('validation/jet-stripe-slice-'+z);
    pass.addEventListener('dispose',()=>disposedPasses++);
    try{const shots=[];for(let i=0;i<2;i++){await c.compute(pass);const values=new Float32Array(await e.renderer.getArrayBufferAsync(output.value));check(values.length===count*channels.length*4&&values.every(Number.isFinite),'Invalid slice buffer');shots.push(await payload(values));
      if(i===0)for(let p=0;p<count;p++){const q=p*28;gasLuminance+=.2126*values[q+24]+.7152*values[q+25]+.0722*values[q+26];opticalSum+=values[q+13];densitySum+=values[q+8];}}
      slices.push({z,width:c.grid[0],height:c.grid[1],channels,shots});
    }finally{pass.dispose();e.renderer.backend.destroyAttribute(output.value);destroyedAttributes++;}
  }
  check(gasLuminance>0&&opticalSum>0&&densitySum>0,'Cannot match diagnostic luminance');lifeGain.value=gasLuminance/opticalSum;densityGain.value=gasLuminance/densitySum;
  const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost),records=[];await driver.freeze();
  try{
    for(const budget of [40,128])for(const mode of ['original','emission-only','gas-only','film-only','scatter-only','life-only','density-only','return']){
      c.controls={...c.controls,raySteps:budget};e.applyControls(c.controls,false);configure(mode);const shots=[];
      for(let i=0;i<2;i++){let png,frame,calls;await driver.render(()=>{e.uRenderFrameIndex.value=202;frame=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();calls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});
        await c.runtime.device.queue.onSubmittedWorkDone();check(calls>=3,'Stale contribution frame');shots.push({png,frame,calls});}
      records.push({budget,mode,requestedSteps:c.controls.raySteps,effectiveSteps:e.lastEffectiveRaySteps,materialSteps:m.steps,shots,
        targets:{scene:[e.scenePass.renderTarget.width,e.scenePass.renderTarget.height],volume:[e.volumePass.renderTarget.width,e.volumePass.renderTarget.height]}});
    }
  }finally{restore();c.controls=controls;e.applyControls(c.controls,false);e.uRenderFrameIndex.value=seed;await driver.release();}
  const after=await temperatureFieldHashes(c);check(JSON.stringify(before)===JSON.stringify(after)&&e.simulationTime===clock&&JSON.stringify(e.getCameraPose())===JSON.stringify(camera),'Diagnostic changed held state');check(c.errors.length===0,c.errors.join(';'));
  return {clock,camera,grid:[...c.grid],world:{center:e.uVolumeCenter.value.toArray(),size:e.uVolumeWorldSize.value.toArray()},sliceSelection:{method:'three-planes-around-life-mass-peak-v1',peak,centre,indices:sliceIndices,planeMass},diagnosticGain:{method:'selected-slice-emission-luminance-matching-v1',gasLuminance,opticalSum,densitySum,lifeGain:lifeGain.value,densityGain:densityGain.value,screenLuminanceMatched:false},fields,slices,records,fieldHashesBefore:before,fieldHashesAfter:after,
    cleanup:{disposedPasses,destroyedAttributes},status:{emissionRestored:m.scatteringEmissiveNode===emission,scatteringRestored:m.scatteringNode===scattering,volumePreserved:m.flameSampleNode===volume,opticsPreserved:m.flameOpticalNode===optics,keyRestored:ownKey?m.customProgramCacheKey===key:!Object.hasOwn(m,'customProgramCacheKey')},errors:[...c.errors],
    scope:{explicitReadbackPhases:true,physicalQualification:false,contributionViewsAreDiagnostics:true,scenePerRayWorkObserved:false}};
}
