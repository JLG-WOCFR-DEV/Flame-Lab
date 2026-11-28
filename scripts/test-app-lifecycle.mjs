import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { applyStudioScene, initialStudioProfile, saveStudioProfile, studioEngineForProfile, studioRenderOverrides } from '../src/app/studioProfiles.ts';
import { createCoreHost } from '../src/app/coreHost.ts';
import { createSceneDocument, loadAutosave, saveAutosave, validateSceneDocument } from '../src/core/persistence/index.ts';
import { clearRestoredDisplacedScene, loadDisplacedScene, saveDisplacedScene } from '../src/app/sceneState.ts';
import { studioSceneEditState, studioSceneUrl } from '../src/app/scenes/catalogue.ts';
import { ScenePaddle } from '../src/core/ScenePaddle.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { getPreset, presetSupportsPaddle } from '../src/core/presets.ts';

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
let devices = 0;
let peak = 0;
const events = [];
function fake(name, warmup = () => Promise.resolve()) {
  devices += 1;
  peak = Math.max(peak, devices);
  let disposed = false;
  let running = false;
  let paused = false;
  return {
    name,
    get isRunning() { return running; },
    get isPaused() { return paused; },
    setPaused(value) { paused = value; events.push(`${name}:${value ? 'pause' : 'resume'}`); },
    stop: () => { running = false; events.push(`${name}:stop`); },
    start: () => { assert.ok(!disposed); running = true; events.push(`${name}:start`); },
    warmup: () => { events.push(`${name}:warmup`); return warmup(); },
    dispose: () => { if (!disposed) { disposed = true; running = false; devices -= 1; events.push(`${name}:dispose`); } },
  };
}
const unexpected = (error) => { throw error; };
const creation = deferred();
let firstSignal;
let firstReady = 0;
const first = createCoreHost(async (signal) => { firstSignal = signal; await creation.promise; return fake('cancelled'); }, () => { firstReady += 1; }, unexpected);
await tick();
first.dispose();
first.dispose();
assert.ok(firstSignal.aborted);
let secondCreated = false;
const second = createCoreHost(async () => { secondCreated = true; return fake('live'); }, (core) => core.start(), unexpected);
await tick();
assert.equal(secondCreated, false, 'second mount waits for the cancelled create');
creation.resolve();
await first.settled;
await tick();
assert.equal(firstReady, 0);
assert.ok(second.current);
assert.equal(peak, 1);
events.length = 0;
assert.equal(await second.rebuild(() => events.push('change')), true);
assert.deepEqual(events, ['live:stop', 'change', 'live:warmup', 'live:start']);
assert.equal(second.current.isRunning, true, 'a running rebuild resumes');
second.current.setPaused(true);
events.length = 0;
assert.equal(await second.rebuild(() => events.push('change-paused')), true);
assert.deepEqual(events, ['live:stop', 'change-paused', 'live:warmup', 'live:start'],
  'a paused rebuild restarts the render loop after warmup');
assert.equal(second.current.isRunning, true);
assert.equal(second.current.isPaused, true);
second.current.setPaused(false);
events.length = 0;
assert.equal(await second.rebuild(() => events.push('change-resumed')), true);
assert.deepEqual(events, ['live:stop', 'change-resumed', 'live:warmup', 'live:start']);
second.dispose();
await second.settled;
assert.equal(devices, 0);

const warmup = deferred();
let thirdReady = false;
const third = createCoreHost(async () => fake('warming', () => warmup.promise), () => { thirdReady = true; }, unexpected);
await tick();
assert.ok(thirdReady);
events.length = 0;
const rebuild = third.rebuild(() => events.push('rebuild'));
assert.equal(await third.rebuild(() => assert.fail('overlapping mutation')), false);
assert.deepEqual(events, ['warming:stop', 'rebuild', 'warming:warmup']);
third.dispose();
let fourthReady = false;
const fourth = createCoreHost(async () => fake('next'), () => { fourthReady = true; }, unexpected);
await tick();
assert.equal(fourthReady, false, 'next renderer waits for abandoned warmup');
warmup.resolve();
assert.equal(await rebuild, false);
await third.settled;
await tick();
assert.ok(fourthReady);
assert.ok(!events.includes('warming:start'), 'never restart after unmount');
fourth.dispose();
await fourth.settled;

let failure;
const failed = createCoreHost(async () => { throw new Error('WebGPU absent'); }, () => assert.fail('unexpected ready'), (error) => { failure = error; });
await failed.settled;
assert.equal(failure.message, 'WebGPU absent');
failed.dispose();
assert.equal(devices, 0);
assert.equal(peak, 1);

// Execute the real hook callbacks/effect with CPU refs and setters. This reaches
// the second restart after decor loading, readiness on a paused frame, and retry.
const { code } = await transformWithOxc(await readFile(new URL('../src/app/useFlameStudio.ts', import.meta.url), 'utf8'), 'useFlameStudio.ts');
const hook = parseAst(code).body.map((node) => node.declaration ?? node)
  .find((node) => node.type === 'FunctionDeclaration' && node.id?.name === 'useFlameStudio');
const callbacks = new Map(hook.body.body.filter((node) => node.type === 'VariableDeclaration')
  .flatMap((node) => node.declarations).map((node) => [node.id.name, node.init]));
const effect = hook.body.body.map((node) => node.expression)
  .find((node) => node?.callee?.name === 'useEffect' && code.slice(node.start, node.end).includes('createCoreHost')).arguments[0];
const invoke = (node, ...args) => runInNewContext(`(${code.slice(node.start, node.end)})`, context)(...args);
const instances = [];
let failDecor = false;
let startupSelections = 0;
const savedStartupTiers = [];
const context = {
  createCoreHost, createSceneDocument, applyStudioScene, studioRenderOverrides, saveStudioProfile, getPreset, presetSupportsPaddle,
  profileRef: { current: 'balanced' }, setProfile() {},
  canDetectStudioProfile: () => true, requestedStudioEngine: () => 'tsl',
  startupRenderProfile: () => 'fluid', navigator: { gpu: {} }, URL,
  detectStartupTier: async () => { startupSelections++; return 'S'; },
  saveStartupTier: (tier) => { savedStartupTiers.push(tier); },
  // Normalise VM-realm object prototypes before the strict document validator.
  validateSceneDocument: (document) => validateSceneDocument(structuredClone(document)),
  createStudioEngine: async (options) => {
    assert.equal(options.tier, context.documentRef.current.tier);
    if (!instances.length) assert.equal(options.tier, 'S', 'choose the startup tier before GPU creation');
    const core = fake(`studio-${instances.length}`);
    const listeners = new Set();
    Object.assign(core, {
      gridTier: 'M', renderProfile: options.renderProfile,
      setRenderProfile(profile) { core.renderProfile = profile; events.push(`profile:${profile}`); },
      setRenderParams() {},
      setPreset() {}, setCameraPose() {}, applyOverrides() {}, setToolInput() {},
      setTier(tier) { core.gridTier = tier; },
      onMetrics(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      emitMetrics(simulationTime = 0.5) { for (const listener of listeners) listener({ simulationTime, fps: 60, quality: { suggestedTier: null } }); },
    });
    instances.push(core);
    return core;
  },
  canvasRef: { current: {} }, coreRef: { current: null }, hostRef: { current: null },
  simplePreviewRef: { current: null },
  displacedRestoreRef: { current: null },
  paddleActive: false, paddleRequestRef: { current: null },
  setPaddleActive(value) { context.paddleActive = value; }, setPaddleChange() {}, setPaddleNotice() {},
  documentRef: { current: createSceneDocument('bois', 'M') }, studioSceneRef: { current: { preset: 'bois' } },
  decorRef: { current: null }, decorReadyRef: { current: false }, cameraWatchRef: { current: null },
  preparingRef: { current: true }, pausedRef: { current: false }, paused: false,
  startupTierPending: { current: true },
  phase: 'loading', ready: false, presetId: 'bois', tier: 'M', attempt: 0,
  setPaused(value) { context.paused = value; },
  setPhase(value) { context.phase = value; context.ready = value === 'ready'; },
  setError(value) { context.error = value; }, setHud() {}, setNotice() {},
  setPreparationPreset(value) { context.preparationPreset = value; },
  setAttempt(update) { context.attempt = update(context.attempt); },
  commitDocument(document) { context.documentRef.current = document; context.presetId = document.preset; context.tier = document.tier; },
  attachAudio: () => () => {},
  watchSceneCamera: () => ({ flush() {}, cancel() {}, dispose() {} }),
  createSceneSession: () => ({ clear() {}, dispose() {}, reattach: () => false, load: async () => {
    events.push('decor:load');
    if (failDecor) { failDecor = false; throw new Error('Décor indisponible'); }
    return true;
  } }),
  studioSceneUrl: (url) => url,
  window: { addEventListener() {}, removeEventListener() {} },
  history: { replaceState() {} }, location: { href: 'http://localhost/', pathname: '/', search: '', hash: '' },
  performance: { now: () => 1000 },
};
context.rebuildDocument = (...args) => invoke(callbacks.get('rebuildDocument'), ...args);
context.retry = () => invoke(callbacks.get('retry'));
let cleanup = invoke(effect);
await tick();
let studioCore = instances.at(-1);
assert.equal(context.documentRef.current.tier, 'S', 'first-visit tier chosen before creating the core');
assert.equal(startupSelections, 1);
assert.deepEqual(savedStartupTiers, ['S'], 'first-visit choice recorded apart from the autosave');
assert.equal(studioCore.renderProfile, 'fluid', 'use the detected render profile before engine creation');
assert.equal(studioCore.isRunning, true, 'initial startup runs by default');
assert.equal(studioCore.isPaused, false);
studioCore.emitMetrics(0.1);
assert.equal(context.phase, 'loading', 'active simulation still waits for its initial steps');
studioCore.emitMetrics();
assert.equal(context.phase, 'ready');
events.length = 0;
invoke(callbacks.get('togglePause'));
assert.equal(studioCore.isRunning, true, 'menu pause keeps orbit and Expert rendering live');
assert.equal(studioCore.isPaused, true);
assert.deepEqual(events, [`${studioCore.name}:pause`], 'menu pause only changes simulation playback');
assert.equal(context.paused, true);
for (const args of [['bois', 'S'], ['torche', 'S'], ['torche', 'S', true]]) {
  events.length = 0;
  assert.equal(await invoke(callbacks.get('rebuild'), ...args), true);
  assert.equal(studioCore.isRunning, true, 'quality, recipe and recipe reset restart rendering');
  assert.equal(studioCore.isPaused, true, 'quality, recipe and recipe reset preserve simulation pause');
  assert.equal(context.paused, true);
  assert.equal(context.phase, 'warming', 'readiness waits for a frame after decor attachment');
  assert.deepEqual(events.slice(-2), ['decor:load', `${studioCore.name}:start`]);
  studioCore.emitMetrics(1 / 60);
  assert.equal(context.phase, 'ready', 'first paused frame is ready without reaching 0.25 simulated seconds');
}
failDecor = true;
assert.equal(await invoke(callbacks.get('rebuild'), 'torche', 'S', true), false);
assert.equal(context.phase, 'error');
invoke(callbacks.get('retry'));
assert.equal(context.phase, 'loading');
assert.equal(context.attempt, 1);
cleanup();
events.length = 0;
cleanup = invoke(effect);
await tick();
studioCore = instances.at(-1);
assert.equal(instances.length, 2);
assert.equal(startupSelections, 1, 'retry does not reclassify a tier chosen earlier in this visit');
assert.equal(context.phase, 'loading');
assert.equal(studioCore.isRunning, true, 'retry from pause starts the replacement render loop');
assert.equal(studioCore.isPaused, true, 'retry restores pause on the replacement core');
assert.equal(context.paused, true);
assert.ok(events.indexOf(`${studioCore.name}:pause`) < events.indexOf(`${studioCore.name}:start`));
studioCore.emitMetrics(0);
assert.equal(context.phase, 'ready', 'retry is ready on its first paused render even at time zero');
invoke(callbacks.get('togglePause'));
assert.equal(studioCore.isRunning, true);
assert.equal(studioCore.isPaused, false);
assert.equal(context.paused, false, 'explicit menu resume clears pause state');
invoke(callbacks.get('togglePause'));
studioCore.start();
studioCore.emitMetrics();
assert.equal(context.paused, true, 'lifecycle start does not resume the simulation');
studioCore.setPaused(false);
studioCore.emitMetrics();
assert.equal(context.paused, false, 'the notice follows an external resume on its first metrics');
studioCore.setPaused(true);
studioCore.emitMetrics();
assert.equal(context.paused, true, 'the notice also follows an external pause');
invoke(callbacks.get('togglePause'));
assert.equal(await invoke(callbacks.get('rebuild'), 'bois', 'M'), true);
assert.equal(studioCore.isRunning, true, 'decor loading also resumes a previously running core');
studioCore.emitMetrics();
assert.equal(context.phase, 'ready');
// Exercise the real recipe and palette callbacks on a stopped/rebuilt CPU core.
Object.assign(context, {
  AbortController, setTool() {}, setToolNotice() {}, setGrimoireOpen() {},
  setPaddleNotice(value) { context.paddleNotice = value; },
  changePaddle: (...args) => invoke(callbacks.get('changePaddle'), ...args),
});
Object.assign(studioCore, {
  presetId: 'bois',
  setPreset(id) { this.presetId = id; },
  configurePaddle(id, tier, enabled, pose) {
    this.presetId = id; this.gridTier = tier;
    this.paddle?.dispose();
    const preset = getPreset(id);
    this.paddle = enabled ? new ScenePaddle(createGridSpec(tier, preset.worldHeight, preset.aspect), pose) : null;
  },
});
{
  assert.equal(await context.rebuildDocument(createSceneDocument('bois', 'M')), true);
  studioCore.emitMetrics();
  assert.equal(await context.changePaddle(true), true);
  studioCore.emitMetrics();
  studioCore.paddle.setTarget([0, 0.6, 0.12], Math.PI / 6);
  for (let i = 0; i < 60; i++) studioCore.paddle.step(1 / 60);
  studioCore.paddle.setTarget([0.1, 0.7, 0.16], Math.PI / 4);
  const snapshot = (paddle) => [paddle.mesh.position.toArray(), paddle.mesh.rotation.z, paddle.target, paddle.targetAngle];
  const expected = structuredClone(snapshot(studioCore.paddle));
  const warmup = studioCore.warmup;
  const gate = deferred();
  let atWarmup;
  studioCore.warmup = () => {
    if (!studioCore.paddle) return gate.promise;
    atWarmup = snapshot(studioCore.paddle);
    return warmup();
  };
  const removal = context.changePaddle(false);
  assert.equal(studioCore.paddle, null);
  invoke(callbacks.get('togglePaddle'));
  gate.resolve();
  assert.equal(await removal, false);
  studioCore.warmup = warmup;
  studioCore.emitMetrics();
  assert.equal(context.paddleActive, true);
  assert.deepEqual(atWarmup, expected, 'pose and destination are restored before the first warmup step');
  assert.equal(await context.changePaddle(false), true);
  studioCore.emitMetrics();
}
// The active autosave may become Brasier, but the whole displaced v1 document survives.
{
  const records = new Map();
  let unavailable = false, autosaveUnavailable = false;
  const localStorage = {
    getItem: (key) => records.get(key) ?? null,
    setItem(key, value) {
      if (unavailable && key.startsWith('flame-studio:palette:')) throw new Error('quota');
      if (autosaveUnavailable && key === 'flame-core:scene:v1') throw new Error('quota');
      records.set(key, value);
    },
    removeItem: (key) => records.delete(key),
  };
  const mockCommit = context.commitDocument;
  Object.assign(context, {
    studioSceneUrl, studioSceneEditState,
    saveAutosave: (document) => saveAutosave(document, localStorage),
    clearRestoredDisplacedScene: (preset, snapshot) => clearRestoredDisplacedScene(preset, snapshot, localStorage),
    saveDisplacedScene: (preset, document) => saveDisplacedScene(preset, document, localStorage),
    loadDisplacedScene: (preset) => loadDisplacedScene(preset, localStorage),
    displacedScenesRef: { current: new Map() },
    setSceneDocument(document) { context.presetId = document.preset; context.tier = document.tier; },
    commitDocument: (...args) => invoke(callbacks.get('commitDocument'), ...args),
    location: new URL('http://localhost/'),
    history: { replaceState(_state, _title, url) { context.location = new URL(url, context.location); } },
  });
  for (const id of ['cabane', 'couloir']) {
    const next = validateSceneDocument({ ...createSceneDocument(id, 'S'), render: { exposure: 2.5 },
      flow: { buoyancy: 2 }, camera: { ...getPreset(id).camera, fov: 42 } });
    assert.equal(await context.rebuildDocument(next), true);
    studioCore.emitMetrics();
    unavailable = id === 'cabane';
    assert.equal(await context.changePaddle(true), true);
    studioCore.emitMetrics();
    assert.equal(context.documentRef.current.preset, 'brasier');
    assert.equal(context.location.searchParams.get('preset'), 'brasier');
    assert.match(context.paddleNotice, new RegExp(`réglages de ${getPreset(id).label} sont gardés`));
    if (id === 'couloir') {
      assert.equal(loadAutosave(localStorage).value.preset, 'brasier');
      context.displacedScenesRef.current.clear(); // New mount can recover the saved copy.
    } else {
      assert.deepEqual(loadAutosave(localStorage).value, next, 'a failed backup leaves the original autosave intact');
      assert.match(context.paddleNotice, /pour cette session/);
    }
    unavailable = false;
    assert.equal(await invoke(callbacks.get('selectPreset'), id), true);
    studioCore.emitMetrics();
    assert.deepEqual(context.documentRef.current, next);
    assert.deepEqual(loadAutosave(localStorage).value, next);
    assert.equal(loadDisplacedScene(id, localStorage), null);
    assert.equal(studioCore.paddle, null);
  }
  // Two independent studio instances share just localStorage. Each rebuild
  // runs the production callbacks, with a gate to interleave the two tabs.
  async function openTab(name) {
    const moduleUrl = new URL('../src/app/coreHost.ts', import.meta.url);
    moduleUrl.searchParams.set('tab', name); // Each tab has a separate module lifetime.
    const { createCoreHost } = await import(moduleUrl.href);
    const core = {
      presetId: 'bois', gridTier: 'S', paddle: null,
      configurePaddle: studioCore.configurePaddle, setPreset: studioCore.setPreset,
      setTier: studioCore.setTier, setCameraPose() {}, applyOverrides() {}, setToolInput() {},
      warmup: async () => {}, start() {}, stop() {}, dispose() { this.paddle?.dispose(); },
    };
    const host = createCoreHost(async () => core, () => {}, (error) => { throw error; });
    await tick();
    const tab = {
      ...context,
      documentRef: { current: createSceneDocument('bois', 'S') },
      studioSceneRef: { current: null },
      displacedScenesRef: { current: new Map() }, displacedRestoreRef: { current: null },
      coreRef: { current: core }, hostRef: { current: host },
      decorRef: { current: { clear() {}, dispose() {}, async load() { return true; } } },
      cameraWatchRef: { current: null }, simplePreviewRef: { current: null },
      preparingRef: { current: false }, decorReadyRef: { current: true }, paddleRequestRef: { current: null },
      location: new URL('http://localhost/'), presetId: 'bois', tier: 'S',
      setPhase(phase) { tab.phase = phase; tab.ready = phase === 'ready'; },
      setPaddleActive(value) { tab.paddleActive = value; },
      setPaddleNotice() {}, setPreparationPreset() {},
      setError(message) { assert.fail(message); },
      setSceneDocument(document) { tab.presetId = document.preset; tab.tier = document.tier; },
      history: { replaceState(_state, _title, url) { tab.location = new URL(url, tab.location); } },
    };
    const call = (name, ...args) => {
      const node = callbacks.get(name);
      return runInNewContext(`(${code.slice(node.start, node.end)})`, tab)(...args);
    };
    tab.commitDocument = (...args) => call('commitDocument', ...args);
    tab.rebuildDocument = (...args) => call('rebuildDocument', ...args);
    return { core, host, tab,
      select: () => call('selectPreset', 'cabane'),
      expose: (exposure) => tab.commitDocument({ ...tab.documentRef.current, render: { exposure } }),
      addPaddle: () => call('changePaddle', true),
      ready() { tab.preparingRef.current = false; tab.setPhase('ready'); },
    };
  }
  const a = await openTab('a'), b = await openTab('b');
  try {
    assert.equal(await a.select(), true);
    a.ready();
    a.expose(2.5);
    assert.equal(await a.addPaddle(), true);
    a.ready();

    assert.equal(await b.select(), true);
    b.ready();
    assert.equal(b.tab.documentRef.current.render.exposure, 2.5);
    b.expose(3.5);
    assert.equal(await b.addPaddle(), true);
    b.ready();
    assert.equal(loadDisplacedScene('cabane', localStorage).document.render.exposure, 3.5);

    assert.equal(await a.select(), true);
    a.ready();
    assert.equal(a.tab.documentRef.current.render.exposure, 3.5, 'a tab restores the latest shared copy');
    assert.equal(loadAutosave(localStorage).value.render.exposure, 3.5);
    assert.equal(loadDisplacedScene('cabane', localStorage), null, 'the restored copy is consumed');

    a.expose(4);
    assert.equal(await a.addPaddle(), true);
    a.ready();
    // The second tab consumes and replaces the copy while the first rebuilds.
    const gate = deferred();
    a.core.warmup = () => gate.promise;
    const restoring = a.select();
    try {
      assert.equal(await b.select(), true);
      b.ready();
      assert.equal(b.tab.documentRef.current.render.exposure, 4);
      b.expose(4.5);
      assert.equal(await b.addPaddle(), true);
      b.ready();
    } finally {
      gate.resolve();
    }
    assert.equal(await restoring, true);
    a.ready();
    assert.equal(a.tab.documentRef.current.render.exposure, 4);
    assert.equal(loadDisplacedScene('cabane', localStorage)?.document.render.exposure, 4.5, 'keep a newer copy created during warmup');
    a.expose(4.25);
    assert.equal(loadDisplacedScene('cabane', localStorage)?.document.render.exposure, 4.5, 'ordinary edits cannot consume another tab’s copy');

    autosaveUnavailable = true;
    assert.equal(await b.select(), true);
    b.ready();
    assert.equal(b.tab.documentRef.current.render.exposure, 4.5);
    assert.equal(loadDisplacedScene('cabane', localStorage)?.document.render.exposure, 4.5, 'keep the copy on autosave failure');
    autosaveUnavailable = false;
    b.expose(5);
    assert.equal(loadAutosave(localStorage).value.render.exposure, 5);
    assert.equal(loadDisplacedScene('cabane', localStorage), null, 'a later successful save consumes the restored copy');
    console.log('[app:palette] PASS · stockage partagé, copie remplacée pendant la reconstruction et reprise après échec de sauvegarde.');
  } finally {
    a.host.dispose();
    b.host.dispose();
    await Promise.all([a.host.settled, b.host.settled]);
  }
  records.set('flame-studio:palette:scene:v1:cabane', 'corrompu');
  records.set('flame-studio:palette:scene:v1:couloir', JSON.stringify(createSceneDocument('bois', 'M')));
  assert.equal(loadDisplacedScene('cabane', localStorage), null);
  assert.equal(loadDisplacedScene('couloir', localStorage), null);
  context.commitDocument = mockCommit;
}
// Exercise the global keyboard handler with the same eligibility gate as the other shortcuts.
const keyboardEffect = hook.body.body.map((node) => node.expression)
    .find((node) => node?.callee?.name === 'useEffect' && code.slice(node.start, node.end).includes('const shortcut =')).arguments[0];
let keydown;
context.window.addEventListener = (type, handler) => { if (type === 'keydown') keydown = handler; };
Object.assign(context, { shortcutsEnabled: true, cinema: false, acceptsStudioShortcut: (event) => !event.editing,
  toggleCinema() { context.cinema = !context.cinema; } });
context.canvasRef.current.focus = () => {};
const detachKeyboard = invoke(keyboardEffect);
const pressH = (extra = {}) => keydown({ key: 'h', preventDefault() {}, ...extra });
pressH(); assert.equal(context.cinema, true);
pressH(); assert.equal(context.cinema, false);
pressH({ editing: true }); pressH({ shiftKey: true }); assert.equal(context.cinema, false);
context.shortcutsEnabled = false;
pressH(); assert.equal(context.cinema, false);
detachKeyboard();
const selectProfile = (profile) => invoke(callbacks.get('selectProfile'), profile);
const storage = new Map();
globalThis.localStorage = { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) };
events.length = 0;
const sceneBefore = context.documentRef.current;
for (const profile of ['balanced', 'fluid', 'detailed', 'ultra', 'balanced']) {
  selectProfile(profile);
  assert.equal(initialStudioProfile('tsl', ''), profile);
}
assert.deepEqual(events, ['profile:balanced', 'profile:fluid', 'profile:detailed', 'profile:ultra', 'profile:balanced']);
assert.equal(context.coreRef.current, studioCore);
assert.equal(context.documentRef.current, sceneBefore);
assert.equal(initialStudioProfile('approx', '?engine=approx'), 'approx');
assert.equal(initialStudioProfile('approx', ''), 'balanced', 'studio preference supersedes the old development hint');
assert.equal(saveStudioProfile('fluid', 'https://studio.example/?engine=approx&tier=M#scene'),
  'https://studio.example/?engine=tsl&tier=M#scene');
assert.equal(saveStudioProfile('approx', 'https://studio.example/?engine=tsl'), 'https://studio.example/?engine=approx');
assert.equal(initialStudioProfile('tsl', '?engine=tsl'), 'balanced');
assert.equal(initialStudioProfile('tsl', ''), 'approx');
const ultraOverrides = studioRenderOverrides(sceneBefore, 'ultra');
assert.equal(ultraOverrides.multiScatter, undefined, 'neutral v1 fields must not overwrite Ultra');
assert.equal(studioRenderOverrides({ ...sceneBefore, render: { exposure: 3, sharpen: 0 } }, 'ultra').sharpen, 0);

for (const [phase, next] of [['error', 'approx'], ['ready', 'fluid']]) {
  context.setPhase(phase);
  const old = context.hostRef.current;
  selectProfile(next);
  assert.equal(context.phase, 'loading');
  cleanup();
  cleanup = invoke(effect);
  await old.settled; await tick();
  assert.equal(instances.at(-1).renderProfile, next);
  assert.equal(context.documentRef.current, sceneBefore);
  instances.at(-1).emitMetrics();
}
assert.equal(studioEngineForProfile('approx', 'fluid'), 'tsl');
assert.equal(studioEngineForProfile('tsl', 'approx'), 'approx');
assert.equal(studioEngineForProfile('wasm', 'balanced'), 'wasm');
assert.equal(peak, 1);
const studioHost = context.hostRef.current;
cleanup();
await studioHost.settled;
assert.equal(devices, 0);
assert.equal(peak, 1);

// The canvas capture handler must let modified arrows reach OrbitControls.
{
  const { code } = await transformWithOxc(await readFile(new URL('../src/app/PaddlePanel.tsx', import.meta.url), 'utf8'), 'PaddlePanel.tsx');
  const { Plane, Raycaster, Vector2, Vector3 } = await import('three/webgpu');
  const panel = parseAst(code).body.map((node) => node.declaration ?? node)
    .find((node) => node.type === 'FunctionDeclaration' && node.id?.name === 'PaddlePanel');
  const effect = panel.body.body.map((node) => node.expression)
    .find((node) => node?.callee?.name === 'useEffect').arguments[0];
  const canvas = new EventTarget();
  const paddle = new ScenePaddle(createGridSpec('M', 1.8));
  let cameraArrows = 0;
  const effectContext = {
    canvasRef: { current: canvas }, paused: false, shortcutsEnabled: true, AbortController, Plane, Raycaster, Vector2, Vector3,
    paddle, core: { solverForTools: { grid: createGridSpec('M', 1.8) } },
    window: new EventTarget(), document: new EventTarget(), setDepth() {}, setAngle() {}, DEGREES: 180 / Math.PI,
  };
  canvas.dataset = {};
  const cleanup = runInNewContext(`(${code.slice(effect.start, effect.end)})`, effectContext)();
  canvas.addEventListener('keydown', () => cameraArrows++);
  const press = (key, modifiers = {}) => canvas.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, ...modifiers }));
  const initial = [...paddle.target];
  try {
    assert.equal(press('ArrowRight', { shiftKey: true }), true);
    assert.equal(cameraArrows, 1);
    assert.deepEqual(paddle.target, initial);
    assert.equal(press('ArrowRight'), false);
    assert.equal(cameraArrows, 1);
    assert.ok(paddle.target[0] > initial[0]);
  } finally { cleanup(); paddle.dispose(); }
}

// The bar derives the pause notice from playback state, independently of other messages.
const { code: barCode } = await transformWithOxc(await readFile(new URL('../src/app/ActionBar.tsx', import.meta.url), 'utf8'), 'ActionBar.tsx');
const bar = parseAst(barCode).body.map((node) => node.declaration ?? node).find((node) => node.id?.name === 'ActionBar');
const declarations = bar.body.body.filter((node) => node.type === 'VariableDeclaration').flatMap((node) => node.declarations);
const source = (name) => { const init = declarations.find((node) => node.id.name === name).init; return barCode.slice(init.start, init.end); };
const notice = (paused, ready = true) => runInNewContext(`(() => { const runState = ${source('runState')}; return ${source('statusMessage')}; })()`,
  { notice: '', message: 'Photo PNG téléchargée.', clipBusy: false, paused, ready });
assert.match(notice(true), /Simulation en pause\./);
assert.doesNotMatch(notice(false), /Simulation en pause\./);
assert.match(notice(false), /Simulation en cours\./);
// Before startup succeeds (or after it failed), no running/paused state is announced.
assert.doesNotMatch(notice(false, false), /Simulation en/);
assert.match(notice(false, false), /Photo PNG téléchargée\./);
await import('./test-app-preparation.mjs');
console.log('[app:lifecycle] PASS · cancelled creation, StrictMode serialization, single device, running/paused rebuilds, decor, readiness, retry, pause notice, warmup lock, unmount and error cleanup (CPU doubles).');
