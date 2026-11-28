/** Explicit bench windows: reset opens, snapshot closes and reads once. Never map in a frame. */
import type { FlameEngine } from '../core/engine/FlameEngine.ts';
import type { FlameCore } from '../core/FlameCore.ts';
import type { QualityState, QualitySettings } from '../core/quality.ts';
import { SUBMIT_MODES, TRACE_MAX_FRAMES, TRACE_SECTIONS, type EngineDiagnostics, type FieldReadback, type SubmitMode } from '../core/engine/diagnostics.ts';
import { installTslDiagnostics } from './traceTsl.ts';
import { gpuSample, type TraceFrame, type GpuSample } from './traceSamples.ts';
export type { TraceFrame, GpuSample } from './traceSamples.ts';
interface BenchSeams { frame(now: number): void; qualityState: QualityState; canvas: HTMLCanvasElement; framingOffset: number }
export interface BenchTrace {
  readonly conditions: Record<string, unknown>;
  reset(): Promise<void>;
  snapshot(): Promise<{ frames: TraceFrame[]; gpu: GpuSample[]; errors: string[]; droppedRecords: number;
    engine: string; readbacks: { outsideSnapshot: number; snapshot: number } }>;
  /** C57: bench field exchange, refused while a window is open or being read. */
  readField(): Promise<FieldReadback>;
  /** C57: held field and time; requires tracePause=1 and leaves the simulation paused. */
  restoreField(scalars: Uint8Array, simulationTime: number): void;
  dispose(): void;
}
declare global { interface Window { __FLAME_TRACE__?: BenchTrace } }
function number(query: URLSearchParams, key: string, fallback: number, min: number, max: number): number {
  const value = query.has(key) ? Number(query.get(key)) : fallback;
  if (!Number.isFinite(value) || value < min || value > max) throw new RangeError(`${key} hors bornes [${min}, ${max}].`);
  return value;
}
export function installBenchTrace(core: FlameEngine, query: URLSearchParams): BenchTrace {
  if (query.get('trace') !== '1') throw new Error('Diagnostic réservé à trace=1.');
  if (core.engineId !== 'tsl' && core.engineId !== 'wasm') throw new Error('Moteur du banc non identifié.');
  const seams = core as unknown as BenchSeams, canvas = seams.canvas;
  const freeze = query.get('traceFreeze') === '1';
  // C83: up to 256 steps (old Ultra marched 192). Beyond 128 only the held budget of
  // traceFreeze=1 is honoured: the governor otherwise caps the march at 128 steps.
  const raySteps = number(query, 'traceRaySteps', core.renderParams.raySteps, 48, 256);
  if (raySteps > 128 && !freeze) throw new RangeError('traceRaySteps au-delà de 128 exige traceFreeze=1.');
  const renderScale = number(query, 'traceRenderScale', core.renderParams.renderScale, 0.5, 1);
  const maxSubsteps = number(query, 'traceMaxSubsteps', 2, 1, 2);
  const dpr = number(query, 'traceDpr', Math.min(window.devicePixelRatio || 1, 1.5), 0.5, 2);
  const width = number(query, 'traceWidth', canvas.clientWidth, 320, 2560);
  const height = number(query, 'traceHeight', canvas.clientHeight, 240, 1440);
  if (![raySteps, maxSubsteps, width, height].every(Number.isInteger)) throw new RangeError('Budgets et dimensions entiers requis.');
  const bloomOff = query.get('traceBloom') === '0', paused = query.get('tracePause') === '1';
  const gpuRequested = query.get('traceGpu') !== '0';
  const diagnostics: EngineDiagnostics = core.diagnostics ?? installTslDiagnostics(core as FlameCore);
  // C56: wasm submission boundaries only; absent means the unchanged default.
  const submitMode = query.get('traceSubmit') as SubmitMode | null;
  if (submitMode !== null) {
    if (!SUBMIT_MODES.includes(submitMode)) throw new RangeError(`traceSubmit inconnu : ${submitMode}.`);
    if (!diagnostics.setSubmitMode) throw new Error('traceSubmit réservé au moteur wasm.');
    diagnostics.setSubmitMode(submitMode);
  }
  const frames: TraceFrame[] = [], gpu: GpuSample[] = [], errors: string[] = [];
  // C57 field readbacks are explicit bench calls; they are counted apart, in the conditions.
  const readbacks = { outsideSnapshot: 0, snapshot: 0 };
  let fieldReadbacks = 0;
  let active = false, disposed = false, reading = false, fieldReading = false, restoredAt: number | null = null, pending: Promise<void> | undefined;
  let sequence = 0, droppedRecords = 0, previousRaf: number | undefined, metadata: { substeps: number; simulationTime: number } | undefined;
  const oldFrame = seams.frame, oldQuality = Object.getOwnPropertyDescriptor(core, 'qualityState')!;
  const oldPaused = core.isPaused, oldParams = { ...core.renderParams }, oldStyle = canvas.getAttribute('style');
  const oldRatio = canvas.width / canvas.clientWidth, oldFraming = seams.framingOffset;
  const oldMap = GPUBuffer.prototype.mapAsync;
  GPUBuffer.prototype.mapAsync = function (...args) {
    if (fieldReading) fieldReadbacks++; else readbacks[reading ? 'snapshot' : 'outsideSnapshot']++;
    return oldMap.apply(this, args);
  };
  core.setRenderParams({ raySteps, renderScale, ...(bloomOff ? { bloomStrength: 0 } : {}) });
  Object.assign(canvas.style, { width: `${width}px`, height: `${height}px`, right: 'auto', bottom: 'auto' });
  diagnostics.resize(width, height, dpr);
  core.camera.aspect = width / height;
  core.setFramingOffset(0);
  if (freeze) {
    const held: Omit<QualitySettings, 'detailOctaves'> = { raySteps, renderScale, pressureCycles: core.quality.pressureCycles, maxSubsteps: maxSubsteps as 1 | 2 };
    // C83: detail octaves are held at the requested ceiling (a look patch), never governed.
    const hold = (next: QualityState): QualityState => {
      const detailOctaves = next.ceiling?.detailOctaves ?? next.detailOctaves;
      return { ...next, ...held, detailOctaves, ceiling: { ...held, detailOctaves } };
    };
    let state = hold(core.quality);
    Object.defineProperty(core, 'qualityState', { configurable: true, enumerable: true, get: () => state,
      set: (next: QualityState) => { state = hold(next); } });
    // C83: setRenderParams() rebuilds the governor within its current bounds (128 steps at most
    // for Équilibré); once held, the same call keeps the requested budget (192 for Ultra).
    if (raySteps > 128) core.setRenderParams({ raySteps, renderScale });
  }
  const unsubscribe = core.onMetrics(m => { metadata = { substeps: m.substeps, simulationTime: m.simulationTime }; });
  seams.frame = function (rafMs) {
    if (!active || disposed) return oldFrame.call(core, rafMs);
    if (document.hidden) { errors.push('Onglet masqué pendant la trace.'); return oldFrame.call(core, rafMs); }
    const index = frames.length;
    if (index >= TRACE_MAX_FRAMES) { droppedRecords++; return oldFrame.call(core, rafMs); }
    const intervalMs = previousRaf === undefined ? null : rafMs - previousRaf;
    previousRaf = rafMs; metadata = undefined;
    if (gpuRequested && diagnostics.supported) diagnostics.beginFrame(index);
    const started = performance.now();
    try {
      oldFrame.call(core, rafMs);
      const observed = metadata as { substeps: number; simulationTime: number } | undefined;
      if (!observed) { errors.push('Image sans métriques (suspension ou arrêt).'); active = false; return; }
      frames.push({ id: ++sequence, threeFrame: sequence, rafMs, intervalMs, cpuMs: performance.now() - started,
        substeps: observed.substeps, simulationTime: observed.simulationTime, raySteps: core.quality.raySteps,
        renderScale: core.quality.renderScale, maxSubsteps: core.quality.maxSubsteps, computeCalls: 0, renderCalls: 0 });
    } finally { diagnostics.endFrame(); }
  };
  return {
    get conditions() { return { method: 'flame-core-window-gpu-trace-v2', engine: core.engineId, intervalMs: 0, maxFrames: TRACE_MAX_FRAMES,
      gpuRequested, gpuSupported: diagnostics.supported, gpuUnavailableReason: diagnostics.supported ? null : 'timestamp-query absent',
      freeze, raySteps, effectiveRaySteps: core.quality.raySteps, renderScale, maxSubsteps, pressureCycles: core.quality.pressureCycles, dpr, width, height,
      framingOffset: 0, camera: core.getCameraPose(), simulationDt: 1 / 60, bloomOff, bloomPasses: 'complete', paused,
      ...(submitMode === null ? {} : { submitMode }),
      ...(restoredAt === null ? {} : { restoredField: { simulationTime: restoredAt } }),
      ...(fieldReadbacks ? { fieldReadbacks } : {}),
      bloomStrength: core.renderParams.bloomStrength, temporalBlend: core.renderParams.temporalBlend,
      sections: TRACE_SECTIONS, readback: 'snapshot only, after the explicit reset/snapshot window',
      timing: 'Union and span of timestamp ranges, NOT sum of overlapping passes. No presentation/compositor timings.',
      privateSeams: ['frame (observation only)', 'qualityState (held settings only)', 'TSL encoder timestamp descriptors'] }; },
    async reset() {
      if (disposed) throw new Error('Trace détruite.');
      if (pending) throw new Error('Lecture de trace en cours.');
      active = false;
      if (gpuRequested && diagnostics.supported) diagnostics.reset();
      core.setPaused(paused);
      frames.length = 0; gpu.length = 0; errors.length = 0; droppedRecords = 0; sequence = 0; previousRaf = undefined;
      active = true;
    },
    async snapshot() {
      if (disposed) throw new Error('Trace détruite.');
      if (active) {
        active = false; diagnostics.endFrame(); reading = true;
        pending = (async () => {
          try {
            const ranges = await (gpuRequested && diagnostics.supported ? diagnostics.read() : Promise.resolve([]));
            if (disposed) return;
            for (let index = 0; index < frames.length; index++) {
              const rs = ranges.filter(r => r.frameIndex === index);
              frames[index].computeCalls = rs.filter(r => r.kind === 'compute').length;
              frames[index].renderCalls = rs.filter(r => r.kind === 'render').length;
              if (gpuRequested && diagnostics.supported) {
                try { gpu.push(gpuSample(frames[index], rs, performance.now())); } catch (error) { errors.push(String(error)); }
              }
            }
          } catch (error) { errors.push(String(error)); }
          finally { reading = false; pending = undefined; }
        })();
      }
      await pending;
      return structuredClone({ frames, gpu, errors, droppedRecords, engine: core.engineId!, readbacks });
    },
    async readField() {
      if (disposed || active || pending) throw new Error('Champ illisible pendant une fenêtre de trace.');
      if (!diagnostics.readField) throw new Error('Relecture de champ indisponible.');
      fieldReading = true;
      try { return await diagnostics.readField(); } finally { fieldReading = false; }
    },
    restoreField(scalars, simulationTime) {
      if (disposed || active || pending) throw new Error('Champ non restaurable pendant une fenêtre de trace.');
      if (!paused) throw new Error('restoreField exige tracePause=1.');
      if (!diagnostics.restoreField || !Number.isFinite(simulationTime) || simulationTime < 0) throw new Error('Restauration de champ indisponible.');
      core.setPaused(true);
      diagnostics.restoreField(scalars, simulationTime);
      restoredAt = simulationTime;
    },
    dispose() {
      if (disposed) return;
      disposed = true; active = false;
      unsubscribe(); seams.frame = oldFrame; GPUBuffer.prototype.mapAsync = oldMap;
      diagnostics.endFrame();
      if (freeze) Object.defineProperty(core, 'qualityState', { ...oldQuality, value: seams.qualityState });
      core.setPaused(oldPaused); core.setRenderParams(oldParams);
      if (oldStyle === null) canvas.removeAttribute('style'); else canvas.setAttribute('style', oldStyle);
      diagnostics.resize(canvas.clientWidth, canvas.clientHeight, oldRatio);
      core.camera.aspect = canvas.clientWidth / canvas.clientHeight; core.setFramingOffset(oldFraming);
      diagnostics.dispose();
    },
  };
}
