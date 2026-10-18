import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Exercise the actual domain refresh called by applyControls(..., true) on
// each Look side, with real OrbitControls and an unfinished pointer gesture.
// No renderer, GPU allocation or volume readback is involved in this oracle.
const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const document = new EventTarget();
  const element = Object.assign(new EventTarget(), {
    ownerDocument: document, style: {}, clientWidth: 1280, clientHeight: 900,
    getRootNode: () => document, setPointerCapture() {}, releasePointerCapture() {},
  });
  const camera = new PerspectiveCamera(55, 1280 / 900, .1, 100);
  camera.position.set(3.8, 4.3, 7.6);
  const orbitControls = new OrbitControls(camera, element);
  orbitControls.target.set(0, 3.2, 0);
  orbitControls.enableDamping = true;
  orbitControls.dampingFactor = .05;
  orbitControls.update();
  const host = {
    camera, orbitControls, ownsRenderer: true, cameraHomePoseApplied: true,
    cameraNavigator: { setHomeDomain() {}, freeFly: false },
    volumeWorldSize: new Vector3(), volumeCenter: new Vector3(),
    collisionGridX: 1, collisionGridY: 1, collisionGridZ: 1,
    updateDomainBounds() {}, markCollisionDirty() {}, syncEmitterPresentation() {},
    syncCameraHomeEmitter() {}, clampAllEmittersToDomain() {},
    clampCameraAboveGround: VolumeFireEngine.prototype.clampCameraAboveGround,
  };
  const refresh = () => VolumeFireEngine.prototype.applyDomainControls.call(host, DEFAULT_VOLUME_CONTROLS, true);
  const pose = () => ({ position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), target: orbitControls.target.toArray() });
  refresh();
  const event = (type, x, y) => Object.assign(new Event(type), {
    pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y,
    pageX: x, pageY: y, ctrlKey: false, metaKey: false, shiftKey: false,
  });
  element.dispatchEvent(event('pointerdown', 640, 450));
  document.dispatchEvent(event('pointermove', 790, 480));
  document.dispatchEvent(event('pointerup', 790, 480));
  const before = pose();
  host.lookComparisonCaptureInProgress = true;
  orbitControls.enabled = false;
  refresh();
  assert.deepEqual(pose(), before, 'Look A must retain the admitted camera even with pending orbit damping');
  refresh();
  assert.deepEqual(pose(), before, 'Look B must use the same admitted camera');
  host.lookComparisonCaptureInProgress = false;
  orbitControls.enabled = true;
  refresh();
  assert.notDeepEqual(pose(), before, 'ordinary domain refresh still advances pending orbit damping');
  orbitControls.dispose();
  console.log(JSON.stringify({ status: 'pass', method: 'look-domain-camera-damping-v1',
    scope: 'actual engine domain method and Three OrbitControls; CPU camera oracle, native pixel proof separate' }));
} finally { await vite.close(); }
