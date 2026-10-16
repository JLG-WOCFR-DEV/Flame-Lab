import { Fn, If, float, instanceIndex, instancedArray, texture3D, vec3, vec4 } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';

const check = (value, message) => { if (!value) throw new Error(message); };
function createAlignment(c) {
  const e = c.engine, material = e.volumeMaterial, original = material.flameOpticalNode;
  const key = material.customProgramCacheKey, ownKey = Object.hasOwn(material, 'customProgramCacheKey');
  check(original && material.flameSampleNode, 'Pinned material API absent');
  const baseAt = world => world.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).clamp(0, 1);
  // Same branch and displacement as getVolumeSample in the pinned runtime.
  // Balanced procedural density noise stays in the preserved dye sampler.
  // This QA graph changes the lifetime sampler only; the dye sampler is retained.
  const warpAt = Fn(({ positionRay }) => {
    const uvw = positionRay.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).toVar();
    const base = uvw.clamp(0, 1).toVar(), sampled = base.toVar(), warped = float(0).toVar();
    const coarse = e.coarseDensityNode ? e.coarseDensityNode.sample(base).level(0) : vec4(1, 1, 1, 1);
    If(coarse.r.add(coarse.g).add(coarse.b).greaterThan(e.uCoarseEmptyThreshold), () => {
      If(e.dyeReadNode.sample(base).level(0).r.greaterThan(e.uEmptySpaceDensityDetail), () => {
        const displacement = texture3D(e.velocityA, uvw, 0).xyz.div(e.uVolumeWorldSize).mul(.15);
        sampled.assign(uvw.add(displacement).clamp(0, 1)); warped.assign(1);
      });
    });
    return vec4(sampled, warped);
  });
  const alignedWorld = world => warpAt({ positionRay: world }).xyz.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
  const aligned = Fn(({ positionRay }) => original({ positionRay: alignedWorld(positionRay) }));
  let enabled = false;
  return { original, warpAt, baseAt, effectiveAt: world => baseAt(alignedWorld(world)),
    configure(value) {
      enabled = value;
      material.flameOpticalNode = value ? aligned : original;
      if (value) material.customProgramCacheKey = function () { return key.call(this) + ':validation-lifetime-dye-warp-alignment-v1'; };
      else if (ownKey) material.customProgramCacheKey = key; else delete material.customProgramCacheKey;
      material.needsUpdate = true;
    },
    status() { return { enabled, opticalRestored: material.flameOpticalNode === original,
      cacheKeyRestored: ownKey ? material.customProgramCacheKey === key : !Object.hasOwn(material, 'customProgramCacheKey') }; },
  };
}
function stencil(uvw, grid, life) {
  const p = uvw.map((v, a) => Math.min(grid[a] - 1, Math.max(0, v * grid[a] - .5))), base = p.map(Math.floor);
  const result = [];
  for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    const coord = [x, y, z].map((v, a) => Math.min(grid[a] - 1, base[a] + v));
    const i = (coord[2] * grid[1] + coord[1]) * grid[0] + coord[0];
    result.push({ coord, value: life[i] });
  }
  return result;
}
async function probe(c, alignment, positions, life, aligned, cleanup) {
  const e = c.engine, output = instancedArray(positions.length * 5, 'vec4');
  const pass = Fn(() => {
    const coord = vec3(0).toVar();
    positions.forEach((p, i) => If(instanceIndex.equal(i), () => { coord.assign(vec3(...p)); }));
    const world = coord.add(.5).div(vec3(...c.grid)).sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
    output.element(instanceIndex.mul(5)).assign(e.volumeMaterial.flameSampleNode({ positionRay: world }));
    output.element(instanceIndex.mul(5).add(1)).assign(vec4(e.volumeMaterial.flameOpticalNode({ positionRay: world }), 0, 0));
    output.element(instanceIndex.mul(5).add(2)).assign(vec4(alignment.original({ positionRay: world }), 0, 0));
    output.element(instanceIndex.mul(5).add(3)).assign(alignment.warpAt({ positionRay: world }));
    output.element(instanceIndex.mul(5).add(4)).assign(vec4(aligned ? alignment.effectiveAt(world) : alignment.baseAt(world), 0));
  })().compute(positions.length).setName('validation/lifetime-warp-alignment-samples');
  try {
    await c.compute(pass);
    const values = new Float32Array(await e.renderer.getArrayBufferAsync(output.value));
    check(values.length === positions.length * 20 && values.every(Number.isFinite), 'Invalid sampler receipt');
    return positions.map((position, i) => {
      const at = i * 20, opticalUVW = Array.from(values.slice(at + 16, at + 19));
      return { position, volume: Array.from(values.slice(at, at + 4)), optical: Array.from(values.slice(at + 4, at + 6)),
        originalOptical: Array.from(values.slice(at + 8, at + 10)), warp: Array.from(values.slice(at + 12, at + 16)),
        opticalUVW, lifeStencil: stencil(opticalUVW, c.grid, life) };
    });
  } finally {
    e.renderer.backend.destroyAttribute(output.value); cleanup.probeBuffersDestroyed++;
    pass.dispose(); cleanup.probePassesDisposed++;
  }
}
export async function captureLifetimeWarpAlignmentMatrix(c, target) {
  const e = c.engine;
  check(['safe', 'balanced'].includes(c.quality), 'Matrix limited to Safe and Balanced');
  check(e.controlsSnapshot.emissionReconstruction === false, 'Classical cache must be off');
  await advanceSourceLook(c, Math.round(target * 120 - e.simulationTime * 120));
  e.setFlameRenderOptions({ enabled: true, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
  check(e.getFlameRenderState().active, 'Lifetime optics unavailable');
  const before = await temperatureFieldHashes(c), controls = { ...c.controls }, clock = e.simulationTime,
    camera = e.getCameraPose(), seed = e.uRenderFrameIndex.value, threshold = e.uEmptySpaceDensityDetail.value;
  const material = e.volumeMaterial, originalNodes = [material.flameSampleNode, material.scatteringNode, material.scatteringEmissiveNode];
  const dye = await c.read(e.dyeA), life = await c.read(e.flameA), hot = [];
  for (let i = 0; i < c.n; i++) {
    const score = dye[i * 4 + 1] * life[i]; check(Number.isFinite(score), 'Nonfinite hot-cell score');
    if (score > 0 && (hot.length < 8 || score > hot[0].score)) {
      hot.push({ i, score }); hot.sort((a, b) => a.score - b.score); if (hot.length > 8) hot.shift();
    }
  }
  check(hot.length === 8 && life.every(Number.isFinite), 'Vacuous or invalid life field');
  const positions = hot.flatMap(({ i }) => {
    const p = [i % c.grid[0], Math.floor(i / c.grid[0]) % c.grid[1], Math.floor(i / (c.grid[0] * c.grid[1]))];
    return [[0, 0, 0], [.37, 0, 0], [0, .37, 0], [0, 0, .37]].map(offset => p.map((v, a) => v + offset[a]));
  });
  const alignment = createAlignment(c), driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  const samplers = [], records = [], cleanup = { probeBuffersDestroyed: 0, probePassesDisposed: 0 };
  await driver.freeze();
  try {
    for (const [mode, enabled] of [['original', false], ['aligned', true], ['return', false]]) {
      alignment.configure(enabled);
      samplers.push({ mode, values: await probe(c, alignment, positions, life, enabled, cleanup) });
    }
    for (const rayBudget of [128, c.profile.defaultRaySteps]) {
      Object.assign(c.controls, { raySteps: rayBudget }); e.applyControls({ ...c.controls }, false);
      check(e.controlsSnapshot.raySteps === rayBudget, 'Requested budget not applied');
      for (const [mode, enabled] of [['original', false], ['aligned', true], ['return', false]]) {
        alignment.configure(enabled); const shots = [];
        for (let i = 0; i < 2; i++) {
          let png, frame, calls;
          await driver.render(() => {
            e.uRenderFrameIndex.value = 202; frame = e.renderer.info.frame; const start = e.renderer.info.render.calls;
            e.renderPipeline.render(); calls = e.renderer.info.render.calls - start;
            png = e.canvas.toDataURL('image/png').split(',')[1];
          });
          await c.runtime.device.queue.onSubmittedWorkDone();
          check(calls >= 3 && e.uEmptySpaceDensityDetail.value === threshold, 'Stale frame or changed threshold');
          shots.push({ png, frame, calls });
        }
        records.push({ mode, rayBudget, shots, optics: e.getFlameRenderState(),
          budget: { requested: e.controlsSnapshot.raySteps, effective: e.lastEffectiveRaySteps,
            material: e.volumeMaterial.steps, scale: e.controlsSnapshot.renderScale } });
      }
    }
  } finally {
    alignment.configure(false); Object.assign(c.controls, controls); e.applyControls({ ...c.controls }, false);
    e.uRenderFrameIndex.value = seed; await driver.release();
  }
  const after = await temperatureFieldHashes(c);
  check(JSON.stringify(before) === JSON.stringify(after), 'Canonical fields changed');
  check(clock === e.simulationTime && JSON.stringify(camera) === JSON.stringify(e.getCameraPose()), 'Clock/camera changed');
  check(originalNodes.every((node, i) => node === [material.flameSampleNode, material.scatteringNode, material.scatteringEmissiveNode][i]), 'Dye or emission law changed');
  check(c.errors.length === 0, c.errors.join(';'));
  return { target, clock, camera, controls, threshold, opacity: e.uFlameOpacity.value, grid: c.grid,
    fieldHashesBefore: before, fieldHashesAfter: after, samplers, records,
    status: { ...alignment.status(), otherNodesPreserved: true, thresholdPreserved: e.uEmptySpaceDensityDetail.value === threshold,
      controlsRestored: JSON.stringify(c.controls) === JSON.stringify(controls), loopRestored: e.renderer.getAnimationLoop() === null,
      ...cleanup }, errors: [...c.errors] };
}
