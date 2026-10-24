import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { parseAst } from 'rolldown/parseAst';
import { createCoreHost } from '../src/app/coreHost.ts';
import { FlameCore } from '../src/core/FlameCore.ts';
import { createSceneDocument, validateSceneDocument } from '../src/core/persistence/index.ts';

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

// r186 renderer disposal is asynchronous. Exercise the real core methods with
// CPU resources, including cancellation during successful/failed compilation.
for (const compilationState of ['ready', 'pending', 'failed']) {
  const compilation = deferred();
  const rendererRelease = deferred();
  const cleanup = [];
  const resource = (name) => ({ dispose() { cleanup.push(name); } });
  const core = Object.assign(Object.create(FlameCore.prototype), {
    disposed: false, released: false, warming: false,
    rendererDisposal: Promise.resolve(),
    stop() { cleanup.push('stop'); },
    preparePipelines: () => compilation.promise.then(() => {
      if (compilationState === 'failed') throw Error('compilation failed');
    }),
    resizeObserver: { disconnect() {} }, controls: resource('controls'),
    volume: resource('volume'), solver: resource('solver'), clearProps() {},
    scene: { remove() {}, traverse() {} }, extraProps: { clear() {} }, listeners: new Set(),
    renderer: { dispose() { cleanup.push('renderer'); return rendererRelease.promise; } },
  });
  if (compilationState !== 'ready') void core.warmup().catch(() => {});
  const disposal = core.dispose();
  assert.equal(core.dispose(), disposal, 'repeated disposal returns the same completion');
  assert.equal(core.disposed, true);
  let finished = false;
  void disposal.then(() => { finished = true; });
  await tick();
  assert.equal(cleanup.includes('renderer'), compilationState === 'ready');
  assert.equal(finished, false);
  compilation.resolve();
  await tick();
  assert.equal(cleanup.filter((name) => name === 'renderer').length, 1);
  assert.equal(finished, false, 'compilation completion alone does not release the renderer');
  rendererRelease.resolve();
  await disposal;
  assert.deepEqual(cleanup, ['stop', 'controls', 'volume', 'solver', 'renderer']);
}

const slowRelease = deferred();
const slowHost = createCoreHost(async () => {
  const core = fake('async-release');
  const dispose = core.dispose;
  let completion;
  core.dispose = () => completion ??= slowRelease.promise.then(dispose);
  return core;
}, () => {}, unexpected);
await tick();
slowHost.dispose();
let successorCreated = false;
const successor = createCoreHost(async () => { successorCreated = true; return fake('after-release'); }, () => {}, unexpected);
await tick();
assert.equal(successorCreated, false, 'a new device waits for asynchronous renderer disposal');
slowRelease.resolve();
await slowHost.settled;
await tick();
assert.equal(successorCreated, true);
assert.equal(peak, 1);
successor.dispose();
await successor.settled;
assert.equal(devices, 0);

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
  createCoreHost, createSceneDocument,
  scenePersistence: { validate: (document) => validateSceneDocument(structuredClone(document)) },
  detectStartupTier: async () => { startupSelections++; return 'S'; },
  saveStartupTier: (tier) => { savedStartupTiers.push(tier); },
  // Normalise VM-realm object prototypes before the strict document validator.
  validateSceneDocument: (document) => validateSceneDocument(structuredClone(document)),
  FlameCore: { create: async (options) => {
    assert.equal(options.tier, context.documentRef.current.tier);
    if (!instances.length) assert.equal(options.tier, 'S', 'choose the startup tier before GPU creation');
    const core = fake(`studio-${instances.length}`);
    const listeners = new Set();
    Object.assign(core, {
      gridTier: 'M',
      setPreset() {}, setCameraPose() {}, applyOverrides() {}, setToolInput() {},
      setTier(tier) { core.gridTier = tier; },
      onMetrics(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      emitMetrics(simulationTime = 0.5) { for (const listener of listeners) listener({ simulationTime, fps: 60, quality: { suggestedTier: null } }); },
    });
    instances.push(core);
    return core;
  } },
  canvasRef: { current: {} }, coreRef: { current: null }, hostRef: { current: null },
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
  createSceneSession: () => ({ clear() {}, dispose() {}, load: async () => {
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
let cleanup = invoke(effect);
await tick();
let studioCore = instances.at(-1);
assert.equal(context.documentRef.current.tier, 'S', 'first-visit tier chosen before creating the core');
assert.equal(startupSelections, 1);
assert.deepEqual(savedStartupTiers, ['S'], 'first-visit choice recorded apart from the autosave');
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
const studioHost = context.hostRef.current;
cleanup();
await studioHost.settled;
assert.equal(devices, 0);
assert.equal(peak, 1);

// Failure after core creation but before the host receives it must still await
// async renderer disposal. Execute the real hook, not a copy of its catch block.
const createBeforeFailure = context.FlameCore.create;
const releaseFailedCore = deferred(), disposalStarted = deferred();
let disposalCalls = 0;
context.FlameCore.create = async (options) => {
  const core = await createBeforeFailure(options);
  const dispose = core.dispose;
  let completion;
  core.dispose = () => {
    disposalCalls++;
    disposalStarted.resolve();
    return completion ??= releaseFailedCore.promise.then(dispose);
  };
  return core;
};
failDecor = true;
cleanup = invoke(effect);
const failedInitialization = context.hostRef.current;
await disposalStarted.promise;
let initializationSettled = false;
void failedInitialization.settled.then(() => { initializationSettled = true; });
let afterFailureCreated = false;
const afterFailure = createCoreHost(async () => {
  afterFailureCreated = true;
  return fake('after-decor-failure');
}, () => {}, unexpected);
await tick();
assert.equal(initializationSettled, false, 'failed decoration still owns async core disposal');
assert.equal(afterFailureCreated, false, 'the successor cannot acquire a device during failed initialization cleanup');
assert.equal(devices, 1);
releaseFailedCore.resolve();
await failedInitialization.settled;
await tick();
assert.equal(disposalCalls, 1);
assert.equal(afterFailureCreated, true);
assert.equal(peak, 1);
cleanup();
afterFailure.dispose();
await afterFailure.settled;
assert.equal(devices, 0);
context.FlameCore.create = createBeforeFailure;

// The bar derives the pause notice from playback state, independently of other messages.
const { code: barCode } = await transformWithOxc(await readFile(new URL('../src/app/ActionBar.tsx', import.meta.url), 'utf8'), 'ActionBar.tsx');
const bar = parseAst(barCode).body.map((node) => node.declaration ?? node).find((node) => node.id?.name === 'ActionBar');
const declarations = bar.body.body.filter((node) => node.type === 'VariableDeclaration').flatMap((node) => node.declarations);
const source = (name) => { const init = declarations.find((node) => node.id.name === name).init; return barCode.slice(init.start, init.end); };
const notice = (paused, ready = true) => runInNewContext(`(() => { const runState = ${source('runState')}; return ${source('statusMessage')}; })()`,
  { notice: '', message: 'Photo PNG téléchargée.', paused, ready });
assert.match(notice(true), /Simulation en pause\./);
assert.doesNotMatch(notice(false), /Simulation en pause\./);
assert.match(notice(false), /Simulation en cours\./);
// Before startup succeeds (or after it failed), no running/paused state is announced.
assert.doesNotMatch(notice(false, false), /Simulation en/);
assert.match(notice(false, false), /Photo PNG téléchargée\./);
await import('./test-app-preparation.mjs');
console.log('[app:lifecycle] PASS · cancelled creation, StrictMode serialization, single device, running/paused rebuilds, decor, readiness, retry, pause notice, warmup lock, unmount and error cleanup (CPU doubles).');
