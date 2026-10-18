/** C17 diagnostic adapter, loaded ONLY by core.html?trace=1.
 * r185's timestamp pools retain durations by UID (the resolve return value is
 * only the LAST frame). Sample ONE complete frame every >=500 ms, then resolve
 * both pools asynchronously. No fence, field readback or second device.
 * Runtime-private seams below are confined to this bench, never the product.
 */
import type { FlameCore, FlameCoreMetrics } from '../core/FlameCore.ts';
import type { QualityState, QualitySettings } from '../core/quality.ts';
import { rangeTiming, type TimestampRange } from './traceTiming.ts';

interface TimestampPool {
  timestamps: Map<string, number>;
  queryOffsets: Map<string, number>;
  resultBuffer: GPUBuffer;
}
interface TraceBackend {
  trackTimestamp: boolean;
  timestampQueryPool: { compute: TimestampPool | null; render: TimestampPool | null };
  getTimestampUID(group: unknown): string;
}
interface BenchSeams {
  qualityState: QualityState;
  volume: { bloomPass: { updateBefore: (...args: unknown[]) => unknown; strength: { value: number } } };
}
export interface TraceFrame {
  id: number; threeFrame: number; rafMs: number; intervalMs: number | null; cpuMs: number;
  substeps: number | null; simulationTime: number | null;
  raySteps: number; renderScale: number; maxSubsteps: number;
  computeCalls: number; renderCalls: number;
}
export interface GpuSample {
  frameId: number; rafMs: number; resolvedAtMs: number;
  computeMs: number; renderMs: number; simulationMs: number; lightMs: number;
  totalMs: number; spanMs: number; computePassSumMs: number; renderPassSumMs: number;
  compute: { uid: string; name: string; ms: number }[];
  render: { uid: string; ms: number }[];
  ranges: TimestampRange[];
}
export interface BenchTrace {
  readonly conditions: Record<string, unknown>;
  reset(): Promise<void>;
  snapshot(): Promise<{ frames: TraceFrame[]; gpu: GpuSample[]; errors: string[]; droppedRecords: number }>;
  dispose(): void;
}
declare global { interface Window { __FLAME_TRACE__?: BenchTrace } }

function number(query: URLSearchParams, key: string, fallback: number, min: number, max: number): number {
  if (!query.has(key)) return fallback;
  const value = Number(query.get(key));
  if (!Number.isFinite(value) || value < min || value > max) throw new RangeError(`${key} hors bornes [${min}, ${max}].`);
  return value;
}

export function installBenchTrace(core: FlameCore, query: URLSearchParams): BenchTrace {
  if (query.get('trace') !== '1') throw new Error('Diagnostic réservé à trace=1.');
  const renderer = core.renderer;
  const backend = renderer.backend as unknown as TraceBackend;
  const seams = core as unknown as BenchSeams;
  const gpuRequested = query.get('traceGpu') !== '0';
  const gpuSupported = renderer.hasFeature('timestamp-query');
  const freeze = query.get('traceFreeze') === '1';
  const raySteps = number(query, 'traceRaySteps', core.renderParams.raySteps, 48, 128);
  const renderScale = number(query, 'traceRenderScale', core.renderParams.renderScale, 0.5, 1);
  const maxSubsteps = number(query, 'traceMaxSubsteps', 2, 1, 2);
  if (!Number.isInteger(raySteps) || !Number.isInteger(maxSubsteps)) throw new RangeError('Budgets entiers requis.');
  const dpr = number(query, 'traceDpr', renderer.getPixelRatio(), 0.5, 2);
  const width = number(query, 'traceWidth', renderer.domElement.clientWidth, 320, 2560);
  const height = number(query, 'traceHeight', renderer.domElement.clientHeight, 240, 1440);
  const bloomOff = query.get('traceBloom') === '0';
  const paused = query.get('tracePause') === '1';
  const frames: TraceFrame[] = [], gpu: GpuSample[] = [], errors: string[] = [];
  let disposed = false, pending: Promise<void> | undefined, lastSample = -Infinity;
  let previousRaf: number | undefined, sequence = 0, droppedRecords = 0;
  let metadata: Pick<TraceFrame, 'substeps' | 'simulationTime'> | undefined;
  let groups: { uid: string; name: string }[] | undefined;
  const oldTrack = backend.trackTimestamp;
  const oldLoop = renderer.setAnimationLoop;
  const oldCompute = renderer.compute;
  const oldQualityDescriptor = Object.getOwnPropertyDescriptor(core, 'qualityState')!;
  const oldBloom = seams.volume.bloomPass.updateBefore;
  const oldPaused = core.isPaused;
  const oldRatio = renderer.getPixelRatio();
  const oldStyle = renderer.domElement.getAttribute('style');
  const oldParams = { ...core.renderParams };

  core.setRenderParams({ raySteps, renderScale, ...(bloomOff ? { bloomStrength: 0 } : {}) });
  renderer.setPixelRatio(dpr);
  if (query.has('traceWidth') || query.has('traceHeight')) {
    Object.assign(renderer.domElement.style, { width: `${width}px`, height: `${height}px`, right: 'auto', bottom: 'auto' });
  }
  if (freeze) {
    const held: QualitySettings = { raySteps, renderScale, pressureCycles: core.quality.pressureCycles, maxSubsteps: maxSubsteps as 1 | 2 };
    let state = { ...core.quality, ...held, ceiling: held };
    Object.defineProperty(core, 'qualityState', {
      configurable: true, enumerable: true, get: () => state,
      // Preserve timing/window calculations; hold only the experiment settings.
      set: (next: QualityState) => { state = { ...next, ...held, ceiling: held }; },
    });
  }
  if (bloomOff) {
    // Strength=0 alone still runs all bloom draws in r185. Produce a black
    // output once, outside measurement, then skip the effect update/draws.
    oldBloom.call(seams.volume.bloomPass, { renderer });
    seams.volume.bloomPass.updateBefore = () => undefined;
  }
  const unsubscribe = core.onMetrics((m: FlameCoreMetrics) => {
    metadata = { substeps: m.substeps, simulationTime: m.simulationTime };
  });
  renderer.compute = (...args: Parameters<typeof renderer.compute>) => {
    const nodes = args[0];
    // r185 chooses its UID counter via isComputeNode. Arrays otherwise use
    // render.frameCalls, so TWO simulation submissions before rendering share
    // one UID and the second erases the first. This temporary marker changes
    // timestamp/inspector naming only; array dispatch order/content is intact.
    const array = Array.isArray(nodes) ? nodes as typeof nodes & { isComputeNode?: boolean } : undefined;
    const descriptor = array && Object.getOwnPropertyDescriptor(array, 'isComputeNode');
    if (groups && array) array.isComputeNode = true;
    try {
      const result = oldCompute.apply(renderer, args);
      if (groups) groups.push({ uid: backend.getTimestampUID(nodes), name: array ? 'simulation' : 'light' });
      return result;
    } finally {
      if (groups && array) {
        if (descriptor) Object.defineProperty(array, 'isComputeNode', descriptor); else delete array.isComputeNode;
      }
    }
  };
  renderer.setAnimationLoop = (callback) => oldLoop.call(renderer, callback ? (...args) => {
    if (disposed) return callback(...args);
    const rafMs = args[0];
    const intervalMs = previousRaf === undefined ? null : rafMs - previousRaf;
    previousRaf = rafMs;
    const sample = gpuRequested && gpuSupported && !pending && !disposed && !document.hidden && rafMs - lastSample >= 500;
    backend.trackTimestamp = sample;
    groups = sample ? [] : undefined;
    metadata = undefined;
    const started = performance.now();
    try {
      callback(...args);
      const observed = metadata as Pick<TraceFrame, 'substeps' | 'simulationTime'> | undefined;
      const frame: TraceFrame = { id: ++sequence, threeFrame: renderer.info.frame, rafMs, intervalMs, cpuMs: performance.now() - started,
        substeps: observed?.substeps ?? null, simulationTime: observed?.simulationTime ?? null,
        raySteps: core.quality.raySteps, renderScale: core.quality.renderScale, maxSubsteps: core.quality.maxSubsteps,
        computeCalls: renderer.info.compute.frameCalls, renderCalls: renderer.info.render.frameCalls };
      if (frames.length < 12_000) frames.push(frame); else droppedRecords++;
      if (sample) {
        lastSample = rafMs;
        const sampledGroups = groups!;
        const ranges: TimestampRange[] = [];
        const restore: (() => void)[] = [];
        // Copy the SAME mapped timestamp results Three already reads. Retain
        // bounds to detect overlap; summing nested/overlapping ranges is unsafe.
        // This adds no mapAsync, GPU command, fence or readback.
        for (const pool of Object.values(backend.timestampQueryPool)) if (pool) {
          const offsets = new Map(pool.queryOffsets);
          const buffer = pool.resultBuffer;
          const get = buffer.getMappedRange;
          buffer.getMappedRange = (...rangeArgs) => {
            const data = get.apply(buffer, rangeArgs);
            const times = new BigUint64Array(data);
            for (const [uid, offset] of offsets) ranges.push({ uid, startNs: String(times[offset]), endNs: String(times[offset + 1]) });
            return data;
          };
          restore.push(() => { buffer.getMappedRange = get; });
        }
        // Invoke while tracking is true. Never await in the animation callback.
        pending = Promise.all([renderer.resolveTimestampsAsync('compute'), renderer.resolveTimestampsAsync('render')]).then(() => {
          if (disposed) return;
          const c = backend.timestampQueryPool.compute?.timestamps ?? new Map<string, number>();
          const r = backend.timestampQueryPool.render?.timestamps ?? new Map<string, number>();
          const compute = sampledGroups.map(({ uid, name }) => ({ uid, name, ms: c.get(uid) ?? NaN }));
          const render = [...r].map(([uid, ms]) => ({ uid, ms }));
          const entries = [...compute, ...render];
          if (!render.length || render.length !== frame.renderCalls || compute.length !== frame.computeCalls || ranges.length !== entries.length
            || entries.some(({ uid, ms }) => !uid.endsWith(`:f${frame.threeFrame}`) || !Number.isFinite(ms) || ms < 0)) {
            errors.push(`Horodatages manquants ou frame incohérente : ${frame.id}.`);
          } else if (gpu.length < 1_000) {
            const sum = (items: { ms: number }[]) => items.reduce((a, b) => a + b.ms, 0);
            const duration = (items: { uid: string }[]) => rangeTiming(ranges.filter((r) => items.some((i) => i.uid === r.uid))).unionMs;
            const timing = rangeTiming(ranges);
            gpu.push({ frameId: frame.id, rafMs, resolvedAtMs: performance.now(), computeMs: duration(compute), renderMs: duration(render),
              simulationMs: duration(compute.filter((entry) => entry.name === 'simulation')),
              lightMs: duration(compute.filter((entry) => entry.name === 'light')), totalMs: timing.unionMs, spanMs: timing.spanMs,
              computePassSumMs: sum(compute), renderPassSumMs: sum(render), compute, render, ranges });
          } else droppedRecords++;
          c.clear(); r.clear();
        }).catch((error: unknown) => { errors.push(String(error)); }).finally(() => {
          for (const undo of restore) undo();
          pending = undefined;
        });
      }
    } finally { backend.trackTimestamp = false; groups = undefined; }
  } : null);
  return {
    conditions: { method: 'flame-core-sparse-gpu-trace-v1', intervalMs: 500, gpuRequested, gpuSupported,
      freeze, raySteps, renderScale, maxSubsteps, dpr, width, height, bloomOff, paused,
      timing: 'Union and span of timestamp ranges, NOT sum of overlapping passes. No presentation/compositor timings; no claim of GPU utilization.',
      privateSeams: ['qualityState (held settings only)', 'volume.bloomPass.updateBefore (bypass)', 'r185 backend timestamp pools (UID durations)'] },
    async reset() {
      await pending;
      // Freeze a developed visual state after the common warmup, not the
      // almost-empty seed frame (which would bias the rendering comparison).
      core.setPaused(paused);
      frames.length = 0; gpu.length = 0; errors.length = 0; droppedRecords = 0;
    },
    async snapshot() { await pending; return structuredClone({ frames, gpu, errors, droppedRecords }); },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      renderer.setAnimationLoop = oldLoop;
      renderer.compute = oldCompute;
      backend.trackTimestamp = oldTrack;
      if (freeze) Object.defineProperty(core, 'qualityState', { ...oldQualityDescriptor, value: seams.qualityState });
      seams.volume.bloomPass.updateBefore = oldBloom;
      core.setPaused(oldPaused);
      core.setRenderParams(oldParams);
      renderer.setPixelRatio(oldRatio);
      if (oldStyle === null) renderer.domElement.removeAttribute('style'); else renderer.domElement.setAttribute('style', oldStyle);
    },
  };
}
