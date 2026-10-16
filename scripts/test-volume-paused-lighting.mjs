import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Object3D, PointLight, Vector3 } from 'three';

// Actual interactive-loop call site and actual emitter-light update. Stop
// immediately after lighting: no renderer/device or volume readback is used.
const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const proto = VolumeFireEngine.prototype, stopped = Symbol('stop-before-render');
  const root = new Object3D(); root.position.set(0, 1, 0); root.updateMatrixWorld(true);
  const record = { root, worldCenter: new Vector3(0, 1, 0), previousPosition: new Vector3(0, 1, 0),
    velocity: new Vector3(), pointLight: new PointLight(0xffaa55, 2.75), envelope: 1,
    settings: { temperature: 8.34, smokeDensity: 11.02 }, emissiveMaterials: [] };
  let controls = { ...DEFAULT_VOLUME_CONTROLS, paused: true, emissionEnabled: false,
    simulationSpeed: 1, pressureIterations: 2 };
  let loop, passedDelta;
  const host = { ownsRenderer: true, assertAlive() {}, running: false,
    renderer: { setAnimationLoop(callback) { loop = callback; } },
    applyControls() {}, syncOrbitDampingToMotionPreference() {},
    orbitControls: { update() { return false; } }, cameraNavigator: null,
    updateCameraFollowEmitter() { return false; }, clampCameraAboveGround() { return false; },
    emitters: new Map([['source', record]]), emitterTemporaryPosition: new Vector3(),
    updateEmitterSpatialMetadata() {}, updateEmitterUniforms() {},
    updateTemporalUniforms() {}, updateCollisionMotionUniforms() {},
    processEmitterTimeline() {}, applyScriptedRigidMotionAtTime() {}, encodeSimulationStep() { return 0; },
    frameIntervalSamples: [], previousFrameTime: 0, simulationTime: 4, accumulator: 0,
    droppedSimulationSeconds: 0, overloadFrames: 0,
    interactionFillLight: new PointLight(0xffffff, 1.25),
    updateEmitterLighting(liveControls, delta) {
      passedDelta = delta;
      return proto.updateEmitterLighting.call(this, liveControls, delta);
    },
    updateInteractionParticles() { throw stopped; },
  };
  proto.start.call(host, () => controls, () => {});
  assert.equal(typeof loop, 'function');
  const frame = time => assert.throws(() => loop(time), error => error === stopped);
  for (let i = 1; i <= 30; i++) frame(i * 1000 / 60);
  assert.equal(record.pointLight.intensity, 2.75, 'Pause must retain a cut source light across real frames');
  assert.equal(host.interactionFillLight.intensity, 1.25, 'Pause must retain the released gesture fill light');
  assert.equal(passedDelta, 0, 'Paused interactive presentation has no elapsed lighting time');
  controls = { ...controls, paused: false };
  frame(31 * 1000 / 60);
  assert(Math.abs(record.pointLight.intensity - 2.75 * Math.exp(-4 / 60)) < 1e-12,
    'Resume retains the existing exponential light decay');
  assert(Math.abs(passedDelta - 1 / 60) < 1e-12);
  assert(Math.abs(host.interactionFillLight.intensity - 1.25 * Math.exp(-5 / 60)) < 1e-12,
    'Resume retains the existing gesture-light decay');
  controls = { ...controls, paused: true, emissionEnabled: true, pointLightIntensity: 3.4 };
  frame(32 * 1000 / 60);
  assert.equal(record.pointLight.intensity, 3.4, 'A paused author edit still updates an active source light');
  console.log(JSON.stringify({ status: 'pass', method: 'interactive-paused-emitter-light-v1',
    pausedFrames: 30, scope: 'actual start-loop caller and emitter-light method; CPU lighting state, native pixel proof separate' }));
} finally { await vite.close(); }
