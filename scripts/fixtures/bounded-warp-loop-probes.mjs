import { createBoundedWarpSampler } from './BoundedWarpSampler.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { beginFrameIntervalSession, endFrameIntervalSession } from '/src/diagnostics/frameIntervalSession.ts';
import { prepareSceneDye } from './scene-dye-transport-probes.mjs';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';
const check = (v,m) => { if(!v) throw new Error(m); };
export function createLoopWarp(c) {
  const e=c.engine,material=e.volumeMaterial,original=material.flameSampleNode;
  const otherNodes=[material.flameOpticalNode,material.scatteringNode,material.scatteringEmissiveNode];
  const key=material.customProgramCacheKey,ownKey=Object.hasOwn(material,'customProgramCacheKey');
  const limited=createBoundedWarpSampler(e,c.grid,4);let enabled=false;
  return {original,configure(value){enabled=value;material.flameSampleNode=value?limited.sample:original;
    if(value)material.customProgramCacheKey=function(){return key.call(this)+':validation-four-cell-loop';};else if(ownKey)material.customProgramCacheKey=key;else delete material.customProgramCacheKey;material.needsUpdate=true;
  },status(){return {enabled,boundedInstalled:material.flameSampleNode===limited.sample,
    otherNodesPreserved:otherNodes.every((n,i)=>n===[material.flameOpticalNode,material.scatteringNode,material.scatteringEmissiveNode][i]),
    samplerRestored:material.flameSampleNode===original,cacheKeyRestored:ownKey?material.customProgramCacheKey===key:!Object.hasOwn(material,'customProgramCacheKey')};}};
}

export async function prepareLoopStudy(c, document, camera, { bounded, initialSeconds, scheme, f1 }) {
  check(['safe', 'balanced'].includes(c.quality) && [0, 3].includes(initialSeconds), 'Unsupported loop fixture');
  check(!c.engine.running, 'Use a fresh engine for each window or motion cycle');
  c.controls = { ...c.controls };
  const prepared = await prepareSceneDye(c, document, camera, { scheme, f1 });
  c.controls = { ...c.controls, paused: true, raySteps: c.profile.defaultRaySteps,
    renderScale: c.profile.defaultRenderScale, emissionReconstruction: false };
  const e = c.engine; e.applyControls(c.controls, false);
  if (initialSeconds) await advanceSourceLook(c, initialSeconds * 120);
  e.setFlameRenderOptions({ enabled: f1, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
  const warp = createLoopWarp(c), seed = e.uRenderFrameIndex.value, warm = [];
  const frames = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  await frames.freeze();
  try {
    for (const enabled of [false, true, false]) {
      warp.configure(enabled);
      for (let i = 0; i < 2; i++) {
        let calls;
        await frames.render(() => { e.uRenderFrameIndex.value = 202; const before = e.renderer.info.render.calls;
          e.renderPipeline.render(); calls = e.renderer.info.render.calls - before; });
        await c.runtime.device.queue.onSubmittedWorkDone(); check(calls >= 3, 'Stale warm frame'); warm.push({ enabled, calls });
      }
    }
  } finally { warp.configure(bounded); e.uRenderFrameIndex.value = seed; await frames.release(); }
  check(c.errors.length === 0, c.errors.join(';'));
  return { warp, prepared, warm, material: e.volumeMaterial, initialFields: await temperatureFieldHashes(c),
    initialClock: e.simulationTime, camera: e.getCameraPose() };
}

export function loopEndpoint(c) {
  const e = c.engine;
  return { simulatedSeconds: e.simulationTime, renderIndex: e.uRenderFrameIndex.value, droppedSimulationSeconds: e.droppedSimulationSeconds,
    overloadFrames: e.overloadFrames, lastSubsteps: e.lastSubsteps,
    camera: e.getCameraPose(), optics: e.getFlameRenderState(),
    canvas: [e.canvas.width, e.canvas.height, e.canvas.clientWidth, e.canvas.clientHeight], dpr: devicePixelRatio,
    effectiveRenderScale: e.lastEffectiveRenderScale, passScale: e.volumePass.getResolutionScale(),
    targets: { scene: [e.scenePass.renderTarget.width,e.scenePass.renderTarget.height], volume: [e.volumePass.renderTarget.width,e.volumePass.renderTarget.height] },
    raySteps: e.controlsSnapshot.raySteps, effectiveRaySteps: e.lastEffectiveRaySteps,
    materialSteps: e.volumeMaterial.steps, renderScale: e.controlsSnapshot.renderScale,
    deviceLost: e.gpuDeviceLost, visibility: document.visibilityState,
    resources: e.gpuResources.snapshot() };
}

export async function collectEngineLoop(c, study, { seconds = null, target = null, emissionEnabled, label, recordCost = false }) {
  const e = c.engine;
  check((seconds !== null) !== (target !== null), 'Choose wall duration or simulated target');
  check(seconds === null || seconds >= 8, 'Cost interval too short');
  check(target === null || target > e.simulationTime, 'Target must advance');
  const before = loopEndpoint(c), trace = [], hud = [], started = performance.now();
  e.previousFrameTime = undefined; e.accumulator = 0;
  c.controls = { ...c.controls, paused: false, emissionEnabled };
  e.applyControls(c.controls, false);
  if (recordCost) beginFrameIntervalSession({ nowMs: Date.now(), phase: label });
  const onMetrics = metrics => { if (hud.length < 500) hud.push({
    wallSeconds: (performance.now() - started) / 1000, simulatedSeconds: metrics.simulatedSeconds,
    gpuTimingStatus: metrics.gpuTimingStatus, gpuComputeMs: metrics.gpuComputeMs, gpuRenderMs: metrics.gpuRenderMs,
    estimatedTextureMiB: metrics.estimatedTextureMiB, estimatedWorkingSetMiB: metrics.estimatedWorkingSetMiB }); };
  if (!e.running) e.start(() => c.controls, onMetrics); else e.onMetrics = onMetrics;
  const marker = document.querySelector('#motion-phase-marker'), caption = document.querySelector('#motion-phase-label');
  if (marker) marker.style.backgroundColor = emissionEnabled ? '#ff00ff' : '#00ffff';
  let intervals = null;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cancelAnimationFrame(raf); reject(new Error('Bounded engine-loop phase timeout')); }, 150000);
      let raf;
      const tick = () => {
        try {
          check(trace.length < 12000 && !e.gpuDeviceLost && !e.disposed, 'Loop unavailable or trace capacity exceeded');
          check(e.volumeMaterial === study.material && document.visibilityState === 'visible', 'Material replaced or page hidden');
          const row = { wallSeconds: (performance.now() - started) / 1000, simulatedSeconds: e.simulationTime,
            renderIndex: e.uRenderFrameIndex.value, substeps: e.lastSubsteps, dispatches: e.lastDispatches,
            effectiveRaySteps: e.lastEffectiveRaySteps, materialSteps: e.volumeMaterial.steps,
            renderScale: e.controlsSnapshot.renderScale, effectiveRenderScale: e.lastEffectiveRenderScale,
            passScale: e.volumePass.getResolutionScale(), targets: {scene:[e.scenePass.renderTarget.width,e.scenePass.renderTarget.height],volume:[e.volumePass.renderTarget.width,e.volumePass.renderTarget.height]},
            sampler: study.warp.status(), opticsActive: e.getFlameRenderState().active,
            emissionEnabled: e.controlsSnapshot.emissionEnabled, frameCpuMs: e.lastFrameCpuMs,
            simulationCpuMs: e.lastSimulationCpuMs, renderCpuMs: e.lastRenderCpuMs,
            canvas: [e.canvas.width, e.canvas.height], visibility: document.visibilityState };
          trace.push(row);
          if (caption) caption.textContent = label + ' | sim=' + row.simulatedSeconds.toFixed(3) + 's | wall=' + row.wallSeconds.toFixed(2) + 's';
          const done = seconds !== null ? row.wallSeconds >= seconds : row.simulatedSeconds >= target;
          if (done) { clearTimeout(timer); resolve(); } else raf = requestAnimationFrame(tick);
        } catch (error) { clearTimeout(timer); reject(error); }
      };
      raf = requestAnimationFrame(tick);
    });
  } finally {
    if (recordCost) intervals = endFrameIntervalSession(Date.now());
    c.controls = { ...c.controls, paused: true }; e.applyControls(c.controls, false);
  }
  await c.runtime.device.queue.onSubmittedWorkDone();
  const after = loopEndpoint(c);
  check(c.errors.length === 0, c.errors.join(';'));
  return { label, seconds, target, emissionEnabled, before, after, trace, hud, intervals,
    startedPerformanceMs: started, endedPerformanceMs: performance.now(),
    wallSeconds: performance.now() / 1000 - started / 1000 };
}

export async function captureLoopRollback(c, study, selected) {
  const e = c.engine, clock = e.simulationTime, camera = e.getCameraPose(), before = await temperatureFieldHashes(c);
  const seed = e.uRenderFrameIndex.value, records = [];
  const driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  await driver.freeze();
  try {
    for (const [mode, enabled] of [['selected', selected], ['alternate', !selected], ['return', selected]]) {
      study.warp.configure(enabled); const shots = [];
      for (let i = 0; i < 2; i++) {
        let png, frame, calls;
        await driver.render(() => { e.uRenderFrameIndex.value = 202; frame = e.renderer.info.frame;
          const start = e.renderer.info.render.calls; e.renderPipeline.render(); calls = e.renderer.info.render.calls - start;
          png = e.canvas.toDataURL('image/png').split(',')[1]; });
        await c.runtime.device.queue.onSubmittedWorkDone(); check(calls >= 3, 'Stale held loop frame'); shots.push({ png, frame, calls });
      }
      records.push({ mode, bounded: enabled, shots });
    }
  } finally { study.warp.configure(selected); e.uRenderFrameIndex.value = seed; await driver.release(); }
  const after = await temperatureFieldHashes(c);
  check(JSON.stringify(before) === JSON.stringify(after), 'Capture changed canonical fields');
  check(clock === e.simulationTime && JSON.stringify(camera) === JSON.stringify(e.getCameraPose()), 'Capture moved clock/camera');
  return { clock, camera, fieldHashesBefore: before, fieldHashesAfter: after, records,
    status: { ...study.warp.status(), loopRestored: typeof e.renderer.getAnimationLoop() === 'function' }, errors: [...c.errors] };
}
