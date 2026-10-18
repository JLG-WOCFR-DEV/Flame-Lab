import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4 } from 'three/tsl';
import { RayPairLightingModel, RayPairVolumeMaterial } from './RayPairLightingModel.ts';
import { SAFE_SPATIAL_JITTER } from '/src/volume/engine/volumeRenderOps.ts';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';
const check = (v, m) => { if (!v) throw new Error(m); };
export const gaussSites = [.5 - Math.sqrt(3) / 6, .5 + Math.sqrt(3) / 6];

export function createRayPair(c) {
  const e = c.engine, material = e.volumeMaterial;
  check(material.flameCompositeMode === 'transmittance' && typeof material.setupLightingModel === 'function', 'Pinned lighting API absent');
  const setup = material.setupLightingModel, ownSetup = Object.hasOwn(material, 'setupLightingModel');
  const key = material.customProgramCacheKey, ownKey = Object.hasOwn(material, 'customProgramCacheKey'), offset = material.offsetNode;
  const other = [material.flameSampleNode, material.flameOpticalNode, material.scatteringNode, material.scatteringEmissiveNode];
  const range = c.profile.cheapVolumeSampling ? SAFE_SPATIAL_JITTER : 1;
  const restore = () => {
    if (ownSetup) material.setupLightingModel = setup; else delete material.setupLightingModel;
    if (ownKey) material.customProgramCacheKey = key; else delete material.customProgramCacheKey;
    material.offsetNode = offset;
    for (const name of ['flamePairSites', 'flamePairOffsetRange', 'flamePairJitterSpan']) delete material[name];
    material.needsUpdate = true;
  };
  return { configure(mode) {
    restore();
    if (mode === 'midpoint-pair' || mode === 'gauss-pair') {
      material.flamePairSites = mode === 'midpoint-pair' ? [.25, .75] : gaussSites;
      material.flamePairOffsetRange = range; material.flamePairJitterSpan = .1;
      material.setupLightingModel = () => new RayPairLightingModel();
    } else if (mode === 'matched-double') {
      material.offsetNode = offset.div(range).clamp(0, 1).mul(.2).add(.4);
    } else check(mode === 'original' || mode === 'double' || mode === 'return', 'Invalid pair mode');
    if (!['original', 'return', 'double'].includes(mode)) material.customProgramCacheKey = function () {
      return key.call(this) + ':validation-ray-pair:' + mode; };
    material.needsUpdate = true;
  }, restore, status() { return { setupRestored: material.setupLightingModel === setup, offsetRestored: material.offsetNode === offset,
    keyRestored: ownKey ? material.customProgramCacheKey === key : !Object.hasOwn(material, 'customProgramCacheKey'),
    otherNodesPreserved: other.every((n, i) => n === [material.flameSampleNode, material.flameOpticalNode, material.scatteringNode, material.scatteringEmissiveNode][i]) }; } };
}

export async function rayPairNumeric(c) {
  const renderer = c.engine.renderer;
  check(typeof renderer.readRenderTargetPixelsAsync === 'function', 'Pinned float target read API absent');
  const target = new THREE.RenderTarget(33, 33, { type: THREE.FloatType, depthBuffer: false, samples: 0 });
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(45, 1, .1, 20);
  camera.position.set(0, 0, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const material = new RayPairVolumeMaterial({ side: THREE.BackSide, blending: THREE.NoBlending,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  material.flameCompositeMode = 'transmittance'; material.steps = 8; material.offsetNode = float(.5);
  material.flameBoundsMinNode = vec3(-1); material.flameBoundsMaxNode = vec3(1);
  material.flameOpticalActiveNode = float(1);
  const geometry = new THREE.BoxGeometry(2, 2, 2), mesh = new THREE.Mesh(geometry, material); scene.add(mesh);
  const previousTarget = renderer.getRenderTarget(), colour = renderer.getClearColor(new THREE.Color()).clone(), alpha = renderer.getClearAlpha();
  const driver = new FrozenRendererFrames(renderer, () => c.engine.disposed || c.engine.gpuDeviceLost);
  const records = []; let targetDisposed = 0, materialDisposed = 0, geometryDisposed = 0;
  target.addEventListener('dispose', () => targetDisposed++); material.addEventListener('dispose', () => materialDisposed++);
  geometry.addEventListener('dispose', () => geometryDisposed++);
  await driver.freeze();
  try {
    for (const field of ['constant', 'quadratic']) for (const sigma of [0, .2, 2]) for (const mode of ['midpoint8', 'midpoint-pair4', 'gauss-pair4']) {
      material.steps = mode === 'midpoint8' ? 8 : 4;
      material.flamePairSites = mode === 'midpoint8' ? null : mode === 'midpoint-pair4' ? [.25, .75] : gaussSites;
      material.flamePairJitterSpan = 0; material.flamePairOffsetRange = 1;
      material.flameSampleNode = Fn(() => vec4(0));
      material.flameOpticalNode = Fn(() => vec2(1, sigma));
      material.scatteringNode = Fn(() => vec3(0));
      material.scatteringEmissiveNode = Fn(({ positionRay }) => vec3(2, 1, .5).mul(field === 'constant' ? 1 : positionRay.z.mul(positionRay.z).add(1)));
      material.customProgramCacheKey = () => 'validation-ray-pair-numeric:' + field + ':' + sigma + ':' + mode;
      material.needsUpdate = true;
      const shots = [];
      for (let i = 0; i < 2; i++) {
        await driver.render(() => { renderer.setRenderTarget(target); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, camera); });
        const rgba = await renderer.readRenderTargetPixelsAsync(target, 16, 16, 1, 1);
        check(rgba instanceof Float32Array && rgba.length === 4 && rgba.every(Number.isFinite), 'Unexpected float attachment read format');
        shots.push(Array.from(rgba));
      }
      records.push({ field, sigma, mode, length: 2, macroSteps: material.steps, maxSamples: 8, shots });
    }
  } finally {
    renderer.setRenderTarget(previousTarget); renderer.setClearColor(colour, alpha); await driver.release();
    scene.remove(mesh); target.dispose(); material.dispose(); geometry.dispose();
  }
  check(c.errors.length === 0, c.errors.join(';'));
  return { records, cleanup: { targetDisposed, materialDisposed, geometryDisposed },
    scope: { syntheticEmissionLaw: true, actualLightingShaderRendered: true, selectedFloatAttachmentPixels: true, physicalQualification: false } };
}

export async function captureRayPair(c, target) {
  const e = c.engine; await advanceSourceLook(c, Math.round(target * 120 - e.simulationTime * 120));
  e.setFlameRenderOptions({ enabled: true, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
  const controls = { ...c.controls }, clock = e.simulationTime, camera = e.getCameraPose(), before = await temperatureFieldHashes(c);
  const seed = e.uRenderFrameIndex.value, pair = createRayPair(c), driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  const records = [], base = c.profile.defaultRaySteps;
  await driver.freeze();
  try {
    for (const mode of ['original', 'double', 'matched-double', 'midpoint-pair', 'gauss-pair', 'return']) {
      const paired = mode.endsWith('-pair'), steps = mode.includes('double') ? base * 2 : base;
      c.controls = { ...c.controls, raySteps: steps }; e.applyControls(c.controls, false); pair.configure(mode);
      const shots = [];
      for (let i = 0; i < 2; i++) {
        let png, frame, calls;
        await driver.render(() => { e.uRenderFrameIndex.value = 202; frame = e.renderer.info.frame;
          const start = e.renderer.info.render.calls; e.renderPipeline.render(); calls = e.renderer.info.render.calls - start;
          png = e.canvas.toDataURL('image/png').split(',')[1]; });
        await c.runtime.device.queue.onSubmittedWorkDone(); check(calls >= 3, 'Stale pair frame'); shots.push({ png, frame, calls });
      }
      records.push({ mode, paired, requestedSteps: steps, effectiveSteps: e.lastEffectiveRaySteps, materialSteps: e.volumeMaterial.steps,
        maxSamples: steps * (paired ? 2 : 1), shots, targets: { scene: [e.scenePass.renderTarget.width, e.scenePass.renderTarget.height],
          volume: [e.volumePass.renderTarget.width, e.volumePass.renderTarget.height] }, optics: e.getFlameRenderState() });
    }
  } finally { pair.restore(); c.controls = controls; e.applyControls(c.controls, false); e.uRenderFrameIndex.value = seed; await driver.release(); }
  const after = await temperatureFieldHashes(c);
  check(JSON.stringify(before) === JSON.stringify(after) && e.simulationTime === clock && JSON.stringify(e.getCameraPose()) === JSON.stringify(camera), 'Pair capture changed held state');
  return { target, clock, camera, records, fieldHashesBefore: before, fieldHashesAfter: after, status: pair.status(), errors: [...c.errors] };
}
