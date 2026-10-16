import * as THREE from 'three/webgpu';
import { Fn, If, float, floatBitsToUint, instanceIndex, instancedArray,
  texture3D, textureStore, uint, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';

const check = (value, message) => { if (!value) throw new Error(message); };
export function enableLifetimeGridNodeTrace() { THREE.Node.captureStackTrace = true; }
export function createLifetimeEmissionGrid(c) {
  const e = c.engine, material = e.volumeMaterial;
  check(material?.flameSampleNode && material?.flameOpticalNode && material?.scatteringEmissiveNode,
    'Pinned material sampling/emission API absent');
  check(e.controlsSnapshot.emissionReconstruction === false, 'Classical cache must be off');
  const original = material.scatteringEmissiveNode;
  const sampleVolume = material.flameSampleNode, sampleOptical = material.flameOpticalNode;
  const scattering = material.scatteringNode, key = material.customProgramCacheKey;
  const hadOwnKey = Object.hasOwn(material, 'customProgramCacheKey');
  const ready = uniform(0), texture = new THREE.Storage3DTexture(...c.grid);
  texture.name = 'validation/lifetime-optical-gas-emission-linear-half-v1';
  texture.format = THREE.RGBAFormat; texture.type = THREE.HalfFloatType;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  const sample = texture3D(texture);
  // With optical mode active, zero optical extinction isolates the unchanged
  // fuel-film term of the original law. Only the difference is reconstructed.
  const film = ({ positionRay, volumeSample }) => original({ positionRay, volumeSample,
    flameOpticalSample: vec2(1, 0) });
  const full = world => original({ positionRay: world,
    volumeSample: sampleVolume({ positionRay: world }),
    flameOpticalSample: sampleOptical({ positionRay: world }) });
  const filmAt = world => film({ positionRay: world, volumeSample: sampleVolume({ positionRay: world }) });
  const gasAt = world => full(world).sub(filmAt(world));
  const invalid = n => floatBitsToUint(n).bitAnd(uint(0x7f800000)).equal(uint(0x7f800000));
  const pass = Fn(() => {
    const coord = e.getVoxelCoord(instanceIndex), uvw = e.coordToUVW(coord);
    const world = uvw.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
    const rgb = gasAt(world).toVar(), stored = vec4(rgb, 0).toVar();
    If(invalid(rgb.x).or(invalid(rgb.y)).or(invalid(rgb.z))
      .or(rgb.abs().x.greaterThan(65504)).or(rgb.abs().y.greaterThan(65504))
      .or(rgb.abs().z.greaterThan(65504)), () => stored.assign(vec4(0, 0, 0, 1)));
    textureStore(texture, coord, stored).toWriteOnly();
  })().compute(c.n).setName('validation/lifetime-gas-emission-grid');
  const reconstructed = Fn(({ positionRay, volumeSample, flameOpticalSample }) => {
    const result = vec3(0).toVar();
    const direct = () => original({ positionRay, volumeSample, flameOpticalSample });
    If(ready.lessThan(.5).or(e.uFlameOpticalActive.lessThan(.5)), () => { result.assign(direct()); })
      .Else(() => {
        const uvw = positionRay.sub(e.uVolumeCenter).div(e.uVolumeWorldSize).add(.5).clamp(0, 1);
        const cached = sample.sample(uvw).level(0).toVar();
        If(cached.a.greaterThan(0), () => { result.assign(direct()); })
          .Else(() => { result.assign(cached.rgb.add(film({ positionRay, volumeSample }))); });
      });
    return result;
  });
  let disposed = false, dispatches = 0, textureDisposals = 0, passDisposals = 0;
  texture.addEventListener('dispose', () => textureDisposals++);
  pass.addEventListener('dispose', () => passDisposals++);
  const restore = () => {
    material.scatteringEmissiveNode = original;
    if (hadOwnKey) material.customProgramCacheKey = key; else delete material.customProgramCacheKey;
    material.needsUpdate = true;
  };
  const rayAt = world => reconstructed({ positionRay: world,
    volumeSample: sampleVolume({ positionRay: world }),
    flameOpticalSample: sampleOptical({ positionRay: world }) });
  return { texture, sample, pass, full, filmAt, gasAt, rayAt, reconstructed, original,
    async build() {
      check(!disposed && e.volumeMaterial === material, 'Prototype no longer valid');
      check(e.uFlameOpticalActive.value === 1, 'Lifetime optical mode must be active');
      ready.value = 0; await c.compute(pass); ready.value = 1; dispatches++;
    },
    configure(enabled) {
      check(!disposed, 'Prototype disposed');
      if (!enabled) { restore(); return; }
      material.scatteringEmissiveNode = reconstructed;
      material.customProgramCacheKey = function () { return key.call(this) + ':validation-lifetime-emission-grid-v1'; };
      material.needsUpdate = true;
    },
    restore,
    status() { return { disposed, dispatches, textureDisposals, passDisposals,
      bytes: disposed ? 0 : c.n * 8, scatteringPreserved: material.scatteringNode === scattering,
      opticalSamplingPreserved: material.flameOpticalNode === sampleOptical,
      volumeSamplingPreserved: material.flameSampleNode === sampleVolume,
      canonicalRestored: material.scatteringEmissiveNode === original }; },
    dispose() { if (disposed) return; restore(); ready.value = 0; pass.dispose(); texture.dispose(); disposed = true; },
  };
}

export async function probeLifetimeGridCentres(c, field, hotCoordinates = []) {
  const e = c.engine, coordinates = [[0, 0, 0], c.grid.map(n => n - 1), c.grid.map(n => Math.floor(n / 2))];
  for (let i = 1; i <= 29 - hotCoordinates.length; i++) coordinates.push(c.grid.map((n, a) => (i * [7, 11, 13][a]) % n));
  coordinates.push(...hotCoordinates);
  const output = instancedArray(coordinates.length * 5, 'vec4');
  const probe = Fn(() => {
    const coord = vec3(0).toVar();
    coordinates.forEach((p, i) => If(instanceIndex.equal(i), () => coord.assign(vec3(...p))));
    const uvw = coord.add(.5).div(vec3(...c.grid)), world = uvw.sub(.5).mul(e.uVolumeWorldSize).add(e.uVolumeCenter);
    output.element(instanceIndex.mul(5)).assign(vec4(field.full(world), 0));
    output.element(instanceIndex.mul(5).add(1)).assign(vec4(field.filmAt(world), 0));
    output.element(instanceIndex.mul(5).add(2)).assign(vec4(field.gasAt(world), 0));
    output.element(instanceIndex.mul(5).add(3)).assign(field.sample.sample(uvw).level(0));
    output.element(instanceIndex.mul(5).add(4)).assign(vec4(field.rayAt(world), 0));
  })().compute(coordinates.length).setName('validation/lifetime-emission-centres');
  try {
    await c.compute(probe);
    const values = new Float32Array(await e.renderer.getArrayBufferAsync(output.value));
    return coordinates.map((coord, i) => ({ coord,
      full: Array.from(values.slice(i * 20, i * 20 + 3)),
      film: Array.from(values.slice(i * 20 + 4, i * 20 + 7)),
      gas: Array.from(values.slice(i * 20 + 8, i * 20 + 11)),
      cached: Array.from(values.slice(i * 20 + 12, i * 20 + 16)),
      reconstructedFull: Array.from(values.slice(i * 20 + 16, i * 20 + 19)) }));
  } finally { probe.dispose(); e.renderer.backend.destroyAttribute(output.value); }
}

export async function lifetimeEmissionNumericFixtures(c, kinds = ['film-only', 'warm-life', 'mixed-life', 'signed-finite', 'overflow', 'nonfinite']) {
  const e = c.engine, { markFlameOpticalFieldReady } = await import('/src/volume/engine/volumeFlameOpticalOps.ts');
  e.applyControls({ ...c.controls, compositeMode: 'transmittance', emissionReconstruction: false }, true);
  e.setFlameOptions({ enabled: true, lifespanSeconds: 1 });
  await c.runtime.device.queue.onSubmittedWorkDone();
  const original = e.volumeMaterial.scatteringEmissiveNode, threshold = e.uCoarseEmptyThreshold.value;
  e.uCoarseEmptyThreshold.value = -1;
  const tests = [];
  const finite = v => Number.isFinite(v) ? v : Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity';
  try {
    for (const kind of kinds) {
      e.volumeMaterial.scatteringEmissiveNode = original;
      c.seed(e.dyeA, kind === 'film-only' ? [.3, .5, 0, 1] : [.3, 4, 0, .25]);
      c.seed(e.velocityA, [0, 0, 0, 0]);
      c.seed(e.flameA, kind === 'film-only' ? 0 : kind === 'mixed-life'
        ? (x, y, z) => (x + y + z) % 2 ? .4 : 0 : .5);
      markFlameOpticalFieldReady(e);
      e.setFlameRenderOptions({ enabled: true, opacity: .9, brightness: 4,
        reconstruction: 'linear', depthMode: 'historical' });
      if (['signed-finite', 'overflow', 'nonfinite'].includes(kind)) {
        const zero = uniform(0), colour = kind === 'signed-finite' ? vec3(-250, 120, 3)
          : kind === 'overflow' ? vec3(100000, -100000, 1) : vec3(zero.div(zero));
        e.volumeMaterial.scatteringEmissiveNode = Fn(({ flameOpticalSample }) =>
          colour.mul(flameOpticalSample.y).add(vec3(.25, -.25, .0625)));
      }
      const field = createLifetimeEmissionGrid(c);
      let records, stats, inactive, status;
      try {
        await field.build(); records = await probeLifetimeGridCentres(c, field);
        const values = await c.read(field.texture);
        let nonfinite = 0, invalidFlags = 0, min = Infinity, max = -Infinity;
        for (let i = 0; i < values.length; i += 4) {
          invalidFlags += values[i + 3];
          for (let k = 0; k < 3; k++) {
            min = Math.min(min, values[i + k]); max = Math.max(max, values[i + k]);
            if (!Number.isFinite(values[i + k])) nonfinite++;
          }
        }
        stats = { n: c.n, values: values.length, nonfinite, invalidFlags, min, max };
        e.setFlameRenderOptions({ enabled: false });
        inactive = await probeLifetimeGridCentres(c, field);
      } finally { field.dispose(); status = field.status(); }
      for (const array of [records, inactive]) for (const record of array) {
        for (const key of ['full', 'film', 'gas', 'cached', 'reconstructedFull']) record[key] = record[key].map(finite);
      }
      tests.push({ kind, grid: c.grid, records, inactive, stats, status });
    }
  } finally {
    e.volumeMaterial.scatteringEmissiveNode = original; e.volumeMaterial.needsUpdate = true;
    e.uCoarseEmptyThreshold.value = threshold;
  }
  check(c.errors.length === 0, c.errors.join(';'));
  return { method: 'synthetic-lifetime-gas-film-half-fallback-fixtures-v1', tests,
    syntheticFields: true, physicalQualification: false, independentCpuLawOracle: false,
    errors: [...c.errors] };
}

export async function captureLifetimeEmissionGrid(c, target) {
  const e = c.engine;
  await advanceSourceLook(c, Math.round(target * 120 - e.simulationTime * 120));
  e.setFlameRenderOptions({ enabled: true, opacity: .9, brightness: 4,
    reconstruction: 'linear', depthMode: 'historical' });
  check(e.getFlameRenderState().active, 'Lifetime field unavailable');
  const before = await temperatureFieldHashes(c), clock = e.simulationTime, camera = e.getCameraPose();
  const controls = { ...c.controls }, seed = e.uRenderFrameIndex.value;
  const field = createLifetimeEmissionGrid(c), driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  const records = []; let centres, status;
  await driver.freeze();
  try {
    // Explicit phase only: select emitting cells so centre checks do not
    // accidentally consist entirely of empty space in a narrow jet.
    const dye = await c.read(e.dyeA), life = await c.read(e.flameA), hot = [];
    for (let i = 0; i < c.n; i++) {
      const score = dye[i * 4 + 1] * life[i];
      if (score > 0 && (hot.length < 8 || score > hot[0].score)) {
        hot.push({ i, score }); hot.sort((a, b) => a.score - b.score); if (hot.length > 8) hot.shift();
      }
    }
    check(hot.length === 8, 'Insufficient emitting cells');
    const hotCoordinates = hot.map(({ i }) => [i % c.grid[0], Math.floor(i / c.grid[0]) % c.grid[1],
      Math.floor(i / (c.grid[0] * c.grid[1]))]);
    await field.build(); centres = await probeLifetimeGridCentres(c, field, hotCoordinates);
    for (const rayBudget of [128, c.profile.defaultRaySteps]) {
      Object.assign(c.controls, { raySteps: rayBudget, emissionReconstruction: false });
      e.applyControls({ ...c.controls }, false);
      check(e.controlsSnapshot.raySteps === rayBudget, 'Requested ray budget not applied');
      for (const [mode, enabled] of [['original', false], ['linear', true], ['return', false]]) {
        field.configure(enabled); const shots = [];
        for (let i = 0; i < 2; i++) {
          let png, frame, calls;
          await driver.render(() => {
            e.uRenderFrameIndex.value = 202; frame = e.renderer.info.frame;
            const start = e.renderer.info.render.calls;
            e.renderPipeline.render(); calls = e.renderer.info.render.calls - start;
            png = e.canvas.toDataURL('image/png').split(',')[1];
          });
          await c.runtime.device.queue.onSubmittedWorkDone(); check(calls >= 3, 'Cached render');
          shots.push({ png, frame, calls });
        }
        records.push({ mode, enabled, rayBudget, shots, opticalState: e.getFlameRenderState(),
          budget: { requested: e.controlsSnapshot.raySteps, effective: e.lastEffectiveRaySteps,
            material: e.volumeMaterial.steps, scale: e.controlsSnapshot.renderScale } });
      }
    }
  } finally {
    field.dispose(); status = field.status();
    Object.assign(c.controls, controls); e.applyControls({ ...c.controls }, false);
    e.uRenderFrameIndex.value = seed; await driver.release();
  }
  const after = await temperatureFieldHashes(c);
  check(JSON.stringify(before) === JSON.stringify(after), 'Canonical fields changed');
  check(e.simulationTime === clock && JSON.stringify(camera) === JSON.stringify(e.getCameraPose()), 'Clock/camera changed');
  check(c.errors.length === 0, c.errors.join(';'));
  return { target, clock, camera, controls, grid: c.grid, fieldHashesBefore: before, fieldHashesAfter: after,
    centres, records, status, loopRestored: e.renderer.getAnimationLoop() === null, errors: [...c.errors] };
}
