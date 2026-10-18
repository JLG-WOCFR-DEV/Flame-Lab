import * as THREE from 'three/webgpu';
import { float, vec2, vec4, texture, fract, screenCoordinate, interleavedGradientNoise, saturation } from 'three/tsl';
import { afterImage } from 'three/addons/tsl/display/AfterimageNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { temporalMean } from './TemporalMeanNode.mjs';
import { FrozenRendererFrames } from '/src/volume/frozenRendererFrames.ts';
import { advanceSourceLook } from './source-look-calibration-probes.mjs';
import { temperatureFieldHashes } from './jet-temperature-reconstruction-probes.mjs';

const check = (value, message) => { if (!value) throw Error(message); };

// Mirror the current composite and downstream bloom/tone graph. The mirror
// must render byte-identically to the untouched pipeline before interpretation.
function beautyNode(e) {
  const volume = e.blurredVolumePass || e.volumePass;
  if (e.controlsSnapshot.compositeMode === 'transmittance') {
    const color = vec4(saturation(volume.rgb, e.uSaturation), volume.a);
    return vec4(e.scenePass.rgb.mul(float(1).sub(color.a).clamp(0, 1)).add(color.rgb), 1);
  }
  const adjusted = vec4(saturation(volume.rgb, e.uSaturation), volume.a).mul(.36);
  return e.scenePass.mul(1.18).max(adjusted.mul(.5)).add(adjusted);
}

function qaOutput(e, history) {
  let beauty = beautyNode(e), temporal, light;
  if (history === 'mean') { temporal = temporalMean(beauty, .84); beauty = temporal; }
  if (history === 'after-image') { temporal = afterImage(beauty, float(.84)); beauty = temporal; }
  let output = beauty;
  if (e.controlsSnapshot.bloom && e.controlsSnapshot.bloomStrength > .02) {
    light = bloom(beauty); light.setResolutionScale(.25);
    light.threshold.value = e.controlsSnapshot.bloomThreshold;
    light.strength.value = e.controlsSnapshot.bloomStrength;
    light.radius.value = e.controlsSnapshot.bloomRadius;
    output = beauty.add(light);
  }
  check(!e.controlsSnapshot.sharpen, 'Held pilot excludes RCAS');
  output = vec4(output.rgb.sub(.5).mul(e.uToneContrast).add(.5).add(e.uToneLift).max(0), output.a);
  if (temporal) check(temporal.textureNode.isRTTNode && temporal.textureNode.renderTarget && temporal.textureNode._quadMesh?.material, 'Pinned RTT ownership API absent');
  return { output, temporal, light, input: temporal?.textureNode };
}

function temporalOffset(e, quality) {
  const tile = e.blueNoiseTexture.image.width;
  check(Number.isInteger(tile) && tile > 0, 'Blue-noise dimensions unavailable');
  const scroll = vec2(e.uRenderFrameIndex.mul(.7548776662466927), e.uRenderFrameIndex.mul(.5698402909980532));
  const noise = texture(e.blueNoiseTexture, fract(screenCoordinate.xy.div(tile).add(scroll))).r;
  return quality === 'safe' ? noise.mul(.4) : fract(noise.mul(.9).add(interleavedGradientNoise(screenCoordinate).mul(.1)));
}

export async function captureTemporalGrainHeld(c, target = 3) {
  const e = c.engine, material = e.volumeMaterial;
  check(['safe', 'balanced'].includes(c.quality), 'Unsupported pilot profile');
  check(!e.controlsSnapshot.temporalDenoise && !e.controlsSnapshot.emissionReconstruction, 'Existing temporal/cache must be off');
  await advanceSourceLook(c, Math.round(target * 120 - e.simulationTime * 120));
  e.setFlameRenderOptions({ enabled: true, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
  const controls = { ...c.controls }, clock = e.simulationTime, camera = e.getCameraPose();
  const before = await temperatureFieldHashes(c), savedSeed = e.uRenderFrameIndex.value;
  const originalOffset = material.offsetNode, originalKey = material.customProgramCacheKey;
  const ownKey = Object.hasOwn(material, 'customProgramCacheKey');
  const protectedNodes = [material.flameSampleNode, material.flameOpticalNode, material.scatteringNode, material.scatteringEmissiveNode];
  const candidateOffset = temporalOffset(e, c.quality);
  const driver = new FrozenRendererFrames(e.renderer, () => e.disposed || e.gpuDeviceLost);
  const records = [], cleanup = { temporalNodesDisposed: 0, bloomNodesDisposed: 0, meanDisposedOnce: 0, inputTargetsDisposed: 0, inputMaterialsDisposed: 0 };
  const budget = c.profile.defaultRaySteps, startSeed = 202, length = 64;
  let originalOutput;
  await driver.freeze();
  try {
    Object.assign(c.controls, { raySteps: budget }); e.applyControls({ ...c.controls }, false);
    originalOutput = e.renderPipeline.outputNode;
    const modes = [
      { id: 'original', native: true },
      { id: 'mirror-static', history: 'none' },
      { id: 'static-mean', history: 'mean' },
      { id: 'temporal-single', history: 'none', moving: true },
      { id: 'temporal-mean', history: 'mean', moving: true },
      { id: 'temporal-after-image', history: 'after-image', moving: true },
      { id: 'dense-reference', native: true, dense: true },
      { id: 'return', native: true },
    ];
    for (const mode of modes) {
      const requested = mode.dense ? 128 : budget;
      Object.assign(c.controls, { raySteps: requested }); e.applyControls({ ...c.controls }, false);
      material.offsetNode = mode.moving ? candidateOffset : originalOffset;
      if (mode.moving) material.customProgramCacheKey = function () { return originalKey.call(this) + ':qa-temporal-grain-offset-v1'; };
      else if (ownKey) material.customProgramCacheKey = originalKey; else delete material.customProgramCacheKey;
      material.needsUpdate = true;
      const shots = [];
      for (let repeat = 0; repeat < 2; repeat++) {
        const graph = mode.native ? null : qaOutput(e, mode.history);
        e.renderPipeline.outputNode = graph?.output || originalOutput; e.renderPipeline.needsUpdate = true;
        const frames = [], calls = [];
        let png;
        try {
          if (graph?.temporal) {
            await driver.render(() => { e.uRenderFrameIndex.value = startSeed; e.renderPipeline.render(); });
            if (mode.history === 'mean') graph.temporal.resetHistory();
            else {
              const targetBefore = e.renderer.getRenderTarget(), color = e.renderer.getClearColor(new THREE.Color()).clone(), alpha = e.renderer.getClearAlpha();
              try { e.renderer.setRenderTarget(graph.temporal._oldRT); e.renderer.setClearColor(0, 0); e.renderer.clear(); }
              finally { e.renderer.setRenderTarget(targetBefore); e.renderer.setClearColor(color, alpha); }
            }
          }
          const count = graph?.temporal || mode.moving ? length : 1;
          for (let index = 0; index < count; index++) {
            await driver.render(() => {
              e.uRenderFrameIndex.value = startSeed + (mode.moving ? index : 0);
              frames.push(e.renderer.info.frame); const start = e.renderer.info.render.calls;
              e.renderPipeline.render(); calls.push(e.renderer.info.render.calls - start);
              if (index === count - 1) png = e.canvas.toDataURL('image/png').split(',')[1];
            });
          }
          await c.runtime.device.queue.onSubmittedWorkDone();
          check(calls.every(n => n >= 3), 'Stale frame');
          shots.push({ png, frames, calls, seedStart: startSeed, seedEnd: e.uRenderFrameIndex.value,
            history: graph?.temporal ? { width: graph.temporal._oldRT.width, height: graph.temporal._oldRT.height, type: graph.temporal._oldRT.texture.type } : null });
        } finally {
          e.renderPipeline.outputNode = originalOutput; e.renderPipeline.needsUpdate = true;
          if (graph?.temporal) { graph.temporal.dispose(); cleanup.temporalNodesDisposed++; if (mode.history === 'mean') { check(graph.temporal.disposeCalls === 1, 'Mean disposed twice'); cleanup.meanDisposedOnce++; } }
          if (graph?.light) { graph.light.dispose(); cleanup.bloomNodesDisposed++; }
          if (graph?.input) { graph.input.renderTarget.dispose(); graph.input._quadMesh.material.dispose(); cleanup.inputTargetsDisposed++; cleanup.inputMaterialsDisposed++; }
        }
      }
      records.push({ mode: mode.id, moving: Boolean(mode.moving), history: mode.history || 'none', shots,
        canvas: [e.canvas.width, e.canvas.height], budget: { requested, effective: e.lastEffectiveRaySteps, material: material.steps, scale: e.controlsSnapshot.renderScale } });
    }
  } finally {
    material.offsetNode = originalOffset;
    if (ownKey) material.customProgramCacheKey = originalKey; else delete material.customProgramCacheKey;
    material.needsUpdate = true;
    e.renderPipeline.outputNode = originalOutput; e.renderPipeline.needsUpdate = true;
    Object.assign(c.controls, controls); e.applyControls({ ...c.controls }, false);
    e.uRenderFrameIndex.value = savedSeed; await driver.release();
  }
  const after = await temperatureFieldHashes(c);
  check(JSON.stringify(before) === JSON.stringify(after), 'Held canonical fields changed');
  check(clock === e.simulationTime && JSON.stringify(camera) === JSON.stringify(e.getCameraPose()), 'Clock/camera changed');
  check(protectedNodes.every((node, i) => node === [material.flameSampleNode, material.flameOpticalNode, material.scatteringNode, material.scatteringEmissiveNode][i]), 'Protected sampler changed');
  check(c.errors.length === 0, c.errors.join(';'));
  return { method: 'fixed-field-equal-budget-temporal-ray-grain-comparison-v1', target, clock, camera, controls, grid: c.grid,
    fieldHashesBefore: before, fieldHashesAfter: after, records, cleanup,
    restored: { offset: material.offsetNode === originalOffset, cacheKey: ownKey ? material.customProgramCacheKey === originalKey : !Object.hasOwn(material, 'customProgramCacheKey'),
      otherSamplers: true, controls: JSON.stringify(c.controls) === JSON.stringify(controls), rendererLoop: e.renderer.getAnimationLoop() === null },
    scope: { heldFields: true, nativeUi: false, normalMotionQualified: false, costMeasured: false, physicalQualification: false, defaultPromoted: false }, errors: [...c.errors] };
}
