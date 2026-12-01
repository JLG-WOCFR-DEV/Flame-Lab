/** Bench-only timestamp writes on the existing device. Graphs and passes are unchanged. */
import type { FlameCore } from '../core/FlameCore.ts';
import { TRACE_MAX_FRAMES, type EngineDiagnostics, type TraceSection } from '../core/engine/diagnostics.ts';

const QUERIES = 64, PER_SET = 64, STRIDE = 512;
interface Record { frameIndex: number; uid: string; section: TraceSection; kind: 'compute' | 'render'; offset: number }
/** Name prefix of the passes of the decor light field (DecorLightField). */
export const DECOR_LIGHT_PASS_PREFIX = 'core/decor-';
/**
 * Section of one compute submission. The solver submits its steps as arrays of
 * passes; the light volume and the occupancy are single passes. C125: the
 * decor light field is also submitted as one array, but it is light, and it
 * runs on paused frames: it is recognised by the names of its passes. A mixed
 * array is solver work.
 */
export function computeSection(target: unknown): TraceSection {
  if (!Array.isArray(target)) return 'light';
  const decor = target.length > 0 && target.every((pass) => typeof (pass as { name?: unknown } | null)?.name === 'string'
    && (pass as { name: string }).name.startsWith(DECOR_LIGHT_PASS_PREFIX));
  return decor ? 'light' : 'simulation';
}
export function installTslDiagnostics(core: FlameCore): EngineDiagnostics {
  const renderer = core.renderer;
  const backend = renderer.backend as unknown as { device: GPUDevice; trackTimestamp: boolean };
  const device = backend.device;
  const supported = device.features.has('timestamp-query');
  const oldTrack = backend.trackTimestamp;
  backend.trackTimestamp = false;
  const original = device.createCommandEncoder;
  const oldCompute = renderer.compute, oldRender = renderer.render;
  const seams = core as unknown as { volume: { volumeScene: unknown; occupancy: object }; solver: { scalars: object; simulationTime: number } };
  const gpuTexture = (texture: object) => (renderer.backend as unknown as { get(t: object): { texture: GPUTexture } }).get(texture).texture;
  // C57: explicit bench copy, rows unpadded; never inside a trace window.
  async function copy(texture: GPUTexture, bytes: number): Promise<Uint8Array> {
    const { width, height, depthOrArrayLayers: depth } = texture, row = Math.ceil(width * bytes / 256) * 256;
    const buffer = device.createBuffer({ size: row * height * depth, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    try {
      const encoder = original.call(device);
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row, rowsPerImage: height }, { width, height, depthOrArrayLayers: depth });
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ);
      const src = new Uint8Array(buffer.getMappedRange()), out = new Uint8Array(width * bytes * height * depth);
      for (let i = 0; i < height * depth; i++) out.set(src.subarray(i * row, i * row + width * bytes), i * width * bytes);
      return out;
    } finally { buffer.destroy(); }
  }
  let active = -1, cursor = 0, count = 0, disposed = false;
  let section: TraceSection = 'composition';
  let records: Record[] = [];
  const queries = supported ? Array.from({ length: Math.ceil(TRACE_MAX_FRAMES / PER_SET) }, () =>
    device.createQuerySet({ type: 'timestamp', count: QUERIES * PER_SET })) : [];
  const resolve = supported ? device.createBuffer({ size: TRACE_MAX_FRAMES * STRIDE, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }) : undefined;
  const read = supported ? device.createBuffer({ size: TRACE_MAX_FRAMES * STRIDE, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }) : undefined;
  function stamp(kind: 'compute' | 'render'): GPURenderPassTimestampWrites | undefined {
    if (active < 0 || !supported || disposed) return;
    if (cursor + 2 > QUERIES) throw new Error('Budget de timestamps TSL dépassé.');
    const at = cursor; cursor += 2;
    records.push({ frameIndex: active, uid: `${kind}:${at}:f${active}`, section, kind, offset: active * QUERIES + at });
    return { querySet: queries[Math.floor(active / PER_SET)], beginningOfPassWriteIndex: (active % PER_SET) * QUERIES + at,
      endOfPassWriteIndex: (active % PER_SET) * QUERIES + at + 1 };
  }
  device.createCommandEncoder = function (...args) {
    const encoder = original.apply(device, args);
    const compute = encoder.beginComputePass, render = encoder.beginRenderPass;
    encoder.beginComputePass = function (descriptor = {}) {
      return compute.call(encoder, { ...descriptor, timestampWrites: stamp('compute') });
    };
    encoder.beginRenderPass = function (descriptor) {
      return render.call(encoder, { ...descriptor, timestampWrites: stamp('render') });
    };
    return encoder;
  };
  renderer.compute = function (...args) {
    const previous = section;
    section = computeSection(args[0]);
    try { return oldCompute.apply(renderer, args); } finally { section = previous; }
  };
  renderer.render = function (...args) {
    const previous = section, object = args[0];
    section = object === core.scene ? 'scene' : object === seams.volume.volumeScene ? 'raymarch'
      : object.name.startsWith('Bloom') ? 'bloom' : object.name === 'core/temporal-volume' ? 'temporal' : 'composition';
    try { return oldRender.apply(renderer, args); } finally { section = previous; }
  };
  return {
    supported,
    reset() { active = -1; count = 0; records = []; },
    beginFrame(index) { active = index; cursor = 0; count = Math.max(count, index + 1); },
    endFrame() { active = -1; },
    async read() {
      active = -1;
      if (!supported || !count || disposed) return [];
      const saved = records.slice();
      await device.queue.onSubmittedWorkDone();
      if (disposed) throw new Error('Trace détruite.');
      const encoder = original.call(device);
      for (let f = 0; f < count; f++) encoder.resolveQuerySet(queries[Math.floor(f / PER_SET)], (f % PER_SET) * QUERIES, QUERIES, resolve!, f * STRIDE);
      encoder.copyBufferToBuffer(resolve!, 0, read!, 0, count * STRIDE);
      device.queue.submit([encoder.finish()]);
      await read!.mapAsync(GPUMapMode.READ, 0, count * STRIDE);
      try {
        const ticks = new BigUint64Array(read!.getMappedRange(0, count * STRIDE));
        return saved.map(({ offset, ...record }) => ({ ...record, startNs: String(ticks[offset]), endNs: String(ticks[offset + 1]) }));
      } finally { read!.unmap(); }
    },
    async readField() {
      if (active >= 0 || disposed) throw new Error('Champ illisible pendant une fenêtre de trace.');
      return { scalars: await copy(gpuTexture(seams.solver.scalars), 8), occupancy: await copy(gpuTexture(seams.volume.occupancy), 4) };
    },
    restoreField(scalars, simulationTime) {
      if (active >= 0 || disposed) throw new Error('Champ non restaurable pendant une fenêtre de trace.');
      const texture = gpuTexture(seams.solver.scalars), { width, height, depthOrArrayLayers: depth } = texture;
      if (scalars.length !== width * height * depth * 8) throw new RangeError('Taille de champ RGBA16F incohérente.');
      device.queue.writeTexture({ texture }, scalars, { bytesPerRow: width * 8, rowsPerImage: height }, { width, height, depthOrArrayLayers: depth });
      seams.solver.simulationTime = simulationTime;
    },
    resize(width, height, dpr) { renderer.setPixelRatio(dpr); renderer.setSize(width, height, false); },
    dispose() {
      if (disposed) return;
      disposed = true; active = -1;
      device.createCommandEncoder = original; renderer.compute = oldCompute; renderer.render = oldRender;
      backend.trackTimestamp = oldTrack;
      for (const query of queries) query.destroy();
      resolve?.destroy(); read?.destroy();
    },
  };
}
