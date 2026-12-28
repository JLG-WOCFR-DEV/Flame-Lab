import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { applyStudioScene, initialStudioProfile, saveStudioProfile, studioEngineForProfile, studioRenderOverrides } from '../src/app/studioProfiles.ts';
import { createCoreHost } from '../src/app/coreHost.ts';
import { AUTOSAVE_KEY, createSceneDocument, createShareUrl, serializeSceneDocument, validateSceneDocument } from '../src/core/persistence/index.ts';
import { sceneDefaults } from '../src/app/scenes/catalogue.ts';
import { readStudioScene, sceneWithParameter } from '../src/app/sceneState.ts';
import { cameraPosesEqual } from '../src/app/sceneCamera.ts';
import { applyParameter, PARAMETERS } from '../src/app/parameters.ts';
import * as savesModule from '../src/app/sceneSaves.ts';
import { createSceneHistory, settingsNeedRebuild } from '../src/app/sceneHistory.ts';

const { createSceneSaves } = savesModule;
// C122 wind presets (sceneWithWind is called by changeWind); absent before the C122 merge.
const windPresets = await import('../src/app/windPresets.ts').catch(() => ({}));
import { applySceneDelta } from '../src/app/sceneState.ts';
import { sceneWithSimplePatch, SIMPLE_CONTROLS } from '../src/app/simpleControls.ts';
import * as shortcutsModule from '../src/app/keyboardShortcuts.ts';

const { studioHistoryShortcut } = shortcutsModule;
import { movedStudioScene, studioSceneUrl, withoutStudioDecorAnchor } from '../src/app/scenes/catalogue.ts';
import { urlWithFire } from '../src/app/welcomeFire.ts';
import { hasScenePositions, preparePlacedRecipe } from '../src/app/placedRecipe.ts';
import { prepareMovedDecor } from '../src/app/scenes/session.ts';
import { ScenePaddle } from '../src/core/ScenePaddle.ts';
import { createGridSpec, DEFAULT_DOMAIN_STEPS } from '../src/core/sim/gridSpec.ts';
import { getPreset, presetSupportsPaddle } from '../src/core/presets.ts';
import { spectacleScore, startStudioSpectacle } from '../src/app/studioSpectacle.ts';
import { resolveAllActionCapabilities } from '../src/app/actionCapabilities.ts';
import { WetFuel, STEAM_LIFETIME } from '../src/core/sim/emitters.ts';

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
  movedStudioScene, withoutStudioDecorAnchor, hasScenePositions, prepareMovedDecor, preparePlacedRecipe,
  DEFAULT_DOMAIN_STEPS,
  createCoreHost, createSceneDocument, sceneDefaults, applyStudioScene, studioRenderOverrides, saveStudioProfile, getPreset, presetSupportsPaddle,
  profileRef: { current: 'balanced' }, setProfile() {},
  canDetectStudioProfile: () => true, requestedStudioEngine: () => 'tsl',
  startupRenderProfile: () => 'fluid', navigator: { gpu: {} }, URL,
  detectStartupTier: async () => { startupSelections++; return 'S'; },
  saveStartupTier: (tier) => { savedStartupTiers.push(tier); },
  // Normalise VM-realm object prototypes before the strict document validator.
  validateSceneDocument: (document) => validateSceneDocument(structuredClone(document)),
  serializeSceneDocument: (document) => serializeSceneDocument(structuredClone(document)),
  setSaveNotice() {},
  // C123: the real history, keyed like the save slots.
  // Every sceneSaves export (sceneSlotKey, slotRevision…) is available to the hook callbacks.
  ...savesModule, ...windPresets, ...shortcutsModule, settingsHistory: createSceneHistory(), settingsNeedRebuild, applySceneDelta, studioHistoryShortcut,
  setHistoryNotice(value) { context.historyNotice = value; },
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
  engineRestoreRef: { current: null },
  simplePreviewRef: { current: null },
  stopSpectacle() {},
  // The VM runs individual studio callbacks without mounting the audio hook.
  stopPyroVj() {},
  suspendPyroVj() {},
  saves: {
    inspect: () => ({ key: 'stub', slot: { saved: null, message: '' }, document: null }), matchesLoaded: () => true, accept() {},
    save: () => ({ status: 'saved', view: { key: 'stub', slot: { saved: null, message: '' }, message: '' } }),
  },
  initialSlotRef: { current: undefined }, setCanRecoverDraft() {},
  paddleActive: false, paddleRequestRef: { current: null },
  setPaddleActive(value) { context.paddleActive = value; }, setPaddleChange() {}, setPaddleNotice() {},
  documentRef: { current: createSceneDocument('bois', 'M') }, studioSceneRef: { current: { id: 'piece', preset: 'bois' } },
  decorRef: { current: null }, decorReadyRef: { current: false }, cameraWatchRef: { current: null },
  preparingRef: { current: true }, pausedRef: { current: false }, paused: false,
  startupTierPending: { current: true },
  phase: 'loading', ready: false, presetId: 'bois', tier: 'M', attempt: 0,
  setPaused(value) { context.paused = value; },
  setPhase(value) { context.phase = value; context.ready = value === 'ready'; },
  setError(value) { context.error = value; }, setHud() {}, setNotice() {},
  setPreparationTarget(value) { context.preparationTarget = structuredClone(value); },
  setAttempt(update) { context.attempt = update(context.attempt); },
  commitDocument(document) { context.documentRef.current = document; context.presetId = document.preset; context.tier = document.tier; },
  attachAudio: () => () => {},
  watchSceneCamera: () => ({ flush() {}, take() {}, cancel() {}, dispose() {} }),
  createSceneSession: () => ({ clear() {}, dispose() {}, setProfile() {}, reattach: () => false, load: async () => {
    events.push('decor:load');
    if (failDecor) { failDecor = false; throw new Error('Décor indisponible'); }
    return true;
  } }),
  studioSceneUrl: (url) => url, urlWithFire: (url) => url, fires: { current: { recipe: null, decor: null } },
  window: { addEventListener() {}, removeEventListener() {} },
  history: { replaceState() {} }, location: { href: 'http://localhost/', pathname: '/', search: '', hash: '' },
  performance: { now: () => 1000 },
};
context.rebuildDocument = (...args) => invoke(callbacks.get('rebuildDocument'), ...args);
context.retry = () => invoke(callbacks.get('retry'));
for (const name of ['fireIn', 'addressOf', 'defaultSceneDocument', 'showSaveFeedback', 'documentWithCamera', 'editDocument', 'flushCameraBefore', 'selectPreset', 'dropHistory', 'recordHistory', 'checkHistory']) context[name] = (...args) => invoke(callbacks.get(name), ...args);
context.defaultSceneDocument = (...args) => structuredClone(invoke(callbacks.get('defaultSceneDocument'), ...args));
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
  const rebuild = invoke(callbacks.get('rebuild'), ...args);
  assert.deepEqual(context.preparationTarget, { preset: args[0], sceneId: args[0] === 'bois' ? 'piece' : null });
  assert.equal(await rebuild, true, String(context.error));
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
// Two independent studio instances run the production callbacks against the
// same records. Storage events are queued and delivered only to the other tab.
async function withStudioTabs(run) {
  const records = new Map(), writes = [], notifications = [], tabs = [];
  const legacyCopy = 'flame-studio:palette:scene:v1:cabane';
  const cabinKey = 'flame-studio:scene:v1:preset:cabane';
  const flushStorageEvents = () => {
    for (const [listener, event] of notifications.splice(0)) listener?.(event);
  };
  async function openTab(name) {
    const moduleUrl = new URL('../src/app/coreHost.ts', import.meta.url);
    moduleUrl.searchParams.set('save-test-tab', name);
    const { createCoreHost } = await import(moduleUrl.href);
    const core = {
      presetId: 'bois', gridTier: 'S', paddle: null,
      configurePaddle: studioCore.configurePaddle, setPreset: studioCore.setPreset,
      setTier: studioCore.setTier, setCameraPose() {}, applyOverrides({ flow }) { if (flow) this.setFlow(flow); },
      setToolInput() {}, setRenderParams() {}, setCombustion() {},
      flow: { wind: [0, 0, 0] },
      setFlow({ wind }) { if (wind) this.flow.wind = [...wind]; },
      setGust(gust) { this.gust = gust; },
      setSimulationPlayback(playback) { this.playback = playback; },
      isPaused: false, setPaused(paused) { this.isPaused = paused; },
      warmup: async () => {}, start() {}, stop() {}, dispose() { this.paddle?.dispose(); },
    };
    const host = createCoreHost(async () => core, () => {}, (error) => { throw error; });
    await tick();
    const instance = { core, host, refuseCabin: false, clock: 0 };
    const storage = {
      getItem: (key) => records.get(key) ?? null,
      setItem(key, newValue) {
        if (instance.refuseCabin && [legacyCopy, cabinKey].includes(key)) throw new Error('quota');
        const oldValue = records.get(key) ?? null;
        records.set(key, newValue);
        writes.push({ name, key, newValue });
        if (oldValue !== newValue) for (const other of tabs) {
          if (other !== instance) notifications.push([other.onStorage, { key, oldValue, newValue, storageArea: other.storage }]);
        }
      },
      removeItem(key) { records.delete(key); },
    };
    const saves = createSceneSaves(storage);
    const window = new EventTarget();
    const tab = {
      ...context,
      saves, window, settingsHistory: createSceneHistory({ now: () => instance.clock }),
      setHistoryNotice(notice) { instance.historyNotice = notice; },
      setToolNotice(notice) { instance.toolNotice = notice; },
      profileRef: { current: 'balanced' }, setProfile() {}, saveStudioProfile: () => null,
      setAttempt(update) { tab.attempt = update(tab.attempt); }, setError(failure) { if (failure) assert.fail(failure); },
      applyParameter, sceneWithParameter, queueMicrotask, cameraPosesEqual, sceneWithSimplePatch, SIMPLE_CONTROLS,
      documentRef: { current: createSceneDocument('bois', 'S') },
      studioSceneRef: { current: null },
      coreRef: { current: core }, hostRef: { current: host },
      decorRef: { current: { clear() {}, dispose() {}, setProfile() {}, async load() { return true; } } },
      cameraWatchRef: { current: null }, simplePreviewRef: { current: null },
      preparingRef: { current: false }, decorReadyRef: { current: true }, paddleRequestRef: { current: null },
      spectacleRef: { current: null }, startStudioSpectacle,
      setSpectacleCue(cue) { instance.cue = cue; },
      stopSpectacle() { tab.spectacleRef.current?.stop(); },
      pausedRef: { current: false }, setPaused() {},
      location: new URL('http://localhost/'), presetId: 'bois', tier: 'S',
      studioSceneUrl, createShareUrl, urlWithFire, fires: { current: { recipe: null, decor: null } },
      setPhase(phase) { tab.phase = phase; tab.ready = phase === 'ready'; },
      setPaddleActive(value) { tab.paddleActive = value; },
      setPaddleNotice() {}, setPreparationTarget() {},
      setSaveNotice(notice) { instance.notice = notice; },
      setPaddleNotice(notice) { instance.paddleNotice = notice; },
      setCanRecoverDraft(value) { instance.canRecoverDraft = value; },
      setSceneDocument(document) { tab.presetId = document.preset; tab.tier = document.tier; },
      history: { replaceState(_state, _title, url) { tab.location = new URL(url, tab.location); } },
    };
    const call = (name, ...args) => {
      const init = callbacks.get(name);
      const node = init.callee?.name === 'useEffectEvent' ? init.arguments[0] : init;
      return runInNewContext(`(${code.slice(node.start, node.end)})`, tab)(...args);
    };
    const names = ['fireIn', 'addressOf', 'toggleLogs', 'commitDocument', 'showSaveFeedback', 'documentWithCamera', 'editDocument', 'flushCameraBefore', 'rebuildDocument', 'retry',
      'dropHistory', 'recordHistory', 'checkHistory', 'noteForeignSave', 'moveHistory'];
    for (const name of names) tab[name] = (...args) => call(name, ...args);
    tab.defaultSceneDocument = (...args) => structuredClone(call('defaultSceneDocument', ...args));
    const subscription = hook.body.body.map((node) => node.expression)
      .find((node) => node?.callee?.name === 'useEffect' && code.slice(node.start, node.end).includes('saves.onStorage'));
    const unsubscribe = runInNewContext(`(${code.slice(subscription.arguments[0].start, subscription.arguments[0].end)})`, tab)();
    instance.onStorage = (event) => window.dispatchEvent(Object.assign(new Event('storage'), event));
    instance.unsubscribe = unsubscribe;
    const ready = () => { tab.preparingRef.current = false; tab.setPhase('ready'); };
    Object.assign(instance, { tab, storage, ready,
      link(document) {
        tab.location = new URL(createShareUrl(document, tab.location.href));
        const initial = readStudioScene(tab.location.href, storage, { saves });
        if (initial.slot) saves.accept(initial.slot);
        tab.studioSceneRef.current = initial.scene;
        tab.commitDocument(initial.document);
      },
      camera: (camera) => call('editCamera', camera),
      queueCamera(camera) {
        let pending = camera;
        tab.cameraWatchRef.current = {
          flush() { if (pending) instance.camera(this.take()); },
          take() { const pose = pending; pending = undefined; return pose; },
          cancel() { pending = undefined; },
        };
      },
      profile: (profile) => call('selectProfile', profile),
      grid: async (tier) => { const result = await call('rebuild', tab.presetId, tier); ready(); return result; },
      recover: async () => { await call('recoverDraft'); ready(); },
      select: async (preset = 'cabane') => { await call('selectPreset', preset); ready(); },
      expose: (exposure) => call('changeParameter', PARAMETERS.find((item) => item.section === 'render' && item.key === 'exposure'), exposure),
      palette: async (enabled = true) => { assert.equal(await call('changePaddle', enabled), true); ready(); },
      exposure: () => tab.documentRef.current.render.exposure,
      // C123: run the hook's real gesture listener on this tab's window.
      gestures() {
        const effect = hook.body.body.map((node) => node.expression)
          .find((node) => node?.callee?.name === 'useEffect' && code.slice(node.start, node.end).includes('pointerup'));
        tab.document ??= Object.assign(new EventTarget(), { visibilityState: 'visible' });
        return runInNewContext(`(${code.slice(effect.arguments[0].start, effect.arguments[0].end)})`, tab)();
      },
      fire(type, init = {}, target = null) {
        const event = Object.assign(new Event(type), init);
        if (target) Object.defineProperty(event, 'target', { value: target });
        tab.window.dispatchEvent(event);
      },
      // C123: one authored edit per task, well apart unless `grouped`.
      // C123: one authored edit per gesture (a click or a pointer press), unless `grouped` (one drag).
      async edit(run, grouped = false) { await tick(); instance.clock += grouped ? 16 : 5000; if (!grouped) tab.settingsHistory.endGesture?.(); run(); },
      wind: (wind, gust, orientation) => call('changeWind', wind, gust, orientation),
      // A button click 50 ms after the previous one: the click ends the gesture.
      async click(run) { await tick(); instance.clock += 50; tab.settingsHistory.endGesture?.(); run(); },
      buoyancy: (value) => call('changeParameter', PARAMETERS.find((item) => item.section === 'flow' && item.key === 'buoyancy'), value),
      undo: async () => { const done = await call('moveHistory', 'undo'); ready(); return done; },
      redo: async () => { const done = await call('moveHistory', 'redo'); ready(); return done; },
      history: () => tab.settingsHistory.view(),
      spectacle() {
        tab.preset = getPreset(tab.presetId);
        tab.score = spectacleScore(tab.presetId, tab.paddleActive);
        tab.capabilities = resolveAllActionCapabilities({
          engine: tab.coreRef.current?.engineId ?? 'tsl',
          preset: tab.presetId,
          profile: tab.profileRef.current,
          phase: tab.phase,
          hasPositions: hasScenePositions(tab.documentRef.current),
          paddleActive: tab.paddleActive,
          exporting: false,
          firstPerson: Boolean(tab.preset.firstPerson),
          paperEnabled: false,
          paperSheets: 0,
        });
        call('toggleSpectacle');
      },
      pause: () => call('togglePause'),
      step: () => !core.isPaused && core.playback?.sample(1 / 60),
    });
    ready();
    tabs.push(instance);
    return instance;
  }
  const cabin = (exposure) => validateSceneDocument({ ...createSceneDocument('cabane', 'S'), render: { exposure },
    flow: { buoyancy: 2 }, camera: { ...getPreset('cabane').camera, fov: 42 } });
  const savedExposure = () => JSON.parse(records.get(cabinKey)).document.render.exposure;
  const a = await openTab('a'), b = await openTab('b');
  try { await run({ a, b, records, writes, flushStorageEvents, legacyCopy, cabinKey, cabin, savedExposure }); }
  finally {
    for (const tab of tabs) { tab.unsubscribe(); tab.host.dispose(); }
    await Promise.all(tabs.map(({ host }) => host.settled));
  }
}

await test('C84 a : A retrouve le réglage de B qui garde Cabane ouverte', () => withStudioTabs(async ({ a, b, flushStorageEvents }) => {
  await a.select();
  a.expose(2.5);
  await a.palette();
  await b.select();
  b.expose(3.5);
  flushStorageEvents();
  await a.select();
  assert.equal(a.exposure(), 3.5);
}));

await test('C84 a : préchauffer dans A ne réécrit pas le réglage effectué dans B', () => withStudioTabs(async ({ a, b, flushStorageEvents, savedExposure }) => {
  await a.select();
  a.expose(2.5);
  await a.palette();
  const gate = deferred();
  a.core.warmup = () => gate.promise;
  const returning = a.select();
  try {
    await b.select();
    b.expose(3.5);
    flushStorageEvents();
  } finally { gate.resolve(); }
  await returning;
  assert.equal(savedExposure(), 3.5);
  assert.equal(a.exposure(), 3.5);
}));

await test('C84 b : un refus de quota conserve le réglage de A face à un ancien stockage', () => withStudioTabs(async ({ a, b, flushStorageEvents, records, legacyCopy, cabin, savedExposure }) => {
  await a.select();
  a.expose(2.5);
  records.set(legacyCopy, serializeSceneDocument(cabin(2.5)));
  await b.select();
  await b.palette();
  flushStorageEvents();
  a.refuseCabin = true;
  a.expose(3.5);
  await a.palette();
  await a.select();
  assert.equal(a.exposure(), 3.5);
  assert.equal(savedExposure(), 2.5);
  assert.match(a.notice, /gardés pour cet onglet/);
  await b.select();
  b.expose(4.5);
  flushStorageEvents();
  await a.palette();
  await a.select();
  assert.equal(a.exposure(), 4.5, 'the session draft gives way to a newer revision');
  assert.equal(savedExposure(), 4.5);
}));

await test('C84 c : activer Palette dans A préserve le réglage récent de B', () => withStudioTabs(async ({ a, b, flushStorageEvents }) => {
  await a.select();
  a.expose(2.5);
  await b.select();
  b.expose(4.5);
  await b.palette();
  flushStorageEvents();
  await a.palette();
  await a.select();
  assert.equal(a.exposure(), 4.5);
}));

for (const bad of ['{', serializeSceneDocument(createSceneDocument('bois')),
  JSON.stringify({ version: 1, revision: { time: 1, tab: '1'.repeat(32) }, document: createSceneDocument('bois') })]) {
  await test('C84 d : une copie invalide laisse l’ancien autosave valide lisible', () => withStudioTabs(async ({ a, records, legacyCopy, cabinKey, cabin }) => {
    const original = cabin(3.5);
    records.set(AUTOSAVE_KEY, serializeSceneDocument(original));
    records.set(legacyCopy, bad);
    records.set(cabinKey, bad);
    await a.select();
    assert.deepEqual(a.tab.documentRef.current, original);
    assert.equal(records.get(AUTOSAVE_KEY), serializeSceneDocument(original));
    assert.equal(records.get(cabinKey), bad);
  }));
}
await test('C84 : compare la révision chargée même avant ou après la livraison de storage', () => withStudioTabs(async ({ a, b, writes, flushStorageEvents }) => {
  await a.select();
  a.expose(2.5);
  await b.select();
  b.expose(3.5);
  a.expose(4.5); // No storage event delivered yet.
  await tick();
  a.ready();
  assert.equal(a.exposure(), 3.5);
  assert.equal(writes.length, 2);
  b.expose(4);
  flushStorageEvents();
  a.expose(4.5);
  await tick();
  a.ready();
  assert.equal(a.exposure(), 4);
  assert.equal(writes.length, 3, 'the event does not silently advance A’s loaded revision');
}));

await test('C84 : une seule écriture par modification, migration v1 au premier réglage', () => withStudioTabs(async ({
  a, records, writes, cabinKey, cabin,
}) => {
  const old = cabin(2.5);
  const original = serializeSceneDocument(old);
  records.set(AUTOSAVE_KEY, original);
  await a.select('brasier');
  await a.select();
  assert.deepEqual(a.tab.documentRef.current, old);
  await a.palette();
  await a.palette(false);
  await a.select();
  a.expose(2.5);
  assert.deepEqual(writes, [], 'ouvrir, activer, ranger, restaurer et confirmer la même valeur');
  a.expose(3.5);
  assert.deepEqual(writes.map(({ key }) => key), [cabinKey]);
  assert.deepEqual(JSON.parse(records.get(cabinKey)).document, { ...old, render: { ...old.render, exposure: 3.5 } });
  assert.equal(records.get(AUTOSAVE_KEY), original);
  await a.palette();
  await a.select();
  assert.equal(a.exposure(), 3.5);
  assert.equal(writes.length, 1);
}));

await test('C84 : vider la caméra avant la grille ne réécrit pas une exposition périmée', () => withStudioTabs(async ({
  a, b, cabinKey, records, flushStorageEvents,
}) => {
  await a.select();
  a.expose(2.5);
  await b.select();
  b.expose(4.5);
  flushStorageEvents();
  const camera = { ...a.tab.documentRef.current.camera, fov: 40 };
  a.queueCamera(camera);
  await a.grid('M');
  const stored = JSON.parse(records.get(cabinKey)).document;
  assert.equal(stored.render.exposure, 4.5);
  assert.equal(stored.tier, 'M');
  assert.equal(a.exposure(), 4.5);
  assert.equal(a.tab.tier, 'M');
  assert.notEqual(stored.camera.fov, camera.fov);
  assert.match(a.notice, /Caméra non enregistrée/);
}));

await test('C84 : un nouveau stockage pendant le changement de grille annule la modification et recharge la révision', () => withStudioTabs(async ({
  a, b, cabinKey, records, flushStorageEvents,
}) => {
  await a.select();
  a.expose(2.5);
  await b.select();
  const warmup = deferred();
  a.core.warmup = () => warmup.promise;
  const changing = a.grid('M');
  b.expose(4.5);
  flushStorageEvents();
  warmup.resolve();
  assert.equal(await changing, false);
  assert.equal(a.exposure(), 4.5);
  assert.equal(a.tab.tier, 'S');
  assert.equal(JSON.parse(records.get(cabinKey)).document.tier, 'S');
  assert.match(a.notice, /Changement de grille annulé/);
}));

await test('C156a : une révision sans déplacement remplace les poses installées pendant une préparation', () => withStudioTabs(async ({
  a, b, cabinKey, flushStorageEvents,
}) => {
  const warmup = deferred(), started = deferred();
  const storageValue = (time, document) => JSON.stringify({ version: 1, revision: { time, tab: 'a'.repeat(32) }, document });
  const first = { ...createSceneDocument('cabane', 'S'), emitters: { allumage: [0.2, 0.3, 0.1] } };
  const latest = createSceneDocument('cabane', 'M');
  const applied = [];
  a.core.configurePlacedRecipe = ({ preset, grid }) => {
    a.core.presetId = preset.id;
    a.core.gridTier = grid.tier;
    applied.push({ tier: grid.tier, emitter: preset.brushes[0].a });
  };
  a.core.warmup = () => { started.resolve(); return warmup.promise; };
  b.storage.setItem(cabinKey, storageValue(1, first));
  const switching = a.select();
  await started.promise;
  assert.deepEqual(applied, [{ tier: 'S', emitter: first.emitters.allumage }]);
  b.storage.setItem(cabinKey, storageValue(2, latest));
  flushStorageEvents();
  warmup.resolve();
  await switching;
  assert.deepEqual(applied.at(-1), { tier: 'M', emitter: getPreset('cabane').brushes[0].a });
  assert.deepEqual(a.tab.documentRef.current, latest);
}));

await test('C84 : Palette restitue le lien de Cabane en mémoire tant que sa révision reste la même', () => withStudioTabs(async ({
  a, b, cabin, cabinKey, records, writes, flushStorageEvents,
}) => {
  a.link(cabin(3.5));
  const fragment = a.tab.location.hash;
  await a.palette();
  assert.match(a.paddleNotice, /réglages de Cabane sont gardés/);
  assert.equal(a.tab.location.hash, '');
  await a.select();
  assert.equal(a.exposure(), 3.5);
  assert.equal(a.tab.location.hash, fragment);
  assert.equal(records.has(cabinKey), false);
  assert.equal(writes.length, 0);
  await a.palette();
  await b.select();
  b.expose(4.5);
  flushStorageEvents();
  await a.select();
  assert.equal(a.exposure(), 4.5);
  assert.equal(a.tab.location.hash, '');
  assert.equal(writes.length, 1);
}));

await test('C84 : un brouillon de quota supplanté reste récupérable après un aller-retour', () => withStudioTabs(async ({
  a, b, flushStorageEvents, savedExposure, writes,
}) => {
  await a.select();
  a.expose(2.5);
  a.refuseCabin = true;
  a.expose(3.5);
  await a.palette();
  await b.select();
  b.expose(4.5);
  flushStorageEvents();
  await a.select();
  assert.equal(a.exposure(), 4.5);
  assert.match(a.notice, /version plus récente.*brouillon/i);
  assert.equal(a.canRecoverDraft, true);
  assert.equal(writes.length, 2);
  a.refuseCabin = false;
  await a.recover();
  assert.equal(a.exposure(), 3.5);
  assert.equal(savedExposure(), 3.5);
  assert.equal(a.canRecoverDraft, false);
}));

await test('C84 : une enveloppe de version future reste intacte au premier réglage', () => withStudioTabs(async ({
  a, b, cabinKey, records, cabin, flushStorageEvents, writes,
}) => {
  const future = JSON.stringify({ version: 2, document: cabin(2.5) });
  b.storage.setItem(cabinKey, future);
  flushStorageEvents();
  await a.select();
  assert.match(a.notice, /lecture seule/i);
  a.expose(3.5);
  assert.equal(a.exposure(), 3.5);
  assert.equal(records.get(cabinKey), future);
  assert.match(a.notice, /lecture seule/i);
  assert.equal(writes.length, 1);
}));

await test('C84 : caméra et grille sont enregistrées ensemble sur une révision inchangée', () => withStudioTabs(async ({
  a, b, records, cabinKey, writes, flushStorageEvents,
}) => {
  await a.select();
  a.expose(2.5);
  await b.select();
  a.queueCamera({ ...a.tab.documentRef.current.camera, fov: 40 });
  assert.equal(await a.grid('M'), true);
  flushStorageEvents();
  assert.equal(writes.length, 2, 'one record for the pending camera and new grid');
  assert.equal(JSON.parse(records.get(cabinKey)).document.camera.fov, 40);
  assert.equal(a.tab.documentRef.current.camera.fov, 40);
  assert.equal(a.tab.tier, 'M');
}));

for (const profile of ['fluid', 'approx']) {
  await test(`C84 : une caméra en conflit reporte le changement du profil ${profile}`, () => withStudioTabs(async ({
    a, b, records, cabinKey, writes, flushStorageEvents,
  }) => {
    await a.select();
    a.expose(2.5);
    await b.select();
    b.expose(4.5);
    flushStorageEvents();
    a.core.setRenderProfile = () => assert.fail('profile change must wait for the conflict to reload');
    a.queueCamera({ ...a.tab.documentRef.current.camera, fov: 40 });
    const attempt = a.tab.attempt;
    a.profile(profile);
    await tick();
    a.ready();
    assert.equal(a.tab.profileRef.current, 'balanced');
    assert.equal(a.tab.attempt, attempt, 'no engine retry');
    assert.equal(a.exposure(), 4.5);
    assert.equal(JSON.parse(records.get(cabinKey)).document.render.exposure, 4.5);
    assert.equal(writes.length, 2);
    assert.match(a.notice, /Changement de profil annulé/);
  }));
}

await test('C123 : annuler et rétablir sont des écritures révisionnées comme les autres réglages', () => withStudioTabs(async ({
  a, records, writes, cabinKey,
}) => {
  await a.select();
  const original = structuredClone(a.tab.documentRef.current);
  const applied = [];
  a.core.applyOverrides = (patch) => applied.push(structuredClone(patch));
  await a.edit(() => a.expose(2.5));
  await a.edit(() => a.wind([2, 0, 0]));
  for (let i = 1; i <= 20; i++) await a.edit(() => a.wind([2, 0, i / 10]), true);
  await a.edit(() => a.buoyancy(3));
  assert.equal(writes.length, 23, 'every edit is saved');
  assert.deepEqual(a.history(), { canUndo: true, canRedo: false, undoLabel: 'Élévation', redoLabel: '' });
  applied.length = 0;
  assert.equal(await a.undo(), true);
  assert.equal(a.tab.documentRef.current.flow.buoyancy, original.flow.buoyancy);
  assert.equal(a.toolNotice, 'Annulé : Élévation.');
  assert.ok(applied.some((patch) => patch.flow && 'buoyancy' in patch.flow), 'the core receives the restored value');
  assert.equal(a.history().undoLabel, 'Vent');
  assert.equal(await a.undo(), true, 'a whole arrow drag is one step');
  assert.equal(a.tab.documentRef.current.flow.wind, undefined);
  assert.equal(await a.undo(), true);
  assert.deepEqual(a.tab.documentRef.current, original);
  assert.equal(a.history().canUndo, false);
  assert.equal(await a.undo(), false);
  assert.equal(await a.redo(), true);
  assert.equal(a.exposure(), 2.5);
  const stored = JSON.parse(records.get(cabinKey));
  assert.equal(stored.document.render.exposure, 2.5);
  assert.equal(stored.document.flow.wind, undefined);
  assert.equal(writes.length, 27, 'one revisioned write per undo or redo');
  assert.deepEqual(a.history(), { canUndo: true, canRedo: true, undoLabel: 'Luminosité', redoLabel: 'Vent' });
  await a.edit(() => a.expose(3));
  assert.equal(a.history().canRedo, false);
}));

await test('C123 : une sauvegarde plus récente d’un autre onglet invalide l’historique sans écraser sa version', () => withStudioTabs(async ({
  a, b, flushStorageEvents, savedExposure, writes,
}) => {
  await a.select();
  await a.edit(() => a.expose(2.5));
  await a.edit(() => a.expose(3));
  await b.select();
  await b.edit(() => b.expose(4.5));
  // Storage event not yet delivered: the undo itself detects the newer revision.
  assert.equal(await a.undo(), false);
  assert.equal(savedExposure(), 4.5);
  assert.equal(a.exposure(), 4.5, 'A reloads the newer version');
  assert.equal(a.history().canUndo, false);
  assert.match(a.historyNotice, /Historique d’annulation effacé/);
  assert.match(a.notice, /Retour en arrière annulé\. La sauvegarde a changé dans un autre onglet/);
  await a.edit(() => a.expose(5));
  await b.select('bois');
  await b.select();
  const count = writes.length;
  await b.edit(() => b.expose(6));
  flushStorageEvents();
  assert.equal(a.history().canUndo, false, 'the storage event invalidates at once');
  assert.match(a.historyNotice, /enregistrée dans un autre onglet/);
  assert.equal(await a.undo(), false);
  assert.equal(savedExposure(), 6);
  assert.equal(writes.length, count + 1, 'no write from the refused undo');
  // Another slot saved elsewhere leaves this history alone.
  await a.select('bois');
  await a.select();
  assert.equal(a.exposure(), 6);
  await a.edit(() => a.expose(5.5));
  await b.select('torche');
  await b.edit(() => b.expose(1));
  flushStorageEvents();
  assert.equal(a.history().canUndo, true);
  assert.equal(await a.undo(), true);
  assert.equal(savedExposure(), 6);
}));

await test('C123 : annuler la grille passe par la reconstruction, refusé pendant une préparation', () => withStudioTabs(async ({
  a, b, cabinKey, records, flushStorageEvents,
}) => {
  await a.select();
  await a.edit(() => a.expose(2.5));
  await tick();
  {
    const warmup = deferred();
    a.core.warmup = () => warmup.promise;
    const changing = a.grid('M');
    assert.equal(await a.tab.moveHistory('undo'), false, 'refused while the grid rebuilds');
    assert.match(a.historyNotice, /impossible pendant la préparation/);
    warmup.resolve();
    assert.equal(await changing, true);
    a.core.warmup = async () => {};
  }
  assert.equal(a.tab.tier, 'M');
  assert.equal(a.history().undoLabel, 'Grille');
  assert.equal(await a.undo(), true);
  assert.equal(a.tab.tier, 'S');
  assert.equal(a.core.gridTier, 'S');
  assert.equal(JSON.parse(records.get(cabinKey)).document.tier, 'S');
  assert.equal(a.exposure(), 2.5, 'the grid step leaves the exposure');
  assert.equal(await a.redo(), true);
  assert.equal(a.tab.tier, 'M');
  // A newer revision arriving during the undo rebuild cancels it entirely.
  await b.select();
  const warmup = deferred();
  a.core.warmup = () => warmup.promise;
  const undoing = a.undo();
  b.expose(4.5);
  flushStorageEvents();
  warmup.resolve();
  assert.equal(await undoing, false);
  const stored = JSON.parse(records.get(cabinKey)).document;
  assert.equal(stored.render.exposure, 4.5);
  assert.equal(stored.tier, 'M', 'never half applied');
  assert.equal(a.exposure(), 4.5);
  assert.equal(a.tab.tier, 'M');
  assert.equal(a.history().canUndo, false);
}));

await test('C123 : une annulation refusée par le quota reste dans l’onglet comme brouillon', () => withStudioTabs(async ({
  a, savedExposure,
}) => {
  await a.select();
  await a.edit(() => a.expose(2.5));
  await a.edit(() => a.expose(3.5));
  a.refuseCabin = true;
  assert.equal(await a.undo(), true);
  assert.equal(a.exposure(), 2.5);
  assert.equal(savedExposure(), 3.5);
  assert.match(a.notice, /gardés pour cet onglet/);
  a.refuseCabin = false;
  assert.equal(await a.redo(), true);
  assert.equal(savedExposure(), 3.5);
  assert.equal(a.exposure(), 3.5);
}));

await test('C123 : les historiques de deux recettes ne se mélangent pas ; la caméra posée est un pas', () => withStudioTabs(async ({ a }) => {
  await a.select();
  await a.edit(() => a.expose(2.5));
  await a.select('bois');
  assert.equal(a.history().canUndo, false, 'Bois starts with its own empty history');
  await a.edit(() => a.expose(1.5));
  const poses = [];
  a.core.setCameraPose = (pose) => poses.push(pose);
  const fov = a.tab.documentRef.current.camera.fov;
  await a.edit(() => a.camera({ ...a.tab.documentRef.current.camera, fov: fov + 3 }));
  assert.equal(a.tab.documentRef.current.camera.fov, fov + 3);
  assert.equal(a.history().undoLabel, 'Caméra');
  assert.equal(await a.undo(), true);
  assert.equal(a.tab.documentRef.current.camera.fov, fov);
  assert.equal(poses.at(-1).fov, a.tab.documentRef.current.camera.fov);
  assert.equal(await a.undo(), true);
  assert.equal(a.history().canUndo, false);
  await a.select();
  assert.equal(a.exposure(), 2.5);
  assert.equal(a.history().undoLabel, 'Luminosité');
  assert.equal(await a.undo(), true);
  assert.notEqual(a.exposure(), 2.5);
}));

for (const delivered of [true, false]) {
  await test(`C123 relecture n°1 : une pile ancienne n’écrase pas Cabane réenregistrée par B (événements ${delivered ? 'livrés' : 'non livrés'})`, () => withStudioTabs(async ({
    a, b, flushStorageEvents, savedExposure, writes, records, cabinKey,
  }) => {
    await a.select();
    await a.edit(() => a.expose(2.5));
    await a.palette();
    assert.equal(a.tab.presetId, 'brasier');
    await b.select();
    await b.edit(() => b.expose(4.5));
    await b.edit(() => b.expose(2.5));
    if (delivered) {
      flushStorageEvents();
      assert.match(a.historyNotice ?? '', /Historique d’annulation effacé/, 'the inactive Cabane pile is dropped on the event');
    }
    const record = records.get(cabinKey);
    await a.select();
    assert.equal(a.exposure(), 2.5);
    assert.equal(a.history().canUndo, false, 'dropped before accepting B’s revision, though the values match');
    const count = writes.length;
    assert.equal(await a.undo(), false);
    assert.equal(savedExposure(), 2.5);
    assert.equal(records.get(cabinKey), record, 'B’s revision is untouched');
    assert.equal(writes.length, count);
  }));
}

await test('C123 relecture n°4 : rafale à variations nulles, Annuler → Rétablir → Annuler garde l’historique', () => withStudioTabs(async ({ a }) => {
  await a.select();
  const gust = { frequency: 12, peak: [2, 0, 0], spread: 0, variation: 0, durationVariation: 0, gapVariation: 0 };
  await a.edit(() => a.wind([1, 0, 0], gust));
  assert.deepEqual(a.tab.documentRef.current.gust, { frequency: 12, peak: [2, 0, 0] }, 'the shown document is the saved canonical one');
  assert.equal(await a.undo(), true);
  assert.equal(await a.redo(), true);
  assert.equal(await a.undo(), true, 'the third command still finds its step');
  assert.deepEqual(a.history(), { canUndo: false, canRedo: true, undoLabel: '', redoLabel: 'Vent' });
  assert.equal(a.tab.documentRef.current.gust, undefined);
}));

await test('C123 relecture n°5 : caméra en attente et grille, une écriture et deux pas', () => withStudioTabs(async ({ a, writes, records, cabinKey }) => {
  await a.select();
  const fov = a.tab.documentRef.current.camera.fov;
  a.queueCamera({ ...a.tab.documentRef.current.camera, fov: 39 });
  const count = writes.length;
  assert.equal(await a.grid('M'), true);
  assert.equal(writes.length, count + 1, 'still one C84 write');
  assert.equal(JSON.parse(records.get(cabinKey)).document.camera.fov, 39);
  assert.equal(a.history().undoLabel, 'Grille');
  assert.equal(await a.undo(), true);
  assert.equal(a.tab.tier, 'S');
  assert.equal(a.tab.documentRef.current.camera.fov, 39, 'undoing the grid keeps the camera');
  assert.equal(a.history().undoLabel, 'Caméra');
  assert.equal(await a.undo(), true);
  assert.equal(a.tab.documentRef.current.camera.fov, fov);
  assert.equal(JSON.parse(records.get(cabinKey)).document.camera.fov, fov);
}));

await test('C123 relecture n°6 : deux révisions pendant l’annulation de grille, A affiche la dernière', () => withStudioTabs(async ({
  a, b, flushStorageEvents, savedExposure,
}) => {
  await a.select();
  await a.edit(() => a.expose(2.5));
  assert.equal(await a.grid('M'), true);
  await b.select();
  const gates = [deferred(), deferred()];
  let warmups = 0;
  a.core.warmup = () => (gates[warmups++]?.promise ?? Promise.resolve());
  const undoing = a.undo();
  for (let i = 0; i < 50 && warmups < 1; i++) await tick();
  b.expose(3.5);
  flushStorageEvents();
  gates[0].resolve();
  for (let i = 0; i < 50 && warmups < 2; i++) await tick();
  assert.equal(warmups, 2, 'the conflict prepares B’s revision');
  b.expose(4.5);
  flushStorageEvents();
  gates[1].resolve();
  assert.equal(await undoing, false);
  assert.equal(savedExposure(), 4.5);
  assert.equal(a.exposure(), 4.5, 'A shows what storage holds');
  assert.equal(a.tab.tier, 'M');
  // The accepted revision is the latest: A’s next edit is not refused as a conflict.
  await a.edit(() => a.expose(5));
  assert.equal(savedExposure(), 5);
}));

await test('C123 relecture n°8 : deux clics de vent à 50 ms forment deux pas', () => withStudioTabs(async ({ a }) => {
  await a.select();
  const original = a.tab.documentRef.current;
  await a.click(() => a.wind([0.3, 0, 0]));
  const first = a.tab.documentRef.current;
  await a.click(() => a.wind([2, 0, 0]));
  assert.equal(await a.undo(), true);
  assert.deepEqual(a.tab.documentRef.current, first, 'one undo returns to the first click');
  assert.equal(await a.undo(), true);
  assert.deepEqual(a.tab.documentRef.current, original);
}));

await test('C122 × C123 : Tempête puis un Annuler restaure fond, rafales et orientation à l’octet près ; Brise puis Tempête = deux pas', () => withStudioTabs(async ({
  a, records, cabinKey,
}) => {
  assert.ok(windPresets.windPresetPatch, 'C122 is merged');
  await a.select();
  const presets = Object.fromEntries(windPresets.windPresetsFor(getPreset('cabane')).map(({ label, ...values }) => [label, values]));
  // A custom wind first: steady wind, gust and an explicit orientation.
  const custom = { frequency: 20, peak: [0, 0.4, 1.2], spread: 10, variation: 15, durationVariation: 5, gapVariation: 0 };
  await a.click(() => a.wind([0, 0.2, 0.6], custom, { bearing: 90, elevation: 18 }));
  const before = serializeSceneDocument(a.tab.documentRef.current);
  const stored = records.get(cabinKey);
  const press = (label, orientation) => {
    const { wind, gust } = windPresets.windPresetPatch(presets[label], [1, 0, 0], true);
    a.wind(wind, gust, orientation);
  };
  await a.click(() => press('Tempête', { bearing: 0, elevation: 0 }));
  assert.notEqual(serializeSceneDocument(a.tab.documentRef.current), before);
  assert.equal(await a.undo(), true);
  assert.equal(serializeSceneDocument(a.tab.documentRef.current), before, 'steady wind, gust and orientation, byte for byte');
  assert.equal(JSON.stringify(JSON.parse(records.get(cabinKey)).document), JSON.stringify(JSON.parse(stored).document));
  await a.click(() => press('Brise', { bearing: 0, elevation: 0 }));
  const breeze = serializeSceneDocument(a.tab.documentRef.current);
  await a.click(() => press('Tempête', { bearing: 0, elevation: 0 }));
  assert.equal(await a.undo(), true);
  assert.equal(serializeSceneDocument(a.tab.documentRef.current), breeze, 'Brise then Tempête close together are two steps');
  assert.equal(await a.undo(), true);
  assert.equal(serializeSceneDocument(a.tab.documentRef.current), before);
}));

await test('C123 contrôle n°1 : cinq révisions pendant l’annulation de grille, aucune écriture sur une base dépassée', () => withStudioTabs(async ({
  a, b, flushStorageEvents, savedExposure, writes,
}) => {
  await a.select();
  await a.edit(() => a.expose(2.5));
  assert.equal(await a.grid('M'), true);
  await b.select();
  const gates = Array.from({ length: 5 }, deferred);
  let warmups = 0;
  a.core.warmup = () => (gates[warmups++]?.promise ?? Promise.resolve());
  const undoing = a.undo();
  // B saves 3, 4, 5, 6 then 7, once during each warmup of A.
  for (const [index, exposure] of [3, 4, 5, 6, 7].entries()) {
    for (let i = 0; i < 50 && warmups < index + 1; i++) await tick();
    assert.equal(warmups, index + 1, `warmup ${index + 1}`);
    b.expose(exposure);
    flushStorageEvents();
    gates[index].resolve();
  }
  assert.equal(await undoing, false);
  assert.equal(savedExposure(), 7);
  const view = a.tab.saves.inspect('cabane', null);
  assert.equal(a.exposure(), 6, 'A shows the document it prepared last');
  assert.equal(a.tab.saves.matchesLoaded(view), false);
  // An empty slot matches only when no revision at all is marked loaded:
  // revision 6, older than storage, must not count as A’s loaded revision.
  assert.equal(a.tab.saves.matchesLoaded({ key: view.key, slot: { saved: null, message: '' } }), true,
    'no revision older than storage is marked loaded');
  assert.match(a.notice, /rechargée au prochain réglage/);
  const count = writes.length;
  a.expose(8);
  await tick();
  a.ready();
  assert.equal(savedExposure(), 7, 'never written over 7 from a base of 6');
  assert.equal(writes.length, count);
  assert.equal(a.exposure(), 7, 'the edit meets the conflict and reloads 7');
  a.expose(8);
  assert.equal(savedExposure(), 8, 'then edits save normally');
}));

await test('C123 contrôle n°8 : un pointeur étranger ne coupe pas le geste en cours', () => withStudioTabs(async ({ a }) => {
  await a.select();
  const detach = a.gestures();
  const setting = { closest: (selector) => (selector === 'canvas' ? null : {}) };
  const scene = { closest: (selector) => (selector === 'canvas' ? {} : null) };
  const original = a.tab.documentRef.current;
  try {
    // Arrow held on the wind force slider; a touch tapped on the scene meanwhile.
    a.fire('keydown', { key: 'ArrowRight', repeat: false }, setting); a.wind([1, 0, 0]);
    a.fire('keydown', { key: 'ArrowRight', repeat: true }, setting); a.wind([1.1, 0, 0]);
    a.fire('pointerdown', { pointerId: 7 }, scene); a.fire('pointerup', { pointerId: 7 }, scene); a.fire('click', {}, scene);
    a.fire('keydown', { key: 'ArrowRight', repeat: true }, setting); a.wind([1.2, 0, 0]);
    assert.equal(await a.undo(), true);
    assert.deepEqual(a.tab.documentRef.current, original, 'the held arrow is one step');
    // A drag on the arrow; a second finger pressed and released elsewhere.
    a.fire('pointerdown', { pointerId: 1 }, setting); a.wind([2, 0, 0]);
    a.fire('pointerdown', { pointerId: 2 }, scene); a.fire('pointerup', { pointerId: 2 }, scene); a.wind([2.1, 0, 0]);
    a.fire('pointerup', { pointerId: 1 }, setting); a.fire('click', {}, setting);
    assert.equal(await a.undo(), true);
    assert.deepEqual(a.tab.documentRef.current, original, 'the drag is one step');
    // A click on another setting (a preset) after the arrow keys is a new step.
    a.fire('keydown', { key: 'ArrowRight', repeat: false }, setting); a.wind([3, 0, 0]);
    const keyed = a.tab.documentRef.current;
    a.fire('pointerdown', { pointerId: 1 }, setting); a.fire('pointerup', { pointerId: 1 }, setting); a.fire('click', {}, setting); a.wind([4, 0, 0]);
    assert.equal(await a.undo(), true);
    assert.deepEqual(a.tab.documentRef.current, keyed);
    // A drag interrupted by the window losing focus (its release never arrives) is closed there.
    a.fire('pointerdown', { pointerId: 1 }, setting); a.wind([5, 0, 0]);
    const dragged = a.tab.documentRef.current;
    a.tab.window.dispatchEvent(new Event('blur'));
    a.fire('keydown', { key: 'ArrowRight', repeat: false }, setting); a.wind([6, 0, 0]);
    assert.equal(await a.undo(), true);
    assert.deepEqual(a.tab.documentRef.current, dragged, 'the key press after the blur is its own step');
    // Likewise when the tab is hidden, or the pointer capture is lost.
    a.fire('pointerdown', { pointerId: 1 }, setting); a.wind([7, 0, 0]);
    const hiddenAt = a.tab.documentRef.current;
    a.tab.document.visibilityState = 'hidden'; a.tab.document.dispatchEvent(new Event('visibilitychange')); a.tab.document.visibilityState = 'visible';
    a.fire('keydown', { key: 'ArrowRight', repeat: false }, setting); a.wind([8, 0, 0]);
    assert.equal(await a.undo(), true);
    assert.deepEqual(a.tab.documentRef.current, hiddenAt);
    a.fire('pointerdown', { pointerId: 1 }, setting); a.wind([9, 0, 0]);
    const captured = a.tab.documentRef.current;
    a.fire('lostpointercapture', { pointerId: 1 }, setting);
    a.fire('keydown', { key: 'ArrowRight', repeat: false }, setting); a.wind([10, 0, 0]);
    assert.equal(await a.undo(), true);
    assert.deepEqual(a.tab.documentRef.current, captured);
  } finally { detach(); }
}));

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
    savePose() {},
    canvasRef: { current: canvas }, paused: false, allowDrag: true, shortcutsEnabled: true, AbortController, Plane, Raycaster, Vector2, Vector3,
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

test('C124 : le spectacle rejoue aux mêmes pas, restaure le vent et ne crée aucune édition', () => withStudioTabs(async ({ a, writes }) => {
  await a.select('brasier');
  const wind = [0.3, 0.1, -0.2];
  const gust = { peak: [1, 0, 0], frequency: 19, spread: 10 };
  a.wind(wind, gust);
  const snapshot = () => ({
    document: serializeSceneDocument(a.tab.documentRef.current), history: a.history(),
    historySize: a.tab.settingsHistory.size(savesModule.sceneSlotKey(a.tab.documentRef.current.preset, a.tab.studioSceneRef.current)),
    writes: structuredClone(writes),
  });
  const initial = snapshot();
  const score = spectacleScore('brasier', false);
  const stepCount = score.duration * 60;
  const play = () => {
    a.spectacle();
    const samples = Array.from({ length: stepCount }, () => {
      const aim = a.step();
      return [a.cue, a.core.flow.wind, aim?.tool];
    });
    a.step();
    assert.equal(a.cue, '');
    assert.deepEqual(a.core.flow.wind, wind);
    assert.deepEqual(a.core.gust, gust);
    assert.deepEqual(snapshot(), initial);
    return samples;
  };
  const first = play();
  assert.deepEqual(play(), first);
  for (const [index, cue] of score.cues.entries()) {
    assert.equal(first[cue.at * 60][0], cue.label);
    assert.equal(first[cue.at * 60][2], cue.aim?.tool);
    if (index) assert.equal(first[cue.at * 60 - 1][0], score.cues[index - 1].label);
    a.spectacle();
    for (let step = 0; step <= cue.at * 60 + 30; step++) a.step();
    const playback = a.core.playback;
    a.spectacle();
    playback.stop();
    assert.equal(playback.sample(1 / 60), null);
    assert.equal(a.core.playback, null);
    assert.equal(a.cue, '');
    assert.deepEqual(a.core.flow.wind, wind);
    assert.deepEqual(a.core.gust, gust);
    assert.deepEqual(snapshot(), initial);
  }
  a.spectacle();
  for (let i = 0; i < 300; i++) a.step();
  a.pause();
  for (let i = 0; i < 1000; i++) a.step();
  assert.equal(a.cue, 'Feu établi');
  a.pause();
  a.step();
  assert.equal(a.cue, 'Brise');
  const stale = a.core.playback;
  await a.select('bois');
  assert.equal(a.cue, '');
  assert.deepEqual(writes, initial.writes);
  a.spectacle();
  stale.stop();
  assert.equal(a.cue, 'Feu établi', 'un ancien lecteur ne retire pas le nouveau');
  for (let i = 0; i <= 25 * 60; i++) a.step();
  assert.equal(a.cue, 'Soufflet');
  a.spectacle();
  await a.select('brasier');
  assert.deepEqual(snapshot(), initial);
}));

test('C124 : la partition sollicite la vapeur, une braise chaude et la reprise locale', () => {
  const recipe = getPreset('brasier');
  const core = { flow: { wind: [0, 0, 0] }, setFlow({ wind }) { this.flow.wind = wind; }, setGust() {}, setSimulationPlayback() {} };
  const score = spectacleScore('brasier', false);
  const playback = startStudioSpectacle(core, recipe, score, undefined, () => {}, () => {});
  const wet = new WetFuel();
  const dt = 1 / 60;
  const bed = 8 * 16 + 3;
  const source = recipe.brushes[0];
  let peakSteam = 0;
  for (let i = 0; i < score.duration * 60; i++) {
    const time = i * dt;
    const aim = playback.sample(dt);
    const brushes = playback.tools.updateReused(dt, {
      tool: aim?.tool ?? 'none', active: aim?.active ?? false, point: aim?.point ?? [0, 0, 0],
      cameraForward: aim?.cameraForward ?? [0, 0, -1], room: 7, domainHeight: recipe.worldHeight,
    });
    wet.apply(source, brushes, recipe.worldHeight, dt, time);
    if (time >= 25 && time < 26.6) peakSteam = Math.max(peakSteam, wet.steam.filter(puff => time - puff.born < STEAM_LIFETIME).length);
    if (time === 28) {
      assert.equal(wet.bed[bed], 0);
      assert.equal(wet.bed[8 * 16 + 15], 255);
      assert.ok(wet.heatAt(bed, time) > 0.3);
    }
    if (time === 31) assert.equal(wet.bed[bed], 255);
  }
  assert.ok(peakSteam > 0);
  assert.ok(wet.bed.every(value => value === 255));
});

test('C172 : le bouton des bûches change le feu, l’adresse et la prochaine ouverture ; un échec ne change rien', () => withStudioTabs(async ({ a }) => {
  const { tab } = a, remembered = [];
  tab.ready = true;
  tab.coreRef.current.foyerMode = null;
  tab.rememberWelcomeFire = (on) => { remembered.push(on); };
  let works = false;
  tab.rebuild = async () => { if (works) tab.coreRef.current.foyerMode = tab.fireIn(tab.studioSceneRef.current); return works; };
  await tab.toggleLogs();
  assert.deepEqual([{ ...tab.fires.current }, remembered, tab.location.searchParams.get('foyer')], [{ recipe: null, decor: null }, [], null]);
  works = true;
  await tab.toggleLogs();
  assert.deepEqual([tab.fires.current.recipe, remembered, tab.location.searchParams.get('foyer')], ['buches', [true], 'buches']);
  await tab.toggleLogs();
  assert.deepEqual([tab.fires.current.recipe, remembered, tab.location.searchParams.get('foyer')], [null, [true, false], null]);
  // In a décor the button is a choice of the moment: the next opening keeps its fire.
  tab.studioSceneRef.current = { id: 'piece', preset: 'bois' };
  await tab.toggleLogs();
  assert.deepEqual([{ ...tab.fires.current }, remembered], [{ recipe: null, decor: 'buches' }, [true, false]]);
}));

test('C124 : H et ? interrompent le spectacle comme les boutons Cinéma et Aide', () => withStudioTabs(async ({ a }) => {
  const { tab } = a;
  tab.shortcutsEnabled = true;
  tab.acceptsStudioShortcut = () => true;
  tab.setCinemaEnabled = (change) => { tab.cinema = change(Boolean(tab.cinema)); };
  tab.setHelpOpen = (open) => { tab.helpOpen = open; };
  const command = (node) => runInNewContext(`(${code.slice(node.start, node.end)})`, tab);
  tab.toggleCinema = command(callbacks.get('toggleCinema').arguments[0]);
  if (callbacks.has('openHelp')) tab.openHelp = command(callbacks.get('openHelp'));
  const shortcutEffect = hook.body.body.map((node) => node.expression)
    .find((node) => node?.callee?.name === 'useEffect' && code.slice(node.start, node.end).includes('const move = studioHistoryShortcut'));
  const unsubscribe = command(shortcutEffect.arguments[0])();
  try {
    for (const [key, state] of [['h', 'cinema'], ['?', 'helpOpen']]) {
      a.spectacle();
      a.step();
      a.fire('keydown', { key });
      assert.equal(tab[state], true);
      assert.equal(a.cue, '', key);
      tab[state] = false;
    }
  } finally { unsubscribe(); }
}));
