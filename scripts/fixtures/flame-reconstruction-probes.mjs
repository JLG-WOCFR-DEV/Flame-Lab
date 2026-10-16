import { Fn, If, instanceIndex, textureStore, vec3, vec4 } from 'three/tsl';
import { sampleFlameQuadratic } from '/src/volume/engine/volumeFlameReconstructionOps.ts';
import { reconstructFlameReference } from '/src/volume/flameReconstruction.ts';

export async function reconstructionProbes(c) {
  const uvws = [[0, 0, 0], [1, 1, 1], [.5, .5, .5], [.123, .217, .381],
    [-.2, 1.3, .31], [1 / 128, 1 / 128, 1 / 256], [.371, .579, .791]];
  const cases = [];
  for (const pattern of ['constant', 'periodic']) {
    const field = new Float32Array(c.n);
    for (let i = 0; i < c.n; i++) {
      const x = i % c.grid[0], y = Math.floor(i / c.grid[0]) % c.grid[1], z = Math.floor(i / (c.grid[0] * c.grid[1]));
      field[i] = pattern === 'constant' ? .375 : ((x % 3) + 2 * (y % 5) + 3 * (z % 7)) / 28;
    }
    c.seed(c.engine.flameA, (x, y, z) => field[x + c.grid[0] * (y + c.grid[1] * z)]);
    const node = Fn(() => {
      const uvw = vec3(0).toVar();
      uvws.forEach((p, i) => If(instanceIndex.equal(i), () => { uvw.assign(vec3(...p)); }));
      const value = sampleFlameQuadratic(c.engine, c.engine.flameA, uvw);
      textureStore(c.engine.flameB, c.engine.getVoxelCoord(instanceIndex), vec4(value, 0, 0, 0)).toWriteOnly();
    })().compute(uvws.length).setName('validation/flame-quadratic-reconstruction');
    await c.compute(node);
    const values = await c.read(c.engine.flameB);
    cases.push({ pattern, records: uvws.map((uvw, i) => {
      // WGSL literals/variables are Float32; compare the actual input precision,
      // while keeping interpolation in the independent double CPU reference.
      const uploadedUVW = uvw.map(Math.fround);
      return { uvw, uploadedUVW, gpu: values[i], reference: reconstructFlameReference(field, c.grid, uploadedUVW) };
    }) });
  }
  return { method: 'quadratic-flame-explicit-gpu-reference-v1', grid: c.grid, cases };
}
/** One real renderer tick per frame; scratch readbacks only at explicit window ends. */
export function benchmarkReconstruction(c) {
  return benchmarkRenderModes(c, { method: 'held-field-raf-renderer-queue-bracket-v4', modes:['linear','quadratic'],
    configure:mode=>c.engine.setFlameRenderOptions({enabled:true,reconstruction:mode}) });
}
export async function benchmarkRenderModes(c, {method,modes,configure,prepare=async()=>{},beforeFrame=()=>{},framesPerWindow=30,maxFramesPerSegment=framesPerWindow,warmupFrames=12,rounds=5,afterWindow=async()=>null,lastFrameCapture=()=>null}) {
  const e = c.engine, device = c.runtime.device, samples = [];
  if (!c.runtime.capabilities.timestampQuery || !e.renderer.backend.timestampQueryPool?.render)
    throw new Error('Render timestamp pool unavailable for this explicit campaign');
  if (e.renderer.getAnimationLoop() !== null) throw new Error('Fixture renderer already has an animation callback');
  let querySet, resolveBuffer, readBuffer, markerBuffer, disposed = false;
  function disposeMarkers() {
    if (disposed) return;
    if (readBuffer?.mapState === 'mapped') readBuffer.unmap();
    readBuffer?.destroy(); resolveBuffer?.destroy(); markerBuffer?.destroy(); querySet?.destroy();
    disposed = true;
  }
  try {
    // Independent nonempty compute passes bracket all submitted renderer work.
    // Pinned Three pool diagnostics can be negative in a nested context; their
    // sum is retained as diagnostic data and is never used for the cost gate.
    querySet = device.createQuerySet({ type: 'timestamp', count: Math.max(framesPerWindow,warmupFrames)*2 });
    resolveBuffer = device.createBuffer({ size: Math.max(framesPerWindow,warmupFrames)*16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
    readBuffer = device.createBuffer({ size: Math.max(framesPerWindow,warmupFrames)*16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    markerBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE });
    const module = device.createShaderModule({ code: `@group(0) @binding(0) var<storage, read_write> counter: array<u32>;
      @compute @workgroup_size(1) fn main() { counter[0] = counter[0] + 1u; }` });
    const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: markerBuffer } }] });
    function marker(index, before) {
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass({ timestampWrites: { querySet,
        ...(before ? { endOfPassWriteIndex: index } : { beginningOfPassWriteIndex: index }) } });
      pass.setPipeline(pipeline); pass.setBindGroup(0, group); pass.dispatchWorkgroups(1); pass.end();
      device.queue.submit([encoder.finish()]);
    }
    async function segmentOfRenders(count,finalSegment=true) {
      const records = [];
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { e.renderer.setAnimationLoop(null); reject(new Error('Explicit render window timed out')); }, 20000);
        e.renderer.setAnimationLoop(() => {
          try {
            const frameId = e.renderer.info.frame, callsBefore = e.renderer.info.render.calls;
            const start = performance.now();
            marker(records.length * 2, true);
            beforeFrame();
            e.renderPipeline.render();
            marker(records.length * 2 + 1, false);
            records.push({ frameId, renderCalls: e.renderer.info.render.calls - callsBefore, cpuMs: performance.now() - start, frameStartedMs:start,
              ...(finalSegment&&records.length===count-1?{explicitEndCapture:lastFrameCapture()}: {}) });
            if (records.length === count) { e.renderer.setAnimationLoop(null); clearTimeout(timeout); resolve(); }
          } catch (error) { e.renderer.setAnimationLoop(null); clearTimeout(timeout); reject(error); }
        });
      });
      const encoder = device.createCommandEncoder();
      encoder.resolveQuerySet(querySet, 0, count * 2, resolveBuffer, 0);
      encoder.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, count * 16);
      device.queue.submit([encoder.finish()]);
      await readBuffer.mapAsync(GPUMapMode.READ, 0, count * 16);
      const times = Array.from(new BigUint64Array(readBuffer.getMappedRange(0, count * 16)));
      readBuffer.unmap();
      await device.queue.onSubmittedWorkDone();
      await e.renderer.resolveTimestampsAsync('render');
      const pool = e.renderer.backend.timestampQueryPool.render;
      return records.map((record, index) => {
        const begin = times[index * 2], end = times[index * 2 + 1];
        const queries = Array.from(pool.timestamps).filter(([uid]) => uid.endsWith(':f' + record.frameId))
          .map(([uid, duration]) => ({ uid, duration }));
        return { ...record, gpuMs: Number(end - begin) / 1e6, queueMarkersNs: [begin.toString(), end.toString()],
          pooledDiagnostic: { resolved: pool.getTimestampFrames().includes(record.frameId), queries,
            invalidQueryCount: queries.filter(q => !Number.isFinite(q.duration) || q.duration < 0).length } };
      });
    }
    // Optional explicit segments prevent the pinned 2048-query render pool
    // overflowing during long windows. Readbacks remain at segment ends.
    if(!Number.isInteger(maxFramesPerSegment)||maxFramesPerSegment<1)throw new Error('Invalid explicit segment size');
    async function windowOfRenders(count){
      const frames=[];
      while(frames.length<count){const length=Math.min(maxFramesPerSegment,count-frames.length);
        frames.push(...await segmentOfRenders(length,frames.length+length===count));}
      return frames;
    }
    c.render(); await device.queue.onSubmittedWorkDone(); await e.renderer.resolveTimestampsAsync('render');
    for (const mode of modes) {
      await prepare(mode);configure(mode); await windowOfRenders(warmupFrames);
    }
    const memoryBefore = { ...e.renderer.info.memory };
    for (let round = 0; round < rounds; round++) {
      for (const mode of round % 2 ? [...modes].reverse() : modes) {
        await prepare(mode);configure(mode);
        const start = performance.now(), frames = await windowOfRenders(framesPerWindow);
        const stateAfter=await afterWindow(mode,round);
        samples.push({ round, mode, renders: frames.length, frames,stateAfter, wallMs: performance.now() - start,
          gpuMeanMs: frames.reduce((sum, frame) => sum + frame.gpuMs, 0) / frames.length });
      }
    }
    const memoryAfter = { ...e.renderer.info.memory };
    configure(modes[0]); disposeMarkers();
    return { method, samples, memoryBefore, memoryAfter,
      maxFramesPerSegment,
      markersDisposed: disposed, pooledTimingUsed: false, perFrameReadback: false,
      timing: 'Same-queue timestamp span: before-marker end to after-marker begin, includes submission gaps, excludes marker work; not pure active-GPU time or app FPS.',
      simulationTime: e.simulationTime, rendererPixels: [e.canvas.width, e.canvas.height],
      renderScale: c.controls.renderScale, raySteps: c.controls.raySteps };
  } finally { e.renderer.setAnimationLoop(null); disposeMarkers(); }
}
