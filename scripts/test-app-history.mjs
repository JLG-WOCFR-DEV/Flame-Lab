import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSceneDocument, validateSceneDocument } from '../src/core/persistence/index.ts';
import * as historyModule from '../src/app/sceneHistory.ts';
import { applySceneDelta } from '../src/app/sceneState.ts';
import { PARAMETERS } from '../src/app/parameters.ts';
import { getPreset } from '../src/core/presets.ts';
import { resolveProfileRenderPatch } from '../src/core/renderProfiles.ts';
import { DEFAULT_FLOW } from '../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER } from '../src/core/render/flameShading.ts';

const { HISTORY_LIMIT, changedSettings, createSceneHistory, settingsNeedRebuild } = historyModule;
const base = createSceneDocument('cabane', 'S');
const exposed = (document, exposure) => validateSceneDocument({ ...document, render: { ...document.render, exposure } });
const windy = (document, wind) => validateSceneDocument({ ...document, flow: { ...document.flow, wind } });
const clockedHistory = (options = {}) => {
  const clock = { t: 0 };
  return { clock, history: createSceneHistory({ now: () => clock.t, ...options }) };
};

test('C123 : pile annuler/rétablir, une modification efface le rétablissement', () => {
  const { history } = clockedHistory();
  history.focus('cabane');
  const views = [];
  const unsubscribe = history.subscribe((view) => views.push(view));
  const one = exposed(base, 2.5);
  history.record('cabane', base, one, 'Luminosité', { group: 'render.exposure' });
  history.endGesture();
  const two = windy(one, [1, 0, 0]);
  history.record('cabane', one, two, 'Vent', { group: 'wind' });
  assert.deepEqual(history.view(), { canUndo: true, canRedo: false, undoLabel: 'Vent', redoLabel: '' });
  const undoWind = history.prepare('cabane', 'undo', two);
  assert.deepEqual(undoWind.document, one);
  assert.equal(history.commit(undoWind), true);
  assert.equal(history.commit(undoWind), false, 'a step is applied once');
  assert.deepEqual(history.view(), { canUndo: true, canRedo: true, undoLabel: 'Luminosité', redoLabel: 'Vent' });
  const undoExposure = history.prepare('cabane', 'undo', one);
  assert.deepEqual(undoExposure.document, base);
  history.commit(undoExposure);
  assert.equal(history.prepare('cabane', 'undo', base), null);
  const redo = history.prepare('cabane', 'redo', base);
  assert.deepEqual(redo.document, one);
  history.commit(redo);
  history.record('cabane', one, exposed(one, 4), 'Luminosité', { group: 'render.exposure' });
  assert.equal(history.view().canRedo, false, 'a new edit clears the redo stack');
  assert.ok(views.length >= 5 && views.every((view) => typeof view.canUndo === 'boolean'));
  unsubscribe();
});

test('C123 relecture n°8 : un pas par geste ; chaque action discrète a le sien', () => {
  const { clock, history } = clockedHistory();
  // A wind arrow drag: pointerdown, one edit per move, pointerup.
  history.endGesture();
  let document = base;
  for (let i = 1; i <= 40; i++) {
    clock.t += 16;
    const next = windy(document, [i / 4, 0, 0]);
    history.record('cabane', document, next, 'Vent', { group: 'wind' });
    document = next;
  }
  history.endGesture();
  assert.equal(history.size('cabane'), 1, 'one drag, one step');
  // Two preset clicks 50 ms apart (Brise then Tempête): each click is its own step.
  clock.t += 50;
  history.endGesture();
  const breeze = windy(document, [0.3, 0, 0]);
  history.record('cabane', document, breeze, 'Vent', { group: 'wind' });
  clock.t += 50;
  history.endGesture();
  const storm = windy(breeze, [2, 0, 0]);
  history.record('cabane', breeze, storm, 'Vent', { group: 'wind' });
  assert.equal(history.size('cabane'), 3);
  assert.deepEqual(history.prepare('cabane', 'undo', storm).document, breeze, 'undo returns to Brise, not before it');
  // A discrete edit never merges, even inside one gesture.
  const radius = validateSceneDocument({ ...storm, toolRadii: { eau: 1.5 } });
  history.record('cabane', storm, radius, 'Rayon d’action', { group: 'toolRadii', discrete: true });
  const radius2 = validateSceneDocument({ ...storm, toolRadii: { eau: 2 } });
  history.record('cabane', radius, radius2, 'Rayon d’action', { group: 'toolRadii', discrete: true });
  assert.equal(history.size('cabane'), 5);
  // Keyboard on a slider: a held key (repeats) and quick presses of the same key group;
  // the same key after the delay, or another key, opens a new step.
  document = radius2;
  const press = (key, repeat = false) => { history.keyGesture(key, repeat); const next = exposed(document, (document.render.exposure ?? 1) + 0.05); history.record('cabane', document, next, 'Luminosité', { group: 'render.exposure' }); document = next; };
  press('ArrowRight'); clock.t += 30; press('ArrowRight', true); clock.t += 30; press('ArrowRight', true);
  clock.t += 200; press('ArrowRight');
  assert.equal(history.size('cabane'), 6, 'held then quickly pressed again: one step');
  clock.t += historyModule.HISTORY_KEY_GROUP_MS + 1; press('ArrowRight');
  assert.equal(history.size('cabane'), 7);
  clock.t += 10; press('ArrowLeft');
  assert.equal(history.size('cabane'), 8);
  // Returning a slider to its start within the gesture cancels the step.
  const back = exposed(document, 9);
  history.record('cabane', document, back, 'Luminosité', { group: 'render.exposure' });
  history.record('cabane', back, document, 'Luminosité', { group: 'render.exposure' });
  assert.equal(history.size('cabane'), 8);
  // An undo seals the step below: a later edit in the same gesture does not merge into it.
  const undo = history.prepare('cabane', 'undo', document);
  history.commit(undo);
  const again = exposed(undo.document, 3.3);
  history.record('cabane', undo.document, again, 'Luminosité', { group: 'render.exposure' });
  assert.deepEqual(history.prepare('cabane', 'undo', again).document, undo.document);
});

test('C123 contrôle n°8 : seule la fin du geste qui a ouvert le pas le ferme', () => {
  const { clock, history } = clockedHistory();
  let document = base;
  const edit = () => { const next = windy(document, [(document.flow.wind?.[0] ?? 0) + 0.1, 0, 0]); history.record('cabane', document, next, 'Vent', { group: 'wind' }); document = next; };
  // Held arrow key: a foreign touch (scene) pressed, released and clicked meanwhile.
  history.keyGesture('ArrowRight', false); edit();
  history.pointerStart(7, false); history.pointerEnd(7); history.click(false);
  clock.t += 30; history.keyGesture('ArrowRight', true); edit();
  assert.equal(history.size('cabane'), 1);
  // A drag: another pointer released does not close it; its own release does.
  history.pointerStart(1, true); edit();
  history.pointerStart(2, false); history.pointerStart(3, true); history.pointerEnd(2); history.pointerEnd(3); edit();
  history.pointerEnd(1); history.click(true);
  assert.equal(history.size('cabane'), 2);
  edit();
  assert.equal(history.size('cabane'), 3, 'after its own release the next edit opens a step');
  // A click on another setting after keys opens a new step; a missed release is recovered by the next press.
  history.keyGesture('ArrowRight', false); edit();
  history.click(true); edit();
  assert.equal(history.size('cabane'), 5);
  history.pointerStart(1, true); edit();
  history.pointerStart(1, true); edit();
  assert.equal(history.size('cabane'), 7);
});

test('C123 contrôle final n°8 : un relâchement perdu ne garde pas le geste ouvert', () => {
  const { clock, history } = clockedHistory();
  let document = base;
  const edit = () => { const next = windy(document, [(document.flow.wind?.[0] ?? 0) + 0.1, 0, 0]); history.record('cabane', document, next, 'Vent', { group: 'wind' }); document = next; };
  // A drag whose release never reaches the page, a key two seconds later, then another pointer.
  history.pointerStart(1, true); edit(); clock.t += 100; edit();
  clock.t += 2000; history.keyGesture('ArrowRight', false); edit();
  clock.t += 2000; history.pointerStart(5, true); edit();
  assert.equal(history.size('cabane'), 3, 'three gestures give three steps');
  // A live drag keeps absorbing its own edits and a second finger, however long it lasts.
  history.pointerEnd(5);
  history.pointerStart(1, true);
  for (let i = 0; i < 6; i += 1) { clock.t += 1000; edit(); }
  history.pointerStart(3, true); edit();
  assert.equal(history.size('cabane'), 4);
  // Two presses of the same key exactly `keyGroupMs` apart are two steps; closer, one.
  history.pointerEnd(1);
  history.keyGesture('ArrowRight', false); edit();
  clock.t += 499; history.keyGesture('ArrowRight', false); edit();
  assert.equal(history.size('cabane'), 5);
  clock.t += 500; history.keyGesture('ArrowRight', false); edit();
  assert.equal(history.size('cabane'), 6);
});

test('C123 : historique borné à 100 pas, indépendant par emplacement', () => {
  const { history } = clockedHistory();
  let document = base;
  for (let i = 1; i <= HISTORY_LIMIT + 5; i++) {
    history.endGesture();
    const next = exposed(document, i / 10);
    history.record('cabane', document, next, 'Luminosité', { group: 'render.exposure' });
    document = next;
  }
  assert.equal(history.size('cabane'), HISTORY_LIMIT);
  history.record('bois', createSceneDocument('bois', 'S'), exposed(createSceneDocument('bois', 'S'), 7), 'Luminosité');
  history.focus('bois');
  assert.equal(history.view().canUndo, true);
  let undone = 0;
  for (let move; (move = history.prepare('cabane', 'undo', document)); undone++) {
    document = move.document;
    history.commit(move);
  }
  assert.equal(undone, HISTORY_LIMIT);
  assert.equal(document.render.exposure, 0.5, 'the five oldest steps were dropped');
  assert.equal(history.size('bois'), 1, 'another slot keeps its own history');
  assert.equal(history.invalidate('bois'), true);
  assert.equal(history.invalidate('bois'), false);
  assert.equal(history.view().canUndo, false);
});

test('C123 relecture n°1 : une pile ne vit que sur la révision où elle a été construite', () => {
  const { history } = clockedHistory();
  history.record('cabane', base, exposed(base, 2.5), 'Luminosité', { revision: '10:a' });
  assert.equal(history.validate('cabane', '10:a'), false);
  history.retoken('cabane', '11:a');
  assert.equal(history.validate('cabane', '11:a'), false, 'this tab saved again without an undoable change');
  assert.equal(history.validate('cabane', '12:b'), true, 'another revision, even with equal values');
  assert.equal(history.size('cabane'), 0);
  assert.equal(history.validate('bois', 'x'), false, 'no pile, nothing to drop');
});

test('C123 : un document modifié hors de l’historique rend le pas périmé ; la sélection d’outil n’en fait pas partie', () => {
  const { history } = clockedHistory();
  const edited = exposed(base, 2.5);
  history.record('cabane', base, edited, 'Luminosité');
  const withTool = validateSceneDocument({ ...edited, selectedTool: 'eau', paddleSettings: { shape: 'barre', target: [0, 0.5, 0], angle: 0.2 } });
  const move = history.prepare('cabane', 'undo', withTool);
  assert.equal(move.document.render.exposure, base.render.exposure);
  assert.equal(move.document.selectedTool, 'eau', 'undo leaves the tool selection and the live paddle pose');
  assert.deepEqual(move.document.paddleSettings, withTool.paddleSettings);
  assert.equal(history.prepare('cabane', 'undo', exposed(base, 4)), 'stale');
  history.record('cabane', withTool, validateSceneDocument({ ...withTool, selectedTool: 'souffle' }), 'Outil');
  assert.equal(history.size('cabane'), 1, 'selection alone records nothing');
  assert.deepEqual(changedSettings(base, validateSceneDocument({ ...base, tier: 'M' })), [['tier']]);
  assert.equal(settingsNeedRebuild(base, validateSceneDocument({ ...base, tier: 'M' })), true);
  assert.equal(settingsNeedRebuild(base, validateSceneDocument({ ...base, domainSteps: [0.5, 0, 0] })), true);
  assert.equal(settingsNeedRebuild(base, edited), false);
});

test('C123 : appliquer un pas ne change que ses réglages et rend la valeur de recette d’une clé absente', () => {
  const calls = [];
  const core = {
    renderProfile: 'balanced', toolRadiusScales: {},
    applyOverrides: (patch) => calls.push(['overrides', structuredClone(patch)]),
    setGust: (gust) => calls.push(['gust', gust]), setCarriedPilot: (lit) => calls.push(['pilot', lit]),
    setCameraPose: (pose) => calls.push(['camera', pose]),
  };
  const recipe = getPreset('cabane');
  const from = validateSceneDocument({ ...windy(exposed(base, 2.5), [3, 0, 0]), gust: { frequency: 12, peak: [4, 0, 0], spread: 0, variation: 0, durationVariation: 0, gapVariation: 0 } });
  const to = validateSceneDocument({ ...base, render: { ...base.render }, camera: { ...base.camera, fov: 40 } });
  delete to.render.exposure;
  applySceneDelta(core, from, to);
  const overrides = calls.find(([kind]) => kind === 'overrides')[1];
  assert.deepEqual(Object.keys(overrides).sort(), ['flow', 'render']);
  assert.deepEqual(overrides.flow, { wind: (recipe.flow?.wind ?? DEFAULT_FLOW.wind) });
  assert.deepEqual(overrides.render, { exposure: recipe.render?.exposure ?? DEFAULT_RENDER.exposure });
  assert.deepEqual(calls.find(([kind]) => kind === 'gust'), ['gust', undefined]);
  assert.equal(calls.find(([kind]) => kind === 'camera')[1].fov, 40);
  assert.equal(calls.some(([kind]) => kind === 'pilot'), false);
});

test('C123 relecture n°3 : une surcharge Expert égale à la recette est appliquée telle quelle sous un profil', () => {
  const recipe = { ...DEFAULT_RENDER, ...getPreset('cabane').render };
  for (const profile of ['fluid', 'detailed', 'ultra']) {
    const managed = resolveProfileRenderPatch(profile, recipe, 'cabane');
    // Every Expert render setting the profile manages (Halo, lueur, netteté…).
    for (const descriptor of PARAMETERS.filter((item) => item.section === 'render' && item.key in managed)) {
      const key = descriptor.key;
      const value = recipe[key];
      const other = Math.min(descriptor.max, value + descriptor.step * 4) === value ? value - descriptor.step * 4 : Math.min(descriptor.max, value + descriptor.step * 4);
      const authored = validateSceneDocument({ ...base, render: { ...base.render, [key]: value } });
      const moved = validateSceneDocument({ ...base, render: { ...base.render, [key]: other } });
      const patches = [];
      const core = { renderProfile: profile, applyOverrides: (patch) => patches.push(patch), setCameraPose() {} };
      applySceneDelta(core, moved, authored);
      assert.equal(patches[0]?.render?.[key], value, `${profile} ${descriptor.label}: the saved value reaches the engine`);
      // An absent key still falls back to the profile value.
      const absent = structuredClone(authored);
      delete absent.render[key];
      patches.length = 0;
      applySceneDelta(core, moved, validateSceneDocument(absent));
      if (!(key in validateSceneDocument(absent).render)) assert.equal(patches[0]?.render?.[key], managed[key] ?? value);
    }
  }
});

test('C123 relecture n°2 : la caméra restaurée ne poursuit pas l’inertie de l’orbite', () => {
  const camera = new PerspectiveCamera(42, 1, 0.01, 100);
  const controls = new OrbitControls(camera);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  const setPose = (pose) => {
    camera.position.set(...pose.position);
    controls.target.set(...pose.target);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    controls.update();
  };
  const before = { position: [0, 1, 4], target: [0, 1, 0], fov: 42 };
  setPose(before);
  // A right-button orbit leaves angular velocity that damping spends over many frames.
  controls._sphericalDelta.theta = 0.6;
  controls._panOffset.set(0.2, 0, 0);
  for (let i = 0; i < 3; i++) controls.update();
  const moved = { position: camera.position.toArray(), target: controls.target.toArray(), fov: 42 };
  const core = { controls, setCameraPose: setPose, applyOverrides() {} };
  applySceneDelta(core, validateSceneDocument({ ...base, camera: moved }), validateSceneDocument({ ...base, camera: before }));
  for (let frame = 0; frame < 60; frame++) controls.update();
  const distance = Math.hypot(...camera.position.toArray().map((value, axis) => value - before.position[axis]));
  assert.ok(distance < 1e-6, `camera ${distance.toFixed(4)} away from the restored pose after 60 frames`);
  assert.equal(controls.enableDamping, true, 'damping stays enabled for the next orbit');
});

test('C123 : Cmd/Ctrl+Z hors des champs de texte et des dialogues d’aide, sans conflit avec les autres raccourcis', async () => {
  // Minimal DOM doubles: closest() walks a parent chain by tag, role and contenteditable.
  class Element {
    constructor(tag, attributes = {}, parent = null) { Object.assign(this, { tag, attributes, parent }); }
    matches(selector) {
      return selector.split(',').map((part) => part.trim()).some((part) => {
        if (part === 'textarea') return this.tag === 'textarea';
        const role = /^\[role="(\w+)"\]$/.exec(part);
        if (role) return this.attributes.role === role[1];
        if (part.startsWith('[contenteditable]')) return 'contenteditable' in this.attributes && this.attributes.contenteditable !== 'false';
        return false;
      });
    }
    closest(selector) { for (let node = this; node; node = node.parent) if (node.matches(selector)) return node; return null; }
  }
  class HTMLInputElement extends Element { constructor(type, parent) { super('input', {}, parent); this.type = type; } }
  let modal = null;
  Object.assign(globalThis, { Element, HTMLInputElement, document: { activeElement: null, querySelector: (selector) => selector === 'dialog:modal' ? modal : null } });
  const { studioHistoryShortcut, acceptsStudioShortcut } = await import('../src/app/keyboardShortcuts.ts');
  const body = new Element('body');
  const key = (init, target = body) => ({ key: 'z', target, composedPath: () => [target], defaultPrevented: false, isComposing: false,
    altKey: false, shiftKey: false, metaKey: false, ctrlKey: false, repeat: false, ...init });
  assert.equal(studioHistoryShortcut(key({ metaKey: true })), 'undo');
  assert.equal(studioHistoryShortcut(key({ ctrlKey: true })), 'undo');
  assert.equal(studioHistoryShortcut(key({ metaKey: true, shiftKey: true, key: 'Z' })), 'redo');
  assert.equal(studioHistoryShortcut(key({ ctrlKey: true, shiftKey: true, key: 'Z' })), 'redo');
  assert.equal(studioHistoryShortcut(key({ ctrlKey: true, key: 'y' })), 'redo');
  assert.equal(studioHistoryShortcut(key({ metaKey: true, key: 'y' })), null, 'Cmd+Y is not redo');
  assert.equal(studioHistoryShortcut(key({})), null, 'a plain Z stays free');
  assert.equal(studioHistoryShortcut(key({ metaKey: true, altKey: true })), null);
  assert.equal(studioHistoryShortcut(key({ metaKey: true, ctrlKey: true })), null);
  assert.equal(studioHistoryShortcut(key({ metaKey: true, isComposing: true })), null);
  assert.equal(studioHistoryShortcut(key({ metaKey: true, defaultPrevented: true })), null);
  for (const target of [new HTMLInputElement('text', body), new HTMLInputElement('search', body), new HTMLInputElement('number', body),
    new Element('textarea', {}, body), new Element('span', {}, new Element('div', { contenteditable: '' }, body)), new Element('div', { role: 'combobox' }, body)]) {
    assert.equal(studioHistoryShortcut(key({ metaKey: true }, target)), null, `text editing keeps the browser undo (${target.tag})`);
  }
  for (const target of [new HTMLInputElement('range', body), new HTMLInputElement('checkbox', body), new Element('select', {}, body), new Element('button', {}, body)]) {
    assert.equal(studioHistoryShortcut(key({ ctrlKey: true }, target)), 'undo', `a slider or a select is not text editing (${target.tag})`);
  }
  assert.equal(acceptsStudioShortcut(key({ metaKey: true })), false, 'modified keys never reach the one-key shortcuts');
  // C123 relecture n°7: the keyboard help and the export sheet cover the scene.
  for (const id of ['keyboard-help', 'sheet-dialog']) {
    modal = { id };
    assert.equal(studioHistoryShortcut(key({ metaKey: true })), null, `no undo behind the ${id} dialog`);
  }
  modal = { id: 'expert-drawer' };
  assert.equal(studioHistoryShortcut(key({ metaKey: true }, new HTMLInputElement('range', body))), 'undo', 'Expert sliders keep undo');
});

console.log('[app:history] PASS · pile, gestes, actions discrètes, bornes, emplacements, révision de pile, pas périmé, application partielle, surcharges sous profil, inertie de caméra, clavier et dialogues (CPU).');
