import * as THREE from 'three/webgpu';
import { vec4, vec3, float } from 'three/tsl';
import { FlameSolver } from '../../src/core/sim/FlameSolver.ts';
import { FlameVolumeRenderer } from '../../src/core/render/FlameVolumeRenderer.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import { rasterizeSolids } from '../../src/core/sim/solids.ts';
import { getPreset } from '../../src/core/presets.ts';

// C17 sections, but all timestamps retained in GPU buffers until the window ends.
function recorder(device) {
  const queries=Array.from({length:2},()=>device.createQuerySet({type:'timestamp',count:3840}));
  const resolve = device.createBuffer({ size: 600 * 256, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  const read = device.createBuffer({ size: 600 * 256, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  let active = -1, index = 0, records = [], group = 'simulation';
  const original = device.createCommandEncoder.bind(device);
  device.createCommandEncoder = (...args) => {
    const encoder = original(...args);
    for (const method of ['beginComputePass', 'beginRenderPass']) {
      const begin = encoder[method].bind(encoder);
      encoder[method] = (desc = {}) => {
        if (active < 0) return begin(desc);
        if (index + 2 > 12) throw new Error('S1 query budget exceeded');
        const at = index; index += 2;
        records.push({ frame: active, section: method === 'beginRenderPass' ? 'render' : group, label: desc.label ?? '', at: active*32+at });
        return begin({ ...desc, timestampWrites: { querySet: queries[Math.floor(active/320)], beginningOfPassWriteIndex: (active%320)*12+at, endOfPassWriteIndex: (active%320)*12+at+1 } });
      };
    }
    return encoder;
  };
  return {
    frame(f) {
      active=f;if(f>=0)index=0;
    }, group(s) { group = s; },
    async finish(frames) {
      active = -1; await device.queue.onSubmittedWorkDone();const encoder = original();
      for(let f=0;f<frames;f++)encoder.resolveQuerySet(queries[Math.floor(f/320)],(f%320)*12,12,resolve,f*256);
      encoder.copyBufferToBuffer(resolve, 0, read, 0, frames * 256); device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ, 0, frames * 256);
      const ticks = [...new BigUint64Array(read.getMappedRange(0, frames * 256))]; read.unmap();
      const ranges = records.map(r => ({ ...r, startNs: String(ticks[r.at]), endNs: String(ticks[r.at + 1]) }));
      // Union within sections and total, as C17: never sum overlapping encoder ranges.
      const duration = rs => {
        const sorted = rs.map(r => [BigInt(r.startNs), BigInt(r.endNs)]).sort((a,b) => a[0]<b[0]?-1:1);
        let sum = 0n, end = 0n;
        for (const [a,b] of sorted) { if (b<a) throw new Error('Reversed GPU timestamps '+JSON.stringify(rs)); if (b>end) { sum += b-(a>end?a:end); end=b; } }
        return Number(sum)/1e6;
      };
      return { sections: ['simulation','light','render','total'], rowsMs: Array.from({length: frames}, (_,f) => {
        const rs = ranges.filter(r=>r.frame===f); return [...['simulation','light','render'].map(s=>duration(rs.filter(r=>r.section===s))),duration(rs)];
      }), ranges };
    }, dispose() { device.createCommandEncoder = original; queries.forEach(q=>q.destroy()); resolve.destroy(); read.destroy(); },
  };
}
export async function create(canvas) {
  const preset = getPreset('bois');
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
  renderer.setPixelRatio(1); renderer.setSize(1280,900,false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  let start;
  const requestAdapter=navigator.gpu.requestAdapter.bind(navigator.gpu);
  navigator.gpu.requestAdapter=async(...args)=>{const adapter=await requestAdapter(...args);const requestDevice=adapter.requestDevice.bind(adapter);adapter.requestDevice=(...a)=>{start=performance.now();return requestDevice(...a);};return adapter;};
  try{await renderer.init();}finally{navigator.gpu.requestAdapter=requestAdapter;}
  if(start===undefined)throw new Error('Device creation clock not observed');
  const device = renderer.backend.device;
  if(new URLSearchParams(location.search).has('shaders')){window.__S1_SHADERS__=[];const original=device.createShaderModule.bind(device);device.createShaderModule=d=>{window.__S1_SHADERS__.push(d.code);return original(d);};}
  if (!device.features.has('timestamp-query')) throw new Error('timestamp-query unavailable');
  renderer.backend.trackTimestamp = false;
  const grid=createGridSpec('M',preset.worldHeight), solver=new FlameSolver({renderer,grid});
  solver.setCombustion(preset.combustion); solver.setFlow(preset.flow); solver.setBrushes(preset.brushes);
  solver.setBoundary(preset.boundary); solver.setSolidMask(rasterizeSolids(grid,[0,0,0],preset.solids));
  const scene=new THREE.Scene(); scene.background=new THREE.Color(0x0b0b0e);
  const camera=new THREE.PerspectiveCamera(preset.camera.fov,1280/900,0.01,100);
  camera.position.fromArray(preset.camera.position);camera.lookAt(new THREE.Vector3(...preset.camera.target));camera.updateMatrixWorld();
  const volume=new FlameVolumeRenderer({renderer,solver,scene,camera,params:{...preset.render,temporalBlend:0,bloomStrength:0}});
  // Empty opaque scene: fixed far depth avoids a redundant clear-only pass.
  volume.sceneViewZ=float(-100);
  const raw=volume.volumePass.getTextureNode();
  volume.pipeline.outputNode=vec4(raw.rgb.add(vec3(scene.background.r,scene.background.g,scene.background.b).mul(float(1).sub(raw.a))),1);
  solver.step(1/60);volume.render(solver.simulationTime);await device.queue.onSubmittedWorkDone();
  const startupMs=performance.now()-start, trace=recorder(device);
  let disposed=false;
  return {
    startupMs, info:{three:THREE.REVISION,adapter:renderer.backend.adapter?.info,dispatches:solver.dispatchesPerStep},
    reset(){solver.reset();volume.frame=0;},
    frame(sample,step=true,freeze=false){trace.frame(sample);if(step){trace.group('simulation');solver.step(1/60);}trace.group('light');volume.jitterFrozen=freeze;volume.render(solver.simulationTime);trace.frame(-1);},
    finish(){return device.queue.onSubmittedWorkDone();}, timestamps(n){return trace.finish(n);},
    async field(){const texture=renderer.backend.get(solver.scalars).texture;
      const buffer=device.createBuffer({size:524288*8,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      const encoder=device.createCommandEncoder();encoder.copyTextureToBuffer({texture},{buffer,bytesPerRow:512,rowsPerImage:128},{width:64,height:128,depthOrArrayLayers:64});device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);const data=new Uint8Array(buffer.getMappedRange()).slice();buffer.unmap();buffer.destroy();return data;
    },
    dispose(){if(disposed)return;disposed=true;trace.dispose();volume.dispose();solver.dispose();renderer.dispose();},
  };
}
