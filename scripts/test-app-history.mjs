import assert from 'node:assert/strict';
import test from 'node:test';
import { createSceneDocument, validateSceneDocument } from '../src/core/persistence/index.ts';
import { HISTORY_GROUP_MS, HISTORY_LIMIT, changedSettings, createSceneHistory, settingsNeedRebuild } from '../src/app/sceneHistory.ts';
import { applySceneDelta } from '../src/app/sceneState.ts';
import { getPreset } from '../src/core/presets.ts';
import { DEFAULT_FLOW } from '../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER } from '../src/core/render/flameShading.ts';

const turn = () => new Promise((resolve) => setImmediate(resolve));
const base = createSceneDocument('cabane', 'S');
const exposed = (document, exposure) => validateSceneDocument({ ...document, render: { ...document.render, exposure } });
const windy = (document, wind) => validateSceneDocument({ ...document, flow: { ...document.flow, wind } });
const clockedHistory = (options = {}) => {
  const clock = { t: 0 };
  return { clock, history: createSceneHistory({ now: () => clock.t, ...options }) };
};

test('C123 : pile annuler/rétablir, une modification efface le rétablissement', async () => {
  const { clock, history } = clockedHistory();
  history.focus('cabane');
  const views = [];
  const unsubscribe = history.subscribe((view) => views.push(view));
  const one = exposed(base, 2.5);
  history.record('cabane', base, one, 'Exposition', 'render.exposure');
  clock.t += 2 * HISTORY_GROUP_MS;
  await turn();
  const two = windy(one, [1, 0, 0]);
  history.record('cabane', one, two, 'Vent', 'wind');
  assert.deepEqual(history.view(), { canUndo: true, canRedo: false, undoLabel: 'Vent', redoLabel: '' });
  const undoWind = history.prepare('cabane', 'undo', two);
  assert.deepEqual(undoWind.document, one);
  assert.equal(history.commit(undoWind), true);
  assert.equal(history.commit(undoWind), false, 'a step is applied once');
  assert.deepEqual(history.view(), { canUndo: true, canRedo: true, undoLabel: 'Exposition', redoLabel: 'Vent' });
  const undoExposure = history.prepare('cabane', 'undo', one);
  assert.deepEqual(undoExposure.document, base);
  history.commit(undoExposure);
  assert.equal(history.prepare('cabane', 'undo', base), null);
  const redo = history.prepare('cabane', 'redo', base);
  assert.deepEqual(redo.document, one);
  history.commit(redo);
  history.record('cabane', one, exposed(one, 4), 'Exposition', 'render.exposure');
  assert.equal(history.view().canRedo, false, 'a new edit clears the redo stack');
  assert.equal(history.view().undoLabel, 'Exposition');
  assert.ok(views.length >= 5 && views.every((view) => typeof view.canUndo === 'boolean'));
  unsubscribe();
});

test('C123 : regroupement par réglage dans la fenêtre, par tâche pour un changement groupé', async () => {
  const { clock, history } = clockedHistory();
  history.focus('cabane');
  // A wind arrow drag: one edit per pointer move, a few ms apart.
  let document = base;
  for (let i = 1; i <= 40; i++) {
    await turn();
    clock.t += 16;
    const next = windy(document, [i / 4, 0, 0]);
    history.record('cabane', document, next, 'Vent', 'wind');
    document = next;
  }
  assert.equal(history.size('cabane'), 1, 'one drag, one step');
  assert.deepEqual(history.prepare('cabane', 'undo', document).document, base);
  // Another setting, or the same one after the window, opens a new step.
  clock.t += 10;
  await turn();
  const exposure = exposed(document, 3);
  history.record('cabane', document, exposure, 'Exposition', 'render.exposure');
  assert.equal(history.size('cabane'), 2);
  clock.t += HISTORY_GROUP_MS + 1;
  await turn();
  const later = exposed(exposure, 3.5);
  history.record('cabane', exposure, later, 'Exposition', 'render.exposure');
  assert.equal(history.size('cabane'), 3);
  // A grouped change (C122 wind preset) through several edit calls in one task.
  await turn();
  clock.t += 5000;
  const gusty = windy(later, [0, 0, 2]);
  history.record('cabane', later, gusty, 'Vent', 'wind');
  const both = exposed(gusty, 1);
  history.record('cabane', gusty, both, 'Exposition', 'render.exposure');
  assert.equal(history.size('cabane'), 4);
  assert.equal(history.view().undoLabel, 'Plusieurs réglages');
  assert.deepEqual(history.prepare('cabane', 'undo', both).document, later);
  // Returning a slider to its value cancels the step instead of recording a no-op.
  await turn();
  clock.t += 5000;
  const moved = exposed(both, 9);
  history.record('cabane', both, moved, 'Exposition', 'render.exposure');
  clock.t += 50;
  history.record('cabane', moved, both, 'Exposition', 'render.exposure');
  assert.equal(history.size('cabane'), 4);
  // An undo seals the step below: a later edit never merges into it.
  const undo = history.prepare('cabane', 'undo', both);
  history.commit(undo);
  history.record('cabane', later, exposed(later, 3.6), 'Exposition', 'render.exposure');
  assert.equal(history.size('cabane'), 4, 'redo cleared, new step after the sealed one');
  assert.deepEqual(history.prepare('cabane', 'undo', exposed(later, 3.6)).document, later);
});

test('C123 : historique borné à 100 pas, indépendant par emplacement', async () => {
  const { clock, history } = clockedHistory();
  let document = base;
  for (let i = 1; i <= HISTORY_LIMIT + 5; i++) {
    clock.t += 2 * HISTORY_GROUP_MS;
    await turn();
    const next = exposed(document, i / 10);
    history.record('cabane', document, next, 'Exposition', 'render.exposure');
    document = next;
  }
  assert.equal(history.size('cabane'), HISTORY_LIMIT);
  history.record('bois', createSceneDocument('bois', 'S'), exposed(createSceneDocument('bois', 'S'), 7), 'Exposition');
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

test('C123 : un document modifié hors de l’historique rend le pas périmé ; la sélection d’outil n’en fait pas partie', () => {
  const { history } = clockedHistory();
  const edited = exposed(base, 2.5);
  history.record('cabane', base, edited, 'Exposition');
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

test('C123 : Cmd/Ctrl+Z hors des champs de texte, sans conflit avec les autres raccourcis', async () => {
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
  Object.assign(globalThis, { Element, HTMLInputElement, document: { activeElement: null } });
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
  globalThis.document.querySelector = () => null;
  assert.equal(acceptsStudioShortcut(key({ metaKey: true })), false, 'modified keys never reach the one-key shortcuts');
});

console.log('[app:history] PASS · pile, regroupement, changement groupé, bornes, emplacements, pas périmé, application partielle (CPU).');
