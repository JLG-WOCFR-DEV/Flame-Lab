import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { PerspectiveCamera, Vector3 } from 'three';

const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const { createVolumeSceneDocument } = await vite.ssrLoadModule('/src/scene/sceneDocument.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { patchVolumeSnapshotForTarget, controlsForVolumeQuality, withoutVolumeFieldSnapshot } =
    await vite.ssrLoadModule('/src/hooks/volumeSceneWorkspaceModel.ts');
  const { encodeVolumeSceneBundle, decodeVolumeSceneBundle } = await vite.ssrLoadModule('/src/scene/scenePersistence.ts');
  const proto = VolumeFireEngine.prototype;
  const document = createVolumeSceneDocument({ appVersion: 'test', controls: DEFAULT_VOLUME_CONTROLS,
    quality: 'safe', requestedRealism: 'visual-v1', fieldMigrationMode: 'reset',
    emitterScene: { emitters: [], selectedEmitterId: null, timelineTime: 0 } });
  function host() {
    const camera = new PerspectiveCamera(57, 1.5, .1, 100);
    camera.position.set(7, 5, -6);
    const target = new Vector3(.4, .9, -.3);
    return { camera, orbitControls: { target, update() { camera.lookAt(target); } },
      cameraNavigator: { freeFly: true }, domainBottomY: 0,
      getCameraPose: proto.getCameraPose, applyCameraPose: proto.applyCameraPose,
      clampCameraAboveGround: proto.clampCameraAboveGround,
      emitters: new Map(), emitterOrder: [], controlsSnapshot: DEFAULT_VOLUME_CONTROLS,
      assertAlive() {}, createSceneDocument() { return document; }, floorStain: null,
      resetSceneInteractionFeedback() {}, clearEmitterScene() {},
      applyDomainControls() { this.camera.position.set(1, 1, 1); },
      repackEmitterSamples() {}, updateAllEmitterUniforms() {}, rebuildDragControls() {},
      applyControls() { this.orbitControls.target.set(0, .1, 0); },
      markCollisionDirty() {}, updateTemporalUniforms() {}, emitEmitterInfo() {},
      async restoreFieldSnapshot() {},
      renderer: { async computeAsync() {} },
      getEmitterSceneInfo() { return { emitters: [] }; },
      async captureFieldSnapshot() { throw new Error('Camera preservation must not require a GPU readback'); },
    };
  }
  const before = host();
  const pose = before.getCameraPose();
  const captured = await proto.exportSceneSessionSnapshot.call(before, { includeFields: false });
  assert.deepEqual(captured.cameraPose, pose, 'quality transfer must capture the actual current camera, not a bookmark/home');
  before.camera.position.set(20, 20, 20); before.orbitControls.target.set(10, 10, 10);
  assert.deepEqual(captured.cameraPose, pose, 'captured camera owns detached CPU arrays');
  for (const quality of ['low', 'safe', 'balanced']) {
    const patched = patchVolumeSnapshotForTarget(captured, quality,
      controlsForVolumeQuality(document.controls, quality), 'reset');
    assert.deepEqual(patched.cameraPose, pose);
    assert.deepEqual(withoutVolumeFieldSnapshot(patched).cameraPose, pose);
    const next = host(); next.camera.position.set(-1, 1, 1); next.cameraNavigator.freeFly = false;
    await proto.restoreSceneSessionSnapshot.call(next, patched, { announce: false });
    assert.deepEqual(next.getCameraPose(), pose, 'restore camera after domain/controls initialization on the new engine');
  }
  const missing = { ...captured }; delete missing.cameraPose;
  const fresh = host();
  await proto.restoreSceneSessionSnapshot.call(fresh, missing, { announce: false });
  assert.deepEqual(fresh.camera.position.toArray(), [1,1,1], 'old/portable snapshots retain their existing default behavior');
  const invalid = host();
  await proto.restoreSceneSessionSnapshot.call(invalid,
    { ...captured, cameraPose: { ...pose, position: [Infinity, 1, 1] } }, { announce: false });
  assert.deepEqual(invalid.camera.position.toArray(), [1,1,1], 'invalid session camera cannot publish nonfinite coordinates');
  const portable = await decodeVolumeSceneBundle(await encodeVolumeSceneBundle(captured), DEFAULT_VOLUME_CONTROLS);
  assert.equal(portable.cameraPose, undefined, 'session pose does not silently change the portable bundle format');
  console.log(JSON.stringify({ result:'PASS', method:'session-camera-quality-transfer-v1', profiles:['low','safe','balanced'],
    claim:'Actual engine capture/restore and workspace transfer, real Three camera CPU state; native browser proof separate' }));
} finally { await vite.close(); }
