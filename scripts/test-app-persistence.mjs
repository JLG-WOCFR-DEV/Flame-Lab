import assert from 'node:assert/strict';
import test from 'node:test';
import { createSceneDocument, createShareUrl, serializeSceneDocument } from '../src/core/persistence/index.ts';
import { framingOffset, parametersFromScene, readStudioScene, sceneWithParameter } from '../src/app/sceneState.ts';
import { PARAMETERS } from '../src/app/parameters.ts';
import { cameraPosesEqual, watchSceneCamera } from '../src/app/sceneCamera.ts';

const base = 'http://localhost:5209/next.html';
const store = (document) => ({ getItem: () => document === null ? null : serializeSceneDocument(document) });

test('scene admission: link > autosave > default, before GPU creation', () => {
  const saved = createSceneDocument('torche', 'S');
  const linked = createSceneDocument('bougie', 'L');
  linked.flow.buoyancy = 2;
  linked.render.lightSteps = 8;
  assert.deepEqual(readStudioScene(createShareUrl(linked, base), { getItem: () => assert.fail('link must take precedence') }), { document: linked, message: '', startupTierEligible: false });
  assert.deepEqual(readStudioScene(`${base}?preset=bois&tier=M`, store(saved)), { document: saved, message: '', startupTierEligible: false });
  assert.deepEqual(readStudioScene(base, store(null)), { document: createSceneDocument(), message: '', startupTierEligible: true });
  assert.equal(readStudioScene(`${base}?preset=torche&tier=S`, store(null)).document.preset, 'torche');
});

test('corrupt link, corrupt autosave and blocked storage recover with a French nonblocking notice', () => {
  for (const [url, storage] of [[`${base}?preset=torche&tier=S#flame-core-v1=bad`, store(createSceneDocument('torche'))],
    [base, { getItem: () => '{' }], [base, { getItem: () => { throw new Error('blocked'); } }]]) {
    const result = readStudioScene(url, storage);
    assert.deepEqual(result.document, createSceneDocument());
    assert.match(result.message, /Scène par défaut chargée/);
    assert.match(result.message, /invalide|corrompu|impossible/);
  }
});

test('Expert edits preserve explicit document values independently of adaptive render settings', () => {
  const original = createSceneDocument('bois', 'M');
  const descriptor = PARAMETERS.find((p) => p.section === 'render' && p.key === 'renderScale');
  const next = sceneWithParameter(original, descriptor, 0.9);
  assert.deepEqual(original.render, {});
  assert.deepEqual(next.render, { renderScale: 0.9 });
  assert.equal(parametersFromScene(next)['render.renderScale'], 0.9);
  const shared = readStudioScene(createShareUrl(next, base), store(null)).document;
  assert.deepEqual(shared, next);
});

test('framing uses measured occupied height, with a finite 0–0.3 bound', () => {
  for (const [height, bottomTop] of [[900, 640], [600, 420], [812, 580]]) {
    assert.equal(framingOffset(height, bottomTop), (height - bottomTop) / (2 * height));
  }
  assert.equal(framingOffset(600, -100), 0.3);
  assert.equal(framingOffset(900, 1000), 0);
  assert.equal(framingOffset(0, 0), 0);
  assert.equal(framingOffset(NaN, 100), 0);
});

test('camera persists once 500 ms after orbit/damping, and cancels stale callbacks', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listeners = new Map();
  const controls = {
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => { assert.equal(listeners.get(name), callback); listeners.delete(name); },
  };
  let pose = createSceneDocument().camera;
  const saves = [];
  const watch = watchSceneCamera({ controls, getCameraPose: () => pose }, (camera) => saves.push(camera));
  const emit = (name) => listeners.get(name)();
  emit('change'); t.mock.timers.tick(1000);
  assert.equal(saves.length, 0, 'programmatic camera changes never autosave');
  emit('start'); emit('end'); emit('change'); t.mock.timers.tick(1000);
  assert.equal(saves.length, 0, 'a click without movement does not arm later projection changes');
  emit('start'); emit('change'); t.mock.timers.tick(2000);
  assert.equal(saves.length, 0, 'never while gesturing');
  emit('end'); t.mock.timers.tick(400); emit('change');
  t.mock.timers.tick(499); assert.equal(saves.length, 0);
  pose = { ...pose, fov: 45 };
  t.mock.timers.tick(1); assert.deepEqual(saves, [pose]);
  emit('start'); emit('change'); emit('end'); watch.cancel(); t.mock.timers.tick(1000); assert.equal(saves.length, 1);
  emit('start'); emit('change'); emit('end'); watch.flush(); assert.equal(saves.length, 2);
  emit('start'); emit('change'); emit('end'); watch.dispose(); t.mock.timers.tick(1000);
  assert.equal(saves.length, 2); assert.equal(listeners.size, 0);
});

test('keyboard orbit and zoom keys on the canvas are camera edits; other keys are not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const controls = { enabled: true, addEventListener() {}, removeEventListener() {} };
  const keyListeners = [];
  const canvas = { addEventListener: (name, callback) => { if (name === 'keydown') keyListeners.push(callback); }, removeEventListener() {} };
  let pose = createSceneDocument().camera;
  const saves = [];
  const watch = watchSceneCamera({ controls, getCameraPose: () => pose }, (camera) => saves.push(camera), canvas);
  const press = (key, extra = {}) => keyListeners.forEach((listener) => listener({ key, altKey: false, ctrlKey: false, metaKey: false, ...extra }));
  for (const key of ['a', 'Enter', ' ', '1']) press(key);
  press('+', { metaKey: true });
  t.mock.timers.tick(1000); assert.equal(saves.length, 0, 'unrelated keys and browser zoom shortcuts are not camera edits');
  for (const [index, key] of ['+', '=', '-', '−', 'ArrowLeft'].entries()) {
    pose = { ...pose, fov: 40 + index };
    press(key); t.mock.timers.tick(500);
    assert.equal(saves.length, index + 1, `${key} commits the pose`);
  }
  watch.dispose();
});

test('camera comparison ignores spherical round-off and retains real orbit/zoom/pan/FOV changes', () => {
  const pose = createSceneDocument().camera;
  // Spherical round-trip noise of the default recipe's camera, whatever its pose.
  const roundOff = pose.position.map((v, i) => v + [-5e-15, -7e-16, -6.8e-15][i]);
  assert.equal(cameraPosesEqual(pose, { ...pose, position: roundOff }), true);
  const [x, y, z] = pose.position, [tx, ty, tz] = pose.target;
  for (const changed of [{ ...pose, fov: pose.fov + 1 }, { ...pose, position: [x + 0.01, y, z] }, { ...pose, target: [tx, ty + 0.01, tz] }]) {
    assert.equal(cameraPosesEqual(pose, changed), false);
  }
});
