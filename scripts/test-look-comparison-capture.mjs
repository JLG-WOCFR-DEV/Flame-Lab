import assert from 'node:assert/strict';
import { FrozenRendererFrames } from '../src/volume/frozenRendererFrames.ts';
import { readFile } from 'node:fs/promises';
import {
  LOOK_SNAPSHOT_METHOD,
  createLookFingerprint,
  createLookSnapshot,
} from '../src/diagnostics/lookSnapshot.ts';
import { sha256Hex } from '../src/scene/checksum.ts';
import { createVolumeOperationCoordinator } from '../src/operations/volumeOperationCoordinator.ts';
import {
  LOOK_COMPARISON_OPERATION,
  LookComparisonCaptureError,
  captureLookComparisonBlobPair,
} from '../src/volume/lookComparisonCapture.ts';

const source = await readFile(new URL('../src/volume/lookComparisonCapture.ts', import.meta.url), 'utf8');
const engineSource = await readFile(new URL('../src/volume/VolumeFireEngine.ts', import.meta.url), 'utf8');
assert.doesNotMatch(source, /captureHighQualityFrameBlob|captureFrameBlob|applyLookSnapshot/);
assert.match(engineSource, /captureLookComparisonBlobPair/);
assert.match(engineSource, /runLookComparisonCapture/);
const loopStart = engineSource.indexOf('this.renderer.setAnimationLoop');
const loopGuard = engineSource.indexOf('lookComparisonCaptureInProgress', loopStart);
const loopApply = engineSource.indexOf('this.applyControls(controls);', loopStart);
assert.ok(loopStart >= 0 && loopGuard >= 0 && loopApply >= 0 && loopGuard < loopApply);

const baseControls = {
  qualityPolicy: 'fixed',
  raySteps: 24,
  renderScale: 0.58,
  denoise: false,
  denoiseStrength: 0.28,
  denoiseMode: 'bilateral',
  temporalDenoise: false,
  temporalDenoiseDamp: 0.84,
  sharpen: false,
  sharpenAmount: 0.45,
  toneLut: 0.5,
  bloom: true,
  bloomStrength: 0.045,
  bloomRadius: 0.65,
  bloomThreshold: 0.55,
  fireIntensity: 28,
  glowSpread: 3.6,
  shadowAbsorption: 2.2,
  shadowAmbient: 0.18,
  asymmetry: 0.05,
  powderStrength: 0.35,
  multiScattering: 0.28,
  saturation: 1.05,
  fireHue: -6,
  fireColorMode: 'ramp',
  blackbodyTemperatureK: 1900,
  compositeMode: 'legacy',
  fireStartColor: '#ffd27a',
  fireMidColor: '#e85a10',
  fireEndColor: '#8a1200',
  exposure: 1.25,
  pointLightIntensity: 3.2,
  keyLightIntensity: 420,
};

function slot(label, patch = {}) {
  return createLookSnapshot({
    controls: { ...baseControls, ...patch },
    label,
    capturedAt: '2026-09-08T18:00:00.000Z',
  });
}

function request(overrides = {}) {
  return {
    backend: 'volume-3d',
    runtimeReady: true,
    debugView: 'beauty',
    pointerActive: false,
    collisionStatus: 'disabled',
    live: createLookFingerprint(baseControls),
    slotA: slot('A'),
    slotB: slot('B', { bloomStrength: 0.2 }),
    qualityProfileRequested: 'safe',
    qualityProfileEffective: 'safe',
    seed: 0x464c,
    canvas: { width: 1280, height: 720, devicePixelRatio: 1 },
    camera: {
      position: [0, 1, 4],
      target: [0, 0.4, 0],
      projection: 'perspective',
      fovOrSize: 35,
      near: 0.1,
      far: 40,
    },
    ...overrides,
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeHost(options = {}) {
  const state = {
    locked: false,
    disposed: false,
    deviceLost: false,
    generation: 1,
    invalid: null,
    frozen: false,
    restored: 0,
    suspended: null,
    storeMutations: 0,
    simulationSteps: 0,
    cameraMoves: 0,
    textureChanges: 0,
    allocations: 0,
    renders: 0,
    applied: [],
    queueGate: options.queueGate ?? null,
    renderGate: options.renderGate ?? null,
    encodeA: options.encodeA ?? (async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })),
    encodeB: options.encodeB ?? (async () => new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' })),
    restoreImpl: options.restoreImpl ?? null,
    encodeCount: 0,
    previousFrameTime: 16,
    slots: { a: 'kept', b: 'kept' },
  };

  const host = {
    state,
    acquireEngineLock() {
      if (state.locked) return false;
      state.locked = true;
      return true;
    },
    releaseEngineLock() {
      state.locked = false;
    },
    isDisposed() { return state.disposed; },
    isDeviceLost() { return state.deviceLost; },
    generation() { return state.generation; },
    snapshotRestorableState() { return { label: 'live' }; },
    freeze() { state.frozen = true; },
    async waitSubmittedCommands() {},
    applyLook(_admission, side) {
      state.applied.push(side);
    },
    render() {
      if (!state.frozen) state.cameraMoves += 1;
      state.renders += 1;
      if (state.renderGate) return state.renderGate.promise;
    },
    async waitForQueue() {
      if (state.queueGate) await state.queueGate.promise;
    },
    async encodePng() {
      state.allocations += 1;
      state.encodeCount += 1;
      return state.encodeCount === 1 ? state.encodeA() : state.encodeB();
    },
    restore() {
      if (state.restoreImpl) state.restoreImpl();
      state.frozen = false;
      state.restored += 1;
    },
    suspendUntilRecovery(reason) { state.suspended = reason; },
    markInvalid(reason) { state.invalid = reason; },
    invalidReason() { return state.invalid; },
    clearPreviousFrameTime() { state.previousFrameTime = undefined; },
    async hashPng(blob) { return sha256Hex(blob); },
    simulationTimeSeconds() { return 1.5; },
    engineGeneration() { return 4; },
    sceneRevision() { return 2; },
    collisionRevision() { return { available: false, reason: 'collision-disabled' }; },
    storeMutations() { return state.storeMutations; },
    simulationSteps() { return state.simulationSteps; },
  };
  return host;
}

function environment() {
  return {
    os: { available: false, reason: 'os-unavailable' },
    gpu: { available: false, reason: 'gpu-unavailable' },
    driver: { available: false, reason: 'driver-unavailable' },
    browser: { available: false, reason: 'browser-unavailable' },
  };
}

const happyCoordinator = createVolumeOperationCoordinator();
const happyHost = createFakeHost();
const happy = await captureLookComparisonBlobPair({
  coordinator: happyCoordinator,
  host: happyHost,
  request: request(),
  pairId: 'pair-same-protocol',
  generatedAt: '2026-09-08T18:02:00.000Z',
  build: null,
  environment: environment(),
});
assert.equal(happyCoordinator.getActive(), null);
assert.equal(happyHost.state.locked, false);
assert.equal(happyHost.state.restored, 1);
assert.equal(happyHost.state.applied.join(''), 'ab');
assert.equal(happyHost.state.simulationSteps, 0);
assert.equal(happyHost.storeMutations(), 0);
assert.equal(happyHost.state.slots.a, 'kept');
assert.equal(happy.sidecar.quality.seed, 0x464c);
assert.equal(happy.sidecar.canvas.width, 1280);
assert.equal(happy.sidecar.canvas.height, 720);
assert.ok(happy.blobA.size > 0);
assert.ok(happy.blobB.size > 0);
assert.notEqual(happy.sidecar.png.a.sha256, happy.sidecar.png.b.sha256);
assert.equal(happyHost.state.previousFrameTime, undefined);

const sameBlob = new Blob([new Uint8Array([9, 9, 9])], { type: 'image/png' });
const sameHost = createFakeHost({
  encodeA: async () => sameBlob,
  encodeB: async () => sameBlob,
});
const samePair = await captureLookComparisonBlobPair({
  coordinator: createVolumeOperationCoordinator(),
  host: sameHost,
  request: request({ slotB: slot('A-copy') }),
  pairId: 'pair-same-a',
  generatedAt: '2026-09-08T18:03:00.000Z',
  build: null,
  environment: environment(),
});
assert.equal(samePair.sidecar.quality.seed, 0x464c);
assert.equal(samePair.sidecar.canvas.width, 1280);
assert.equal(samePair.sidecar.canvas.height, 720);
assert.equal(samePair.sidecar.png.a.sha256, samePair.sidecar.png.b.sha256);
assert.equal(sameHost.storeMutations(), 0);
assert.equal(sameHost.state.slots.a, 'kept');
assert.equal(sameHost.state.slots.b, 'kept');

// A renderer-frame capture is asynchronous. Queue wait and toBlob must not
// run while the frame is still pending.
const renderGate = deferred();
const renderWaitHost = createFakeHost({ renderGate });
const renderWaitCoordinator = createVolumeOperationCoordinator();
const renderWaitPair = captureLookComparisonBlobPair({
  coordinator: renderWaitCoordinator, host: renderWaitHost, request: request(),
  pairId: 'pair-await-render-frame', build: null, environment: environment(),
});
await new Promise(resolve => setTimeout(resolve, 10));
assert.equal(renderWaitHost.state.renders, 1);
assert.equal(renderWaitHost.state.encodeCount, 0, 'no PNG before the renderer frame completes');
assert.equal(renderWaitHost.state.applied.join(''), 'a');
assert.equal(renderWaitHost.state.locked, true);
renderGate.resolve();
await renderWaitPair;
assert.equal(renderWaitHost.state.restored, 1);
assert.equal(renderWaitCoordinator.getActive(), null);

const gate = deferred();
const midCoordinator = createVolumeOperationCoordinator();
const midHost = createFakeHost({ queueGate: gate });
const midPromise = captureLookComparisonBlobPair({
  coordinator: midCoordinator,
  host: midHost,
  request: request(),
  pairId: 'pair-mid-await',
  build: null,
  environment: environment(),
});
await new Promise((resolve) => setTimeout(resolve, 10));
assert.equal(midCoordinator.getActive()?.kind, LOOK_COMPARISON_OPERATION);
assert.equal(midHost.state.simulationSteps, 0);
assert.equal(midHost.state.cameraMoves, 0);
assert.equal(midHost.state.textureChanges, 0);
assert.equal(midCoordinator.tryBegin('scene'), null, 'un seul token pendant l’await');
gate.resolve();
await midPromise;

const busyCoordinator = createVolumeOperationCoordinator();
assert.ok(busyCoordinator.tryBegin('scene'));
const busyHost = createFakeHost();
await assert.rejects(
  () => captureLookComparisonBlobPair({
    coordinator: busyCoordinator,
    host: busyHost,
    request: request(),
    pairId: 'pair-busy',
    build: null,
    environment: environment(),
  }),
  (error) => error instanceof LookComparisonCaptureError && error.code === 'busy',
);
assert.equal(busyHost.state.allocations, 0);
assert.equal(busyHost.state.locked, false);

const failAHost = createFakeHost({
  encodeA: async () => { throw new Error('queue A'); },
});
const failACoordinator = createVolumeOperationCoordinator();
await assert.rejects(() => captureLookComparisonBlobPair({
  coordinator: failACoordinator,
  host: failAHost,
  request: request(),
  pairId: 'pair-fail-a',
  build: null,
  environment: environment(),
}));
assert.equal(failAHost.state.applied.join(''), 'a');
assert.equal(failAHost.state.restored, 1);
assert.equal(failACoordinator.getActive(), null);

const failBHost = createFakeHost({
  encodeB: async () => { throw new Error('encode B'); },
});
const failBCoordinator = createVolumeOperationCoordinator();
await assert.rejects(() => captureLookComparisonBlobPair({
  coordinator: failBCoordinator,
  host: failBHost,
  request: request(),
  pairId: 'pair-fail-b',
  build: null,
  environment: environment(),
}));
assert.equal(failBHost.state.applied.join(''), 'ab');
assert.equal(failBHost.state.restored, 1);

const nullBlobHost = createFakeHost({
  encodeA: async () => null,
});
await assert.rejects(
  () => captureLookComparisonBlobPair({
    coordinator: createVolumeOperationCoordinator(),
    host: nullBlobHost,
    request: request(),
    pairId: 'pair-null',
    build: null,
    environment: environment(),
  }),
  (error) => error instanceof LookComparisonCaptureError && error.code === 'encode',
);
assert.equal(nullBlobHost.state.restored, 1);

const restoreHost = createFakeHost({
  restoreImpl: () => { throw new Error('restore failed'); },
});
await assert.rejects(() => captureLookComparisonBlobPair({
  coordinator: createVolumeOperationCoordinator(),
  host: restoreHost,
  request: request(),
  pairId: 'pair-restore',
  build: null,
  environment: environment(),
}));
assert.equal(restoreHost.state.suspended, 'restore failed');
assert.equal(restoreHost.state.locked, false);

const resizeGate = deferred();
const resizeHost = createFakeHost({ queueGate: resizeGate });
const resizeCoordinator = createVolumeOperationCoordinator();
const resizePromise = captureLookComparisonBlobPair({
  coordinator: resizeCoordinator,
  host: resizeHost,
  request: request(),
  pairId: 'pair-resize',
  build: null,
  environment: environment(),
});
await new Promise((resolve) => setTimeout(resolve, 10));
resizeHost.markInvalid('resize');
resizeGate.resolve();
await assert.rejects(
  () => resizePromise,
  (error) => error instanceof LookComparisonCaptureError && error.code === 'invalidated',
);

const disposeGate = deferred();
const disposeHost = createFakeHost({ queueGate: disposeGate });
const disposePromise = captureLookComparisonBlobPair({
  coordinator: createVolumeOperationCoordinator(),
  host: disposeHost,
  request: request(),
  pairId: 'pair-dispose',
  build: null,
  environment: environment(),
});
await new Promise((resolve) => setTimeout(resolve, 10));
disposeHost.state.disposed = true;
disposeGate.resolve();
await assert.rejects(
  () => disposePromise,
  (error) => error instanceof LookComparisonCaptureError && error.code === 'disposed',
);
assert.equal(disposeHost.state.restored, 0, 'pas de restauration après dispose');

const lostGate = deferred();
const lostHost = createFakeHost({ queueGate: lostGate });
const lostPromise = captureLookComparisonBlobPair({
  coordinator: createVolumeOperationCoordinator(),
  host: lostHost,
  request: request(),
  pairId: 'pair-lost',
  build: null,
  environment: environment(),
});
await new Promise((resolve) => setTimeout(resolve, 10));
lostHost.state.deviceLost = true;
lostGate.resolve();
await assert.rejects(
  () => lostPromise,
  (error) => error instanceof LookComparisonCaptureError && error.code === 'disposed',
);
assert.equal(lostHost.state.restored, 0, 'pas de restauration après device lost');

const staleCoordinator = createVolumeOperationCoordinator();
const first = staleCoordinator.tryBegin('look-comparison');
const second = staleCoordinator.tryBegin('scene');
assert.equal(second, null);
staleCoordinator.finish(first);
const newer = staleCoordinator.tryBegin('scene');
assert.equal(staleCoordinator.finish(first), false, 'ancien finally inerte');
assert.equal(staleCoordinator.isActive(newer), true);
staleCoordinator.finish(newer);

const temporalHost = createFakeHost();
await assert.rejects(
  () => captureLookComparisonBlobPair({
    coordinator: createVolumeOperationCoordinator(),
    host: temporalHost,
    request: request({ live: createLookFingerprint({ ...baseControls, temporalDenoise: true }) }),
    pairId: 'pair-temporal',
    build: null,
    environment: environment(),
  }),
  (error) => error instanceof LookComparisonCaptureError && error.code === 'temporal-enabled',
);
assert.equal(temporalHost.state.locked, false);
assert.equal(temporalHost.state.allocations, 0);

await assert.rejects(
  () => captureLookComparisonBlobPair({
    coordinator: createVolumeOperationCoordinator(),
    host: createFakeHost(),
    request: request({
      slotB: slot('B', { pointLightIntensity: 9 }),
    }),
    pairId: 'pair-light',
    build: null,
    environment: environment(),
  }),
  (error) => error instanceof LookComparisonCaptureError && error.code === 'point-light-mismatch',
);

await assert.rejects(
  () => captureLookComparisonBlobPair({
    coordinator: createVolumeOperationCoordinator(),
    host: createFakeHost(),
    request: request({
      live: { method: LOOK_SNAPSHOT_METHOD, values: { raySteps: Number.NaN } },
    }),
    pairId: 'pair-nan',
    build: null,
    environment: environment(),
  }),
  (error) => error instanceof LookComparisonCaptureError && error.code === 'snapshot-invalid',
);

const repeatCoordinator = createVolumeOperationCoordinator();
const repeatHost = createFakeHost();
await captureLookComparisonBlobPair({
  coordinator: repeatCoordinator,
  host: repeatHost,
  request: request(),
  pairId: 'pair-repeat-1',
  build: null,
  environment: environment(),
});
await captureLookComparisonBlobPair({
  coordinator: repeatCoordinator,
  host: repeatHost,
  request: request(),
  pairId: 'pair-repeat-2',
  build: null,
  environment: environment(),
});
assert.equal(repeatHost.state.restored, 2);
assert.equal(repeatHost.storeMutations(), 0);
assert.equal(repeatCoordinator.getActive(), null);

// CPU lifecycle for the public frame driver. Pixel repeatability is tested
// separately through the real native renderer, not inferred from this fake.
function fakeRenderer() {
  const live = () => {};
  return {
    initialized: true, loop: live, live, frame: 0,
    getAnimationLoop() { return this.loop; },
    setAnimationLoop(next) { this.loop = next; },
    tick() { this.frame++; this.loop?.(this.frame); },
  };
}
const renderer = fakeRenderer();
const driver = new FrozenRendererFrames(renderer, () => false);
await driver.freeze();
assert.equal(renderer.loop, null);
const renderedFrames = [];
const firstFrame = driver.render(() => renderedFrames.push(renderer.frame));
assert.deepEqual(renderedFrames, []);
renderer.tick(); await firstFrame;
const secondFrame = driver.render(() => renderedFrames.push(renderer.frame));
renderer.tick(); await secondFrame;
assert.deepEqual(renderedFrames, [1, 2]);
await driver.release(); await driver.release();
assert.equal(renderer.loop, renderer.live);
await assert.rejects(driver.render(() => {}), /disponible/);

const badRenderer = fakeRenderer(), badDriver = new FrozenRendererFrames(badRenderer, () => false);
await badDriver.freeze();
const failedFrame = badDriver.render(() => { throw new Error('render failure'); });
const failedFrameCheck = assert.rejects(failedFrame, /render failure/);
badRenderer.tick(); await failedFrameCheck; await badDriver.release();
assert.equal(badRenderer.loop, badRenderer.live);

const cancelledRenderer = fakeRenderer(), cancelledDriver = new FrozenRendererFrames(cancelledRenderer, () => false);
await cancelledDriver.freeze();
let cancelledActions = 0;
const cancelledFrame = cancelledDriver.render(() => cancelledActions++);
const cancelledCheck = assert.rejects(cancelledFrame, /disposed/);
await cancelledDriver.cancelFrame(new Error('disposed')); await cancelledCheck;
await cancelledDriver.release();
assert.equal(cancelledActions, 0); assert.equal(cancelledRenderer.loop, cancelledRenderer.live);

const timedRenderer = fakeRenderer(), timedDriver = new FrozenRendererFrames(timedRenderer, () => false);
await timedDriver.freeze();
await assert.rejects(timedDriver.render(() => { throw new Error('must not run'); }, 2), /tick/);
await timedDriver.release(); assert.equal(timedRenderer.loop, timedRenderer.live);

const newerRenderer = fakeRenderer(), newerDriver = new FrozenRendererFrames(newerRenderer, () => false);
await newerDriver.freeze();
const pendingOldFrame = newerDriver.render(() => {});
const pendingOldCheck = assert.rejects(pendingOldFrame, /cancel/);
const newerLoop = () => {}; newerRenderer.setAnimationLoop(newerLoop);
await newerDriver.cancelFrame(new Error('cancel')); await pendingOldCheck;
await newerDriver.release(); assert.equal(newerRenderer.loop, newerLoop);

const disposedRenderer = fakeRenderer(); let disposed = false;
const disposedDriver = new FrozenRendererFrames(disposedRenderer, () => disposed, () => !disposed);
await disposedDriver.freeze(); disposed = true;
await disposedDriver.release(); assert.equal(disposedRenderer.loop, null);

const uninitializedRenderer = fakeRenderer(); uninitializedRenderer.initialized = false;
const uninitializedDriver = new FrozenRendererFrames(uninitializedRenderer, () => false);
await assert.rejects(uninitializedDriver.freeze(), /disponible/);
await uninitializedDriver.release(); assert.equal(uninitializedRenderer.loop, uninitializedRenderer.live);

console.log('[look-comparison-capture:behavior] transaction unique, attente de frame, refus, sept cas de lifecycle renderer et restauration vérifiés.');

// Admission must observe the current engine after capture restoration.
await import('./test-look-collision-readiness.mjs');
