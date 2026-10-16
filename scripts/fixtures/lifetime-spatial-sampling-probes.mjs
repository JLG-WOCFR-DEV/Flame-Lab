import { Fn, If, instanceIndex, instancedArray, vec3, vec4 } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';

const check = (value, message) => { if (!value) throw new Error(message); };
async function samplePositions(c, positions, cleanup) {
  const e = c.engine, output = instancedArray(positions.length * 2, 'vec4');
  const probe = Fn(() => {
    const coord = vec3(0).toVar();
    positions.forEach((p, i) => If(instanceIndex.equal(i), () => { coord.assign(vec3(...p)); }));
    const world = coord.add(.5).div(vec3(...c.grid)).sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
    output.element(instanceIndex.mul(2)).assign(e.volumeMaterial.flameSampleNode({ positionRay: world }));
    output.element(instanceIndex.mul(2).add(1)).assign(vec4(e.volumeMaterial.flameOpticalNode({ positionRay: world }), 0, 0));
  })().compute(positions.length).setName('validation/lifetime-spatial-samples');
  try {
    await c.compute(probe);
    const values = new Float32Array(await e.renderer.getArrayBufferAsync(output.value));
    check(values.length === positions.length * 8 && values.every(Number.isFinite), 'Invalid GPU sampler receipt');
    return positions.map((position, i) => ({ position, volume: Array.from(values.slice(i * 8, i * 8 + 4)),
      optical: Array.from(values.slice(i * 8 + 4, i * 8 + 6)) }));
  } finally {
    e.renderer.backend.destroyAttribute(output.value); cleanup.probeBuffersDestroyed++;
    probe.dispose(); cleanup.probePassesDisposed++;
  }
}

export async function captureLifetimeSpatialSampling(c, target) {
  const e = c.engine;
  check(c.quality === 'safe' && c.profile.cheapVolumeSampling === true,
    'Safe required: the detail branch contains velocity warp only');
  check(e.controlsSnapshot.emissionReconstruction === false, 'Classical reconstruction must remain off');
  await advanceSourceLook(c, Math.round(target * 120 - e.simulationTime * 120));
  e.setFlameRenderOptions({ enabled: true, opacity: .9, brightness: 4,
    reconstruction: 'linear', depthMode: 'historical' });
  check(e.getFlameRenderState().active, 'Lifetime optics unavailable');
  const before = await temperatureFieldHashes(c), clock = e.simulationTime, camera = e.getCameraPose();
  const controls = { ...c.controls }, seed = e.uRenderFrameIndex.value;
  const threshold = e.uEmptySpaceDensityDetail.value;
  const originalNodes = [e.volumeMaterial.flameSampleNode, e.volumeMaterial.flameOpticalNode,
    e.volumeMaterial.scatteringNode, e.volumeMaterial.scatteringEmissiveNode];
  // Explicit held-state reads select non-empty locations; no readback enters the frame loop.
  const dye = await c.read(e.dyeA), life = await c.read(e.flameA), hot = [];
  let maxDensity = 0;
  for (let i = 0; i < c.n; i++) {
    const density = dye[i * 4], score = dye[i * 4 + 1] * life[i];
    check(Number.isFinite(density) && Number.isFinite(score), 'Nonfinite canonical input');
    maxDensity = Math.max(maxDensity, density);
    if (score > 0 && (hot.length < 8 || score > hot[0].score)) {
      hot.push({ i, score }); hot.sort((a, b) => a.score - b.score); if (hot.length > 8) hot.shift();
    }
  }
  check(hot.length === 8 && threshold > 0, 'Vacuous sampler pilot');
  const bypassThreshold = Math.max(1, maxDensity + 1);
  const positions = hot.flatMap(({ i }) => {
    const coord = [i % c.grid[0], Math.floor(i / c.grid[0]) % c.grid[1], Math.floor(i / (c.grid[0] * c.grid[1]))];
    return [[0, 0, 0], [.37, 0, 0], [0, .37, 0], [0, 0, .37]].map(offset => coord.map((v, a) => v + offset[a]));
  });
  const driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  const records = [], samplers = [], cleanup = { probeBuffersDestroyed: 0, probePassesDisposed: 0 };
  await driver.freeze();
  try {
    for (const [mode, value] of [['original', threshold], ['unwarped', bypassThreshold], ['return', threshold]]) {
      e.uEmptySpaceDensityDetail.value = value;
      samplers.push({ mode, threshold: e.uEmptySpaceDensityDetail.value, values: await samplePositions(c, positions, cleanup) });
    }
    for (const rayBudget of [128, c.profile.defaultRaySteps]) {
      Object.assign(c.controls, { raySteps: rayBudget }); e.applyControls({ ...c.controls }, false);
      check(e.controlsSnapshot.raySteps === rayBudget, 'Requested budget not applied');
      for (const [mode, value] of [['original', threshold], ['unwarped', bypassThreshold], ['return', threshold]]) {
        e.uEmptySpaceDensityDetail.value = value;
        const shots = [];
        for (let i = 0; i < 2; i++) {
          let png, frame, calls;
          await driver.render(() => {
            e.uRenderFrameIndex.value = 202; frame = e.renderer.info.frame;
            const start = e.renderer.info.render.calls;
            e.renderPipeline.render(); calls = e.renderer.info.render.calls - start;
            png = e.canvas.toDataURL('image/png').split(',')[1];
          });
          await c.runtime.device.queue.onSubmittedWorkDone();
          check(calls >= 3 && e.uEmptySpaceDensityDetail.value === value, 'Stale frame or overwritten diagnostic uniform');
          shots.push({ png, frame, calls });
        }
        records.push({ mode, rayBudget, threshold: e.uEmptySpaceDensityDetail.value, shots,
          optics: e.getFlameRenderState(), budget: { requested: e.controlsSnapshot.raySteps,
            effective: e.lastEffectiveRaySteps, material: e.volumeMaterial.steps, scale: e.controlsSnapshot.renderScale } });
      }
    }
  } finally {
    Object.assign(c.controls, controls); e.applyControls({ ...c.controls }, false);
    e.uEmptySpaceDensityDetail.value = threshold; e.uRenderFrameIndex.value = seed;
    await driver.release();
  }
  const after = await temperatureFieldHashes(c);
  check(JSON.stringify(before) === JSON.stringify(after), 'Canonical fields changed');
  check(clock === e.simulationTime && JSON.stringify(camera) === JSON.stringify(e.getCameraPose()), 'Clock/camera changed');
  check(originalNodes.every((node, i) => node === [e.volumeMaterial.flameSampleNode, e.volumeMaterial.flameOpticalNode,
    e.volumeMaterial.scatteringNode, e.volumeMaterial.scatteringEmissiveNode][i]), 'Material nodes changed');
  check(c.errors.length === 0, c.errors.join(';'));
  return { target, clock, camera, controls, threshold, bypassThreshold, maxDensity, grid: c.grid,
    fieldHashesBefore: before, fieldHashesAfter: after, samplers, records,
    status: { nodesPreserved: true, thresholdRestored: e.uEmptySpaceDensityDetail.value === threshold,
      controlsRestored: JSON.stringify(c.controls) === JSON.stringify(controls),
      loopRestored: e.renderer.getAnimationLoop() === null, ...cleanup }, errors: [...c.errors] };
}
