// Development-only hypothesis: reconstruct emission temperature, leaving the
// solver, density sample, smoke floor gain, ray jitter and defaults untouched.
import { Fn, If, float, floor, instanceIndex, mix, texture3D, textureStore, vec3, vec4 } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { float32ToFloat16Bits, float16BitsToFloat32 } from '/src/volume/fieldMigration.ts';
import { prepareJetOffset } from './jet-ray-offset-probes.mjs';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { benchmarkRenderModes } from './flame-reconstruction-probes.mjs';

const check = (value, message) => { if (!value) throw new Error(message); };
const hash = async values => [...new Uint8Array(await crypto.subtle.digest('SHA-256', values))]
  .map(value => value.toString(16).padStart(2, '0')).join('');
const half = value => float16BitsToFloat32(float32ToFloat16Bits(value));
export const temperatureModes = ['current', 'quadratic-heat-half', 'quadratic-heat'];

/** Three positive B-spline weights per axis. Pair the first two with one
 * hardware-linear sample; the third uses a texel centre. Their Cartesian
 * product requires eight RGBA16F filtered samples, not 27 scalar loads.
 * Coordinates use the existing quadratic reference's clamped texel positions.
 */
export function sampleQuadraticFiltered8(field, gridValues, uvw) {
  const grid = vec3(...gridValues);
  const p = uvw.mul(grid).sub(.5).clamp(vec3(0), grid.sub(1)).toVar();
  const center = floor(p.add(.5)).toVar(), d = p.sub(center).toVar();
  const w0 = vec3(.5).sub(d).pow(2).mul(.5).toVar();
  const w1 = vec3(.75).sub(d.mul(d)).toVar();
  const w2 = vec3(.5).add(d).pow(2).mul(.5).toVar();
  const paired = w0.add(w1).toVar();
  const positions = [center.sub(1).add(w1.div(paired)).add(.5).div(grid).toVar(),
    center.add(1.5).div(grid).toVar()];
  const weights = [paired, w2];
  const result = vec4(0).toVar();
  for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    result.addAssign(field.sample(vec3(positions[x].x, positions[y].y, positions[z].z)).level(0)
      .mul(weights[x].x).mul(weights[y].y).mul(weights[z].z));
  }
  return result;
}

// Independent double-precision CPU sum of 27 individually clamped texels.
function reference27(pattern, grid, uvw) {
  const p = uvw.map((v, a) => Math.max(0, Math.min(grid[a] - 1, Math.fround(v) * grid[a] - .5)));
  const centers = p.map(v => Math.floor(v + .5));
  const weights = p.map((v, a) => { const d = v - centers[a]; return [.5 * (.5 - d) ** 2, .75 - d * d, .5 * (.5 + d) ** 2]; });
  const result = [0, 0, 0, 0];
  for (let z = 0; z < 3; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    const coordinates = [x, y, z].map((v, a) => Math.max(0, Math.min(grid[a] - 1, centers[a] + v - 1)));
    const values = pattern(...coordinates).map(half), weight = weights[0][x] * weights[1][y] * weights[2][z];
    values.forEach((v, channel) => { result[channel] += v * weight; });
  }
  return result;
}

export async function temperatureReconstructionProbes(c) {
  const uvws = [[0,0,0],[1,1,1],[.5,.5,.5],[-.2,1.3,.31],[.123,.217,.381],[.371,.579,.791]];
  for (let axis = 0; axis < 3; axis++) for (const coordinate of [0, .5 / c.grid[axis], 1 / c.grid[axis], 1 - .5 / c.grid[axis], 1]) {
    const p = [.237,.419,.683]; p[axis] = coordinate; uvws.push(p);
  }
  for (let i = 1; i <= 16; i++) uvws.push([i * .61803398875 % 1, i * .41421356237 % 1, i * .73205080757 % 1]);
  const patterns = {
    constant: () => [.375, 7.25, .125, .625],
    affine: (x,y,z) => [x/c.grid[0], 2+9*y/c.grid[1], z/c.grid[2], (x+y+z)/(c.grid[0]+c.grid[1]+c.grid[2])],
    periodic: (x,y,z) => [((x%3)+2*(y%5)+3*(z%7))/28, ((x%5)+3*(y%7)+2*(z%3))/2, (x+y+z)%4/4, x%2],
    impulse: (x,y,z) => x === Math.floor(c.grid[0]/2) && y === Math.floor(c.grid[1]/2) && z === Math.floor(c.grid[2]/2) ? [1,16,2,4] : [0,0,0,0],
  };
  const records = [];
  for (const [name, pattern] of Object.entries(patterns)) {
    c.seed(c.engine.dyeA, pattern);
    const node = Fn(() => {
      const uvw = vec3(0).toVar();
      uvws.forEach((position, i) => If(instanceIndex.equal(i), () => { uvw.assign(vec3(...position)); }));
      textureStore(c.engine.dyeB, c.engine.getVoxelCoord(instanceIndex),
        sampleQuadraticFiltered8(texture3D(c.engine.dyeA), c.grid, uvw)).toWriteOnly();
    })().compute(uvws.length).setName('validation/jet-temperature-quadratic-filtered-eight');
    await c.compute(node);
    const values = await c.read(c.engine.dyeB);
    uvws.forEach((uvw, i) => {
      const reference = reference27(pattern, c.grid, uvw);
      const gpu = Array.from(values.slice(i*4, i*4+4));
      const errors = gpu.map((value, channel) => Math.abs(value - reference[channel]));
      const limits = reference.map(value => .002 + Math.abs(value) * .0025);
      check(gpu.every(Number.isFinite) && errors.every((error, channel) => error <= limits[channel]), name+' reconstruction reference error');
      records.push({pattern:name,uvw,uploadedUVW:uvw.map(Math.fround),gpu,reference,errors,limits});
    });
  }
  check(c.errors.length === 0, c.errors.join(';'));
  return {method:'rgba16f-quadratic-eight-filtered-vs-27-cpu-v1',grid:c.grid,records,
    filterPrecisionScope:'Observed RGBA16F hardware filtering and output quantization on this adapter; no universal error guarantee.',errors:[...c.errors]};
}

function variants(c) {
  const e = c.engine, material = e.volumeMaterial, original = material.flameSampleNode;
  const originalCacheKey = material.customProgramCacheKey;
  const hadOwnCacheKey = Object.hasOwn(material, 'customProgramCacheKey');
  const nodes = {current:original};
  // An explicit positive control proves the selected shader reaches emission.
  nodes['heat-zero-control'] = Fn(({positionRay}) => {
    const current = original({positionRay}).toVar(); return vec4(current.x, 0, current.z, current.w);
  });
  for (const [name, blend] of [['quadratic-heat-half', .5], ['quadratic-heat', 1]]) {
    nodes[name] = Fn(({positionRay}) => {
      const current = original({positionRay}).toVar();
      const uvw = positionRay.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).toVar();
      const base = uvw.clamp(0,1).toVar(), sampleUVW = base.toVar();
      const heat = current.y.toVar();
      const coarse = e.coarseDensityNode ? e.coarseDensityNode.sample(base).level(0) : vec4(1);
      If(coarse.r.add(coarse.g).add(coarse.b).greaterThan(e.uCoarseEmptyThreshold), () => {
        If(e.dyeReadNode.sample(base).level(0).r.greaterThan(e.uEmptySpaceDensityDetail), () => {
          sampleUVW.assign(uvw.add(texture3D(e.velocityA, uvw, 0).xyz.div(e.uVolumeWorldSize).mul(.15)).clamp(0,1));
        });
        heat.assign(mix(current.y, sampleQuadraticFiltered8(e.dyeReadNode, c.grid, sampleUVW).g, float(blend)));
      });
      return vec4(current.x, heat, current.z, current.w);
    });
  }
  return {material,original,nodes,configure(mode) {
    check(e.volumeMaterial === material, 'Material replaced during reconstruction study');
    check(nodes[mode], 'Unknown temperature reconstruction mode');
    material.flameSampleNode = nodes[mode];
    // Fn-valued properties are not NodeMaterial children in pinned r185.
    // needsUpdate alone reused the original program in the first pilot.
    // Scope this key override to the fixture and restore the inherited method.
    if(mode==='current'){if(hadOwnCacheKey)material.customProgramCacheKey=originalCacheKey;else delete material.customProgramCacheKey;}
    else material.customProgramCacheKey=function(){return originalCacheKey.call(this)+':jet-temperature-study:'+mode;};
    material.needsUpdate = true;
  },restore(){material.flameSampleNode = original;if(hadOwnCacheKey)material.customProgramCacheKey=originalCacheKey;else delete material.customProgramCacheKey;material.needsUpdate = true;}};
}

export async function temperatureFieldHashes(c) {
  const fields = {};
  for (const name of ['velocityA','velocityB','dyeA','dyeB','flameA','flameB','flameSource']) {
    const values = await c.read(c.engine[name]); check(values.every(Number.isFinite), 'Non-finite '+name);
    fields[name] = await hash(values);
  }
  return fields;
}

export async function captureTemperatureReconstruction(c, {seeds=[101,202,303,404],backgrounds=['#050508','#d6d6d6']}={}) {
  const e = c.engine, clock = e.simulationTime, before = await temperatureFieldHashes(c), v = variants(c);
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
    for (const label of ['held','zero']) scratch.push(c.runtime.device.createTexture({label:'jet-temperature-'+label,size,dimension:'3d',format:native.format,usage:GPUTextureUsage.COPY_SRC|GPUTextureUsage.COPY_DST}));
    [backup,blank] = scratch; await copy(native,backup); backed=true;
    for (const background of backgrounds) {
      e.setViewportBackgroundColor(background);
      for (const mode of temperatureModes) {
        v.configure(mode);
        for (const seed of seeds) records.push({background,mode,seed,...await frame(seed)});
        records.push({background,mode,seed:seeds[0],repeat:true,...await frame(seeds[0])});
      }
      v.configure('heat-zero-control'); records.push({background,mode:'heat-zero-control',seed:seeds[0],...await frame(seeds[0])});
      v.restore(); records.push({background,mode:'current',seed:seeds[0],rollback:true,...await frame(seeds[0])});
      await copy(blank,native); try { records.push({background,mode:'empty',seed:seeds[0],...await frame(seeds[0])}); } finally { await copy(backup,native); }
    }
  } finally {
    try { if(backed)await copy(backup,native); } finally { for(const texture of scratch)texture.destroy(); v.restore(); e.setViewportBackgroundColor(saved.background); if(e.floor)e.floor.visible=saved.floor;if(e.studioRoom)e.studioRoom.visible=saved.room;e.uRenderFrameIndex.value=saved.seed;await driver.release(); }
  }
  const after = await temperatureFieldHashes(c); check(JSON.stringify(before)===JSON.stringify(after),'Fields mutated'); check(e.simulationTime===clock,'Clock advanced');check(c.errors.length===0,c.errors.join(';'));
  return {method:'jet-emission-temperature-reconstruction-held-fields-v1',quality:c.quality,grid:c.grid,steps:Math.round(clock*120),simulationTime:clock,controls:{...c.controls},
    fieldHashesBefore:before,fieldHashesAfter:after,originalSampleRestored:e.volumeMaterial.flameSampleNode===v.original,loopRestored:e.renderer.getAnimationLoop()===null,
    scratch:{allocated:scratch.length,destroyed:scratch.length,bytes:2*size.reduce((a,b)=>a*b,1)*8},plateMethod:'solid-background-hidden-studio-v1',records,errors:[...c.errors]};
}

export async function costTemperatureReconstruction(c) {
  const e=c.engine,v=variants(c);
  try {
    // Original shader at both endpoints: memory is compared in the same mode,
    // and paired original windows expose drift around each candidate pair.
    const result = await benchmarkRenderModes(c,{method:'jet-temperature-fixed-substeps-whole-frame-cost-v2',modes:['current-open','quadratic-heat-half','quadratic-heat','current-close'],rounds:4,framesPerWindow:30,warmupFrames:8,maxFramesPerSegment:30,
      async prepare(){await prepareJetOffset(c);await advanceSourceLook(c,360);},configure:mode=>v.configure(mode.startsWith('current-')?'current':mode),
      beforeFrame(){for(let i=0;i<2;i++){const t=e.simulationTime+1/120;e.processEmitterTimeline(c.controls,t);e.simulationTime=t;e.updateTemporalUniforms(t);e.updateCollisionMotionUniforms(1/120);e.encodeSimulationStep(c.controls);}e.updateEmitterLighting(c.controls,1/60);e.updateInteractionParticles(1/60);e.uRenderFrameIndex.value=(e.uRenderFrameIndex.value+1)%65536;},
      async afterWindow(mode,round){return {mode,round,simulationTime:e.simulationTime,fieldHashes:await temperatureFieldHashes(c),memory:{...e.renderer.info.memory},programKey:e.volumeMaterial.customProgramCacheKey(),errors:[...c.errors]};}});
    check(c.errors.length===0,c.errors.join(';'));
    return {...result,quality:c.quality,grid:c.grid,errors:[...c.errors],scope:'Chrome development complete volume frame with two fixed substeps; same-queue span includes submission gaps, no app FPS or native SLA'};
  } finally {v.restore();}
}

export {prepareJetOffset as prepareTemperatureJet, advanceSourceLook as advanceTemperatureJet};
