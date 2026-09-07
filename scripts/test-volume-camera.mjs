import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Vector3 } from 'three';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  DEFAULT_VOLUME_CAMERA,
  VOLUME_CAMERA_SHORTCUTS,
  VolumeCameraNavigator,
  computeVolumeHomeCamera,
  emitterFollowLift,
  emitterFollowTarget,
  followOrbitDeadZone,
  followOrbitResponsiveness,
  followOrbitTarget,
  isCameraTypingTarget,
} = await import(pathToFileURL(join(root, 'src/volume/volumeCamera.ts')).href);

assert.ok(DEFAULT_VOLUME_CAMERA.target[1] < 1.3, 'static target near flame base');
assert.ok(DEFAULT_VOLUME_CAMERA.position[1] < 2.1, 'static camera low side view');
assert.ok(DEFAULT_VOLUME_CAMERA.position[0] < 12, 'static camera closer on X');
assert.ok(DEFAULT_VOLUME_CAMERA.position[2] < 12, 'static camera closer on Z');
assert.ok(
  VOLUME_CAMERA_SHORTCUTS.some((item) => item.keys === '1 2 3' && /vues/i.test(item.label)),
  '1 2 3 documented as camera bookmarks',
);
assert.ok(
  VOLUME_CAMERA_SHORTCUTS.some((item) => item.keys === 'N' && /debug/i.test(item.label)),
  'N documented as debug view cycle',
);
assert.ok(
  VOLUME_CAMERA_SHORTCUTS.some((item) => /D/.test(item.keys) && /Déplacer/i.test(item.label)),
  'D included in move legend',
);
assert.equal(isCameraTypingTarget(null), false);

const home = computeVolumeHomeCamera({
  centerX: 0,
  centerZ: 0,
  bottomY: 0.8,
  height: 12,
  width: 12,
  depth: 24,
});
assert.ok(home.target[1] < 2.2, 'home look-at stays in lower domain third');
assert.ok(home.target[1] > 0.8, 'home look-at above floor');
assert.ok(home.position[1] < 3.0, 'home camera not above mid-domain');
assert.ok(
  Math.hypot(home.position[0] - home.target[0], home.position[2] - home.target[2]) < 16,
  'home camera close enough to fill frame with flame base',
);
assert.equal(home.framedOnEmitter, false);

const framed = computeVolumeHomeCamera({
  centerX: 0,
  centerZ: 0,
  bottomY: 0.8,
  height: 12,
  width: 12,
  depth: 24,
}, {
  centerX: 3.5,
  centerY: 1.8,
  centerZ: -2.2,
  sizeX: 1.1,
  sizeY: 2.2,
  sizeZ: 1.0,
});
assert.equal(framed.framedOnEmitter, true);
assert.ok(Math.abs(framed.target[0] - 3.5) < 0.05, 'home looks at selected emitter X');
assert.ok(Math.abs(framed.target[2] - -2.2) < 0.05, 'home looks at selected emitter Z');
assert.ok(framed.target[1] < 1.8, 'home aims below emitter geometric center');
const domainDist = Math.hypot(home.position[0] - home.target[0], home.position[2] - home.target[2]);
const emitterDist = Math.hypot(framed.position[0] - framed.target[0], framed.position[2] - framed.target[2]);
assert.ok(emitterDist < domainDist, 'small emitter home is closer than domain home');

const camera = {
  position: new Vector3(...DEFAULT_VOLUME_CAMERA.position),
  fov: 60,
  near: 0.1,
  far: 100,
  updateProjectionMatrix() {},
  getWorldDirection(target) {
    return target.set(0, 0, -1);
  },
};
const orbit = {
  target: new Vector3(...DEFAULT_VOLUME_CAMERA.target),
  enabled: true,
  update() { return false; },
};

const nav = new VolumeCameraNavigator({ moveSpeed: 10 });
nav.setHomeDomain({
  centerX: 0,
  centerZ: 0,
  bottomY: 0.8,
  height: 12,
  width: 12,
  depth: 24,
});

const key = (code, type = 'down') => {
  const event = {
    code,
    metaKey: false,
    altKey: false,
    ctrlKey: false,
    repeat: false,
    target: null,
    preventDefault() {},
  };
  if (type === 'down') nav.handleKeyDown(event);
  else nav.handleKeyUp(event);
};

// AZERTY forward (Z)
key('KeyZ');
const before = camera.position.clone();
assert.equal(nav.update(0.1, camera, orbit), true, 'Z moves camera');
assert.ok(camera.position.distanceTo(before) > 0.01, 'position changed');
key('KeyZ', 'up');

// QWERTY forward (W) after reset
nav.resetPose(camera, orbit);
const beforeW = camera.position.clone();
key('KeyW');
assert.equal(nav.update(0.1, camera, orbit), true, 'W moves camera');
assert.ok(camera.position.distanceTo(beforeW) > 0.01, 'W position changed');
key('KeyW', 'up');

// Left on both layouts
nav.resetPose(camera, orbit);
key('KeyQ');
assert.equal(nav.update(0.05, camera, orbit), true, 'Q (AZERTY left) moves');
key('KeyQ', 'up');
nav.resetPose(camera, orbit);
key('KeyA');
assert.equal(nav.update(0.05, camera, orbit), true, 'A (QWERTY left) moves');
key('KeyA', 'up');

// KeyD strafes right (ZQSD / WASD); debug views use N in the workbench.
nav.resetPose(camera, orbit);
const beforeD = camera.position.clone();
key('KeyD');
assert.equal(nav.update(0.1, camera, orbit), true, 'D strafes right');
assert.ok(camera.position.distanceTo(beforeD) > 0.01, 'D moves camera');
key('KeyD', 'up');

// Right via arrow still works
nav.resetPose(camera, orbit);
const beforeRight = camera.position.clone();
key('ArrowRight');
assert.equal(nav.update(0.1, camera, orbit), true, 'ArrowRight strafes right');
assert.ok(camera.position.distanceTo(beforeRight) > 0.01, 'ArrowRight moves');
key('ArrowRight', 'up');

// Height up/down: R / F
nav.resetPose(camera, orbit);
const y0 = camera.position.y;
key('KeyR');
assert.equal(nav.update(0.1, camera, orbit), true, 'R raises camera');
assert.ok(camera.position.y > y0, 'R increases height');
key('KeyR', 'up');
const y1 = camera.position.y;
key('KeyF');
assert.equal(nav.update(0.1, camera, orbit), true, 'F lowers camera');
assert.ok(camera.position.y < y1, 'F decreases height');
key('KeyF', 'up');

// PageUp / PageDown height
nav.resetPose(camera, orbit);
const yPage = camera.position.y;
key('PageUp');
assert.equal(nav.update(0.1, camera, orbit), true, 'PageUp raises');
assert.ok(camera.position.y > yPage, 'PageUp height');
key('PageUp', 'up');

// Space must not move camera (pause owns it)
nav.resetPose(camera, orbit);
const beforeSpace = camera.position.clone();
key('Space');
assert.equal(nav.update(0.1, camera, orbit), false, 'Space does not move camera');
assert.ok(camera.position.distanceTo(beforeSpace) < 1e-9, 'Space leaves position');
key('Space', 'up');

key('KeyV');
assert.equal(nav.freeFly, true, 'V toggles free fly');
nav.resetPose(camera, orbit);
assert.equal(nav.freeFly, false, 'reset clears free fly');
assert.ok(
  Math.abs(camera.position.y - home.position[1]) < 0.05,
  'resetPose uses domain-aware home height',
);
assert.ok(
  Math.abs(orbit.target.y - home.target[1]) < 0.05,
  'resetPose aims near plume foot',
);

nav.setHomeEmitter({
  centerX: 3.5,
  centerY: 1.8,
  centerZ: -2.2,
  sizeX: 1.1,
  sizeY: 2.2,
  sizeZ: 1.0,
});
nav.resetPose(camera, orbit);
assert.ok(Math.abs(orbit.target.x - 3.5) < 0.05, 'resetPose follows selected emitter');
nav.setHomeEmitter(null);
nav.resetPose(camera, orbit);

// Secondary-button camera pan uses OrbitControls' perspective pixel scale and
// translates camera + target together without allocating caller-owned state.
const panCamera = new PerspectiveCamera(60, 16 / 9, 0.1, 100);
panCamera.position.set(8, 4, 8);
panCamera.lookAt(0, 1, 0);
panCamera.updateMatrix();
const panOrbit = {
  target: new Vector3(0, 1, 0),
  enabled: true,
  update() { return true; },
};
const panPositionBefore = panCamera.position.clone();
const panTargetBefore = panOrbit.target.clone();
assert.equal(nav.panByPixels(80, -40, 900, panCamera, panOrbit), true, 'pointer delta pans camera');
const panCameraDelta = panCamera.position.clone().sub(panPositionBefore);
const panTargetDelta = panOrbit.target.clone().sub(panTargetBefore);
assert.ok(panCameraDelta.length() > 0.01, 'pan moves camera in world space');
assert.ok(panCameraDelta.distanceTo(panTargetDelta) < 1e-9, 'pan preserves orbit offset');
assert.equal(nav.panByPixels(0, 0, 900, panCamera, panOrbit), false, 'zero delta is ignored');
assert.equal(nav.panByPixels(10, 10, 0, panCamera, panOrbit), false, 'invalid viewport is ignored');

// Follow keeps camera offset while easing the pivot.
const camPos = new Vector3(10, 4, 10);
const target = new Vector3(0, 0.7, 0);
const desired = new Vector3(2, 1.2, -1);
const offsetBefore = camPos.clone().sub(target);
assert.equal(followOrbitTarget(camPos, target, desired, 0.25, 8), true);
const offsetAfter = camPos.clone().sub(target);
assert.ok(offsetAfter.distanceTo(offsetBefore) < 1e-6, 'offset preserved');
assert.ok(target.distanceTo(desired) < target.distanceTo(new Vector3(0, 0.7, 0)), 'target approaches');
const lifted = emitterFollowTarget({ x: 1, y: 2, z: 3 }, 2);
assert.equal(lifted.x, 1);
assert.equal(lifted.z, 3);
assert.ok(lifted.y < 2, 'follow target biased toward base');
const tip = emitterFollowTarget({ x: 1, y: 2, z: 3 }, 2, new Vector3(), 'tip');
assert.ok(tip.y > 2, 'tip follow aims above geometric center');
assert.ok(Math.abs((tip.y - 2) - (2 - lifted.y)) < 1e-9, 'tip and base are symmetric about center');
assert.ok(followOrbitResponsiveness(0.3) > followOrbitResponsiveness(4), 'small emitters follow faster');
assert.ok(followOrbitDeadZone(3) > followOrbitDeadZone(0.4), 'large emitters have a wider dead-zone');
assert.ok(followOrbitDeadZone(1.7) < 0.12, 'ground-flame dead-zone stays below tip/base lift');
assert.ok(emitterFollowLift(1e-16, 1.7) > 0.4, 'flat AABB borrows horizontal span for lift');
const flatBase = emitterFollowTarget({ x: 0, y: 0.88, z: 0 }, 1e-16, new Vector3(), 'base', 1.7);
const flatTip = emitterFollowTarget({ x: 0, y: 0.88, z: 0 }, 1e-16, new Vector3(), 'tip', 1.7);
assert.ok(flatTip.y - flatBase.y > 0.8, 'flat emitter tip/base remain distinct');
const deadCam = new Vector3(10, 4, 10);
const deadTarget = new Vector3(0, 1, 0);
assert.equal(
  followOrbitTarget(deadCam, deadTarget, new Vector3(0.02, 1.01, 0), 0.25, 8, 0.15),
  false,
  'inside dead-zone is ignored',
);
assert.equal(
  followOrbitTarget(deadCam, deadTarget, new Vector3(2, 1, 0), 0.25, 8, 0.15),
  true,
  'outside dead-zone still eases',
);
const snapCam = new Vector3(10, 4, 10);
const snapTarget = new Vector3(0, 1, 0);
const snapDesired = new Vector3(2, 1.4, -1);
followOrbitTarget(snapCam, snapTarget, snapDesired, 0.016, Number.POSITIVE_INFINITY);
assert.ok(snapTarget.distanceTo(snapDesired) < 1e-9, 'reduced-motion follow snaps in one step');

// Budget presets (static contract — avoid pulling React/panel deps in Node).
const configSource = await import('node:fs/promises').then((fs) =>
  fs.readFile(join(root, 'src/components/volumeControlConfig.ts'), 'utf8'),
);
assert.match(configSource, /id: 'look-first'/);
assert.match(configSource, /id: 'physics-first'/);
assert.match(configSource, /simulationQuality: 0\.55/);
assert.match(configSource, /simulationQuality: 1/);
assert.match(configSource, /cameraFollowEmitter: false/);
assert.match(configSource, /cameraFollowAnchor: 'base'/);

// Overlay exposes continuous shortcuts.
const overlaySource = await import('node:fs/promises').then(async (fs) => {
  const [toolbar, wizard, tools, capsule, model] = await Promise.all([
    fs.readFile(join(root, 'src/components/ViewportToolbar.tsx'), 'utf8'),
    fs.readFile(join(root, 'src/components/ViewportCaptureWizard.tsx'), 'utf8'),
    fs.readFile(join(root, 'src/components/ViewportToolbarTools.tsx'), 'utf8'),
    fs.readFile(join(root, 'src/components/ViewportNavCapsule.tsx'), 'utf8'),
    fs.readFile(join(root, 'src/components/viewportToolbarModel.ts'), 'utf8'),
  ]);
  return `${toolbar}\n${wizard}\n${tools}\n${capsule}\n${model}`;
});
assert.match(overlaySource, /VOLUME_CAMERA_SHORTCUTS/);
assert.match(overlaySource, /useCameraBookmarkHotkeys/);
assert.match(overlaySource, /viewport-nav-capsule__shortcuts/);

console.log('[volume-camera:behavior] framing, pan écran, ZQSD/WASD (D right), R/F height, N=debug shortcuts verified.');
