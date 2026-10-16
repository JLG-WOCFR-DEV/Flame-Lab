import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';

const check = (condition, message) => { if (!condition) throw new Error(message); };
const modes = [
  ['classic-off', false, false], ['classic-linear', false, true],
  ['classic-return', false, false], ['life-off', true, false],
  ['life-linear-fallback', true, true], ['life-return', true, false],
  ['classic-final', false, false],
];

export async function captureMcEmissionOption(c, target) {
  const e = c.engine;
  await advanceSourceLook(c, Math.round(target * 120 - e.simulationTime * 120));
  const before = await temperatureFieldHashes(c), clock = e.simulationTime;
  const camera = e.getCameraPose(), controls = { ...c.controls };
  const originalEmission = e.volumeMaterial.scatteringEmissiveNode;
  const originalKey = e.volumeMaterial.customProgramCacheKey();
  const seed = e.uRenderFrameIndex.value, initial = e.getEmissionReconstructionStatus();
  const driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  const records = [];
  await driver.freeze();
  try {
    for (const rayBudget of [controls.raySteps, c.profile.defaultRaySteps]) {
      for (const [mode, optics, linear] of modes) {
        Object.assign(c.controls, { emissionReconstruction: linear, raySteps: rayBudget });
        e.applyControls({ ...c.controls }, false);
        check(e.controlsSnapshot.emissionReconstruction === linear, 'Requested option not applied');
        check(e.controlsSnapshot.raySteps === rayBudget, 'Requested ray budget not applied');
        e.setFlameRenderOptions({ enabled: optics, opacity: .9, brightness: 4,
          reconstruction: 'linear', depthMode: 'historical' });
        const shots = [];
        for (let i = 0; i < 2; i++) {
          let png, frame, calls;
          await driver.render(() => {
            e.uRenderFrameIndex.value = 202;
            frame = e.renderer.info.frame;
            const start = e.renderer.info.render.calls;
            e.renderPipeline.render(); calls = e.renderer.info.render.calls - start;
            png = e.canvas.toDataURL('image/png').split(',')[1];
          });
          await c.runtime.device.queue.onSubmittedWorkDone();
          check(calls >= 3, 'Cached frame');
          shots.push({ png, frame, calls, status: e.getEmissionReconstructionStatus() });
        }
        records.push({ mode, optics, linear, rayBudget, shots, opticalState: e.getFlameRenderState(),
          canvas: [e.canvas.width, e.canvas.height],
          budget: { requested: e.controlsSnapshot.raySteps, effective: e.lastEffectiveRaySteps,
            material: e.volumeMaterial.steps, scale: e.controlsSnapshot.renderScale } });
      }
    }
    Object.assign(c.controls, controls); e.applyControls({ ...c.controls }, false);
    const values = await c.read(e.emissionReconstructionCache.texture);
    let nonfinite = 0, invalidFlags = 0, min = Infinity, max = -Infinity;
    for (let i = 0; i < values.length; i += 4) {
      invalidFlags += values[i + 3];
      for (let k = 0; k < 3; k++) {
        min = Math.min(min, values[i + k]); max = Math.max(max, values[i + k]);
        if (!Number.isFinite(values[i + k])) nonfinite++;
      }
    }
    const after = await temperatureFieldHashes(c);
    check(JSON.stringify(before) === JSON.stringify(after), 'Canonical fields changed');
    check(e.simulationTime === clock, 'Clock changed');
    check(JSON.stringify(camera) === JSON.stringify(e.getCameraPose()), 'Camera changed');
    check(c.errors.length === 0, c.errors.join(';'));
    return { target, clock, camera, controls, grid: c.grid, initial,
      rayBudgets: [controls.raySteps, c.profile.defaultRaySteps],
      fieldHashesBefore: before, fieldHashesAfter: after, records,
      cacheStats: { values: values.length, nonfinite, invalidFlags, min, max },
      canonicalEmissionPreserved: e.volumeMaterial.scatteringEmissiveNode === originalEmission,
      originalKeyRestored: e.volumeMaterial.customProgramCacheKey() === originalKey,
      errors: [...c.errors] };
  } finally {
    Object.assign(c.controls, controls); e.applyControls({ ...c.controls }, false);
    e.setFlameRenderOptions({ enabled: false }); e.uRenderFrameIndex.value = seed;
    await driver.release();
    check(e.renderer.getAnimationLoop() === null, 'Fixture animation loop not restored');
  }
}
