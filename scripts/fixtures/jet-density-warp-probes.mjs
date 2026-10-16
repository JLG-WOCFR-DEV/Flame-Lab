// Development-only density sampling diagnosis. No runtime setting or solver change.
import {Fn,If,float,max,min,mix,smoothstep,texture3D,vec3,vec4} from 'three/tsl';
import {snoise} from 'three/addons/tsl/math/curlNoise.js';
import {FrozenRendererFrames} from '/src/volume/frozenRendererFrames.ts';
import {FIRE_TEMPERATURE_SOFT_KNEE,SMOKE_COLUMN_GAP_START,SMOKE_COLUMN_GAP_END,
  SMOKE_COLUMN_FLOOR_GAIN,SMOKE_COLUMN_HOT_START,SMOKE_COLUMN_HOT_END,
  SMOKE_COLUMN_INTENSITY_START,SMOKE_COLUMN_INTENSITY_END} from '/src/volume/fireEmissionTransfer.ts';
import {sampleQuadraticFiltered8,temperatureFieldHashes as densityFieldHashes,
  temperatureReconstructionProbes as densityReconstructionProbes,
  prepareTemperatureJet as prepareDensityJet,advanceTemperatureJet as advanceDensityJet}
  from './jet-temperature-reconstruction-probes.mjs';
import {benchmarkRenderModes} from './flame-reconstruction-probes.mjs';
const check=(value,message)=>{if(!value)throw new Error(message);};
export const densityModes=['current','density-no-warp','density-quadratic','density-quadratic-no-warp'];

// Same floor response as the current runtime, evaluated from unchanged heat.
function smokeGain(e,positionRay,temperature){
  const positive=max(temperature,float(0));
  const look=positive.div(positive.add(FIRE_TEMPERATURE_SOFT_KNEE));
  const height=positionRay.y.sub(e.uVolumeCenter.y.sub(e.uVolumeWorldSize.y.mul(.5)));
  const band=smoothstep(SMOKE_COLUMN_GAP_START,SMOKE_COLUMN_GAP_END,height);
  const hot=smoothstep(SMOKE_COLUMN_HOT_START,SMOKE_COLUMN_HOT_END,look);
  const unlit=float(1).sub(smoothstep(SMOKE_COLUMN_INTENSITY_START,SMOKE_COLUMN_INTENSITY_END,e.uFireIntensity));
  return mix(float(1),mix(float(SMOKE_COLUMN_FLOOR_GAIN),float(1),band),hot.mul(unlit));
}
function variants(c){
  const e=c.engine,material=e.volumeMaterial,original=material.flameSampleNode;
  const originalCacheKey=material.customProgramCacheKey,hadOwn=Object.hasOwn(material,'customProgramCacheKey');
  const nodes={current:original};
  nodes['density-zero-control']=Fn(({positionRay})=>{const current=original({positionRay}).toVar();return vec4(0,current.y,current.z,current.w);});
  for(const name of ['density-identity',...densityModes.slice(1)]){
    const noWarp=name.includes('no-warp'),quadratic=name.includes('quadratic');
    nodes[name]=Fn(({positionRay})=>{
      const current=original({positionRay}).toVar();
      const uvw=positionRay.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).toVar();
      const base=uvw.clamp(0,1).toVar(),warped=base.toVar(),density=float(0).toVar();
      const coarse=e.coarseDensityNode?e.coarseDensityNode.sample(base).level(0):vec4(1);
      If(coarse.r.add(coarse.g).add(coarse.b).greaterThan(e.uCoarseEmptyThreshold),()=>{
        const baseSample=e.dyeReadNode.sample(base).level(0);
        density.assign(quadratic?sampleQuadraticFiltered8(e.dyeReadNode,c.grid,base).r:baseSample.r);
        // Use the original linear base density for the original warp predicate.
        If(baseSample.r.greaterThan(e.uEmptySpaceDensityDetail),()=>{
          warped.assign(uvw.add(texture3D(e.velocityA,uvw,0).xyz.div(e.uVolumeWorldSize).mul(.15)).clamp(0,1));
          if(!noWarp)density.assign(quadratic?sampleQuadraticFiltered8(e.dyeReadNode,c.grid,warped).r:e.dyeReadNode.sample(warped).level(0).r);
          if(!c.profile.cheapVolumeSampling){
            const detail=snoise(positionRay.mul(4.2).add(vec3(0,current.z.mul(.55).negate(),0)));
            density.mulAssign(detail.mul(.14).add(.93));
          }
        });
        // Keep the original warped edge fade even for unwarped-density variants.
        const edge=min(warped,vec3(1).sub(warped));
        const walls=min(edge.x,min(edge.z,float(1).sub(warped.y)));
        density.mulAssign(smoothstep(0,e.uVolumeEdgeSoftness,walls));
      });
      const film=current.w.mul(.36).mul(float(1).sub(smoothstep(.7,4,current.y)));
      return vec4(density.mul(smokeGain(e,positionRay,current.y)).add(film),current.y,current.z,current.w);
    });
  }
  function restore(){material.flameSampleNode=original;if(hadOwn)material.customProgramCacheKey=originalCacheKey;else delete material.customProgramCacheKey;material.needsUpdate=true;}
  return {material,original,nodes,configure(mode){
    check(e.volumeMaterial===material,'Material replaced');check(nodes[mode],'Unknown density mode');
    if(mode==='current'){restore();return;}
    material.flameSampleNode=nodes[mode];material.customProgramCacheKey=function(){return originalCacheKey.call(this)+':jet-density-study:'+mode;};material.needsUpdate=true;
  },restore};
}

export async function captureDensityWarp(c, {seeds=[101,202,303,404],backgrounds=['#050508','#d6d6d6']}={}) {
  const e = c.engine, clock = e.simulationTime, before = await densityFieldHashes(c), v = variants(c);
  const saved = {background:e.viewportBackgroundColor,seed:e.uRenderFrameIndex.value,floor:e.floor?.visible,room:e.studioRoom?.visible};
  const native = e.getNativeTexture(e.dyeA), size = [native.width,native.height,native.depthOrArrayLayers];
  const driver = new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost);
  const scratch = [], records = []; let backup, blank, backed = false;
  const copy = async (from,to) => { const encoder = c.runtime.device.createCommandEncoder(); encoder.copyTextureToTexture({texture:from},{texture:to},size); c.runtime.device.queue.submit([encoder.finish()]); await c.runtime.device.queue.onSubmittedWorkDone(); };
  const frame = async seed => {
    let png, frameId, renderCalls; e.uRenderFrameIndex.value = seed;
    await driver.render(()=>{frameId=e.renderer.info.frame;const start=e.renderer.info.render.calls;e.renderPipeline.render();renderCalls=e.renderer.info.render.calls-start;png=e.canvas.toDataURL('image/png').split(',')[1];});
    await c.runtime.device.queue.onSubmittedWorkDone(); check(renderCalls >= 3,'Cached volume frame'); return {png,frameId,renderCalls};
  };
  try {
    await driver.freeze(); if(e.floor)e.floor.visible=false; if(e.studioRoom)e.studioRoom.visible=false;
    for (const label of ['held','zero']) scratch.push(c.runtime.device.createTexture({label:'jet-density-'+label,size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST}));
    [backup,blank] = scratch; await copy(native,backup); backed=true;
    for (const background of backgrounds) {
      e.setViewportBackgroundColor(background);
      for (const mode of densityModes) {
        v.configure(mode);
        for (const seed of seeds) records.push({background,mode,seed,...await frame(seed)});
        records.push({background,mode,seed:seeds[0],repeat:true,...await frame(seeds[0])});
      }
      v.configure('density-identity'); for(const seed of seeds)records.push({background,mode:'density-identity',seed,...await frame(seed)});
      v.configure('density-zero-control'); records.push({background,mode:'density-zero-control',seed:seeds[0],...await frame(seeds[0])});
      v.restore(); records.push({background,mode:'current',seed:seeds[0],rollback:true,...await frame(seeds[0])});
      await copy(blank,native); try { records.push({background,mode:'empty',seed:seeds[0],...await frame(seeds[0])}); } finally { await copy(backup,native); }
    }
  } finally {
    try { if(backed)await copy(backup,native); } finally { for(const texture of scratch)texture.destroy(); v.restore(); e.setViewportBackgroundColor(saved.background); if(e.floor)e.floor.visible=saved.floor;if(e.studioRoom)e.studioRoom.visible=saved.room;e.uRenderFrameIndex.value=saved.seed;await driver.release(); }
  }
  const after = await densityFieldHashes(c); check(JSON.stringify(before)===JSON.stringify(after),'Fields mutated'); check(e.simulationTime===clock,'Clock advanced');check(c.errors.length===0,c.errors.join(';'));
  return {method:'jet-density-warp-held-fields-v1',quality:c.quality,grid:c.grid,steps:Math.round(clock*120),simulationTime:clock,controls:{...c.controls},
    fieldHashesBefore:before,fieldHashesAfter:after,originalSampleRestored:e.volumeMaterial.flameSampleNode===v.original,loopRestored:e.renderer.getAnimationLoop()===null,
    scratch:{allocated:scratch.length,destroyed:scratch.length,bytes:2*size.reduce((a,b)=>a*b,1)*8},plateMethod:'solid-background-hidden-studio-v1',records,errors:[...c.errors]};
}

export async function costDensityWarp(c) {
  const e=c.engine,v=variants(c);
  try {
    // Original shader at both endpoints: memory is compared in the same mode,
    // and paired original windows expose drift around each candidate pair.
    const result = await benchmarkRenderModes(c,{method:'jet-density-fixed-substeps-whole-frame-cost-v2',modes:['current-open',...densityModes.slice(1),'current-close'],rounds:4,framesPerWindow:30,warmupFrames:8,maxFramesPerSegment:30,
      async prepare(){await prepareDensityJet(c);await advanceDensityJet(c,360);},configure:mode=>v.configure(mode.startsWith('current-')?'current':mode),
      beforeFrame(){for(let i=0;i<2;i++){const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);}e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;},
      async afterWindow(mode,round){return {mode,round,simulationTime:e.simulationTime,fieldHashes:await densityFieldHashes(c),memory:{...e.renderer.info.memory},programKey:e.volumeMaterial.customProgramCacheKey(),errors:[...c.errors]};}});
    check(c.errors.length===0,c.errors.join(';'));
    return {...result,quality:c.quality,grid:c.grid,errors:[...c.errors],scope:'Chrome development complete volume frame with two fixed substeps; same-queue span includes submission gaps, no app FPS or native SLA'};
  } finally {v.restore();}
}


export {densityReconstructionProbes,prepareDensityJet,advanceDensityJet};
