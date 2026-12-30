import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseStartupTier, detectStartupTier, loadStartupTier, saveStartupTier, startupRenderProfile, STARTUP_TIER_KEY } from '../src/app/startupTier.ts';
import { canDetectStudioProfile, saveStudioProfile } from '../src/app/studioProfiles.ts';
import { readStudioScene } from '../src/app/startupScene.ts';
import { AUTOSAVE_KEY, createSceneDocument, createShareUrl, serializeSceneDocument } from '../src/core/persistence/index.ts';

const desktop = { coarsePointer: false, screen: { width: 1920, height: 1080 }, deviceMemory: 8 };
const cases = [
  ['no hints', {}, 'M'],
  ['desktop', desktop, 'M'],
  ['4 GiB inclusive', { ...desktop, deviceMemory: 4 }, 'S'],
  ['2 GiB', { deviceMemory: 2 }, 'S'],
  ['above memory threshold', { deviceMemory: 4.01 }, 'M'],
  ...[0, -1, NaN, Infinity, undefined].map((deviceMemory) => [`unknown memory ${deviceMemory}`, { deviceMemory }, 'M']),
  ['touch tablet', { ...desktop, coarsePointer: true }, 'S'],
  ['phone portrait', { screen: { width: 390, height: 844 } }, 'S'],
  ['phone landscape', { screen: { width: 844, height: 390 } }, 'S'],
  ['600 px inclusive', { screen: { width: 600, height: 1000 } }, 'S'],
  ['above screen threshold', { screen: { width: 601, height: 1000 } }, 'M'],
  ['invalid screen', { screen: { width: 0, height: 844 } }, 'M'],
  ['nonfinite screen', { screen: { width: 390, height: Infinity } }, 'M'],
  ['fallback in info', { ...desktop, adapter: { info: { isFallbackAdapter: true } } }, 'S'],
  ['older fallback location', { ...desktop, adapter: { isFallbackAdapter: true } }, 'S'],
  ['nonfallback', { adapter: { info: { isFallbackAdapter: false } } }, 'M'],
  ['filtered info', { adapter: { info: {} } }, 'M'],
  ['no adapter', { adapter: null }, 'M'],
  ['unknown GPU name stays neutral', { adapter: { info: { vendor: 'unrecognized', description: 'Mystery GPU' } } }, 'M'],
  ['Intel UHD iGPU', { ...desktop, adapter: { info: { vendor: 'intel', description: 'Intel(R) UHD Graphics 630' } } }, 'S'],
  ['Intel Iris Xe iGPU', { ...desktop, adapter: { info: { vendor: 'intel', description: 'Intel(R) Iris(R) Xe Graphics' } } }, 'S'],
  ['Intel integrated architecture only', { ...desktop, adapter: { info: { vendor: 'intel', architecture: 'gen-12lp' } } }, 'S'],
  ['AMD integrated Radeon Graphics', { ...desktop, adapter: { info: { vendor: 'amd', description: 'AMD Radeon(TM) Graphics' } } }, 'S'],
  ['AMD integrated Vega 8', { ...desktop, adapter: { info: { vendor: 'amd', description: 'AMD Radeon(TM) Vega 8 Graphics' } } }, 'S'],
  ['AMD integrated 780M', { ...desktop, adapter: { info: { vendor: 'amd', description: 'AMD Radeon 780M Graphics' } } }, 'S'],
  ['NVIDIA GTX 1050', { ...desktop, adapter: { info: { vendor: 'nvidia', description: 'NVIDIA GeForce GTX 1050 Ti' } } }, 'S'],
  ['NVIDIA GTX 1060', { ...desktop, adapter: { info: { vendor: 'nvidia', description: 'NVIDIA GeForce GTX 1060 6GB' } } }, 'S'],
  ['NVIDIA GTX 1070', { ...desktop, adapter: { info: { vendor: 'nvidia', description: 'NVIDIA GeForce GTX 1070' } } }, 'S'],
  ['NVIDIA MX450', { ...desktop, adapter: { info: { vendor: 'nvidia', description: 'NVIDIA GeForce MX450' } } }, 'S'],
  ['SwiftShader software adapter', { ...desktop, adapter: { info: { description: 'Google SwiftShader' } } }, 'S'],
  ['Apple Silicon stays M', { ...desktop, adapter: { info: { vendor: 'apple', architecture: 'metal-3', description: 'Apple M4' } } }, 'M'],
  ['Modern NVIDIA RTX stays M', { ...desktop, adapter: { info: { vendor: 'nvidia', description: 'NVIDIA GeForce RTX 4080' } } }, 'M'],
  ['Modern AMD RX stays M', { ...desktop, adapter: { info: { vendor: 'amd', description: 'AMD Radeon RX 7800 XT' } } }, 'M'],
  ['Discrete Intel Arc stays M', { ...desktop, adapter: { info: { vendor: 'intel', architecture: 'xe-hpg', description: 'Intel(R) Arc(TM) A770 Graphics' } } }, 'M'],
];
test('startup tier: table of optional signals and inclusive thresholds', () => {
  for (const [name, hints, tier] of cases) {
    const before = structuredClone(hints);
    assert.equal(chooseStartupTier(hints), tier, name);
    assert.deepEqual(hints, before, `${name}: pure, no input mutation`);
  }
});

test('automatic tier applies only without a link, autosave or explicit tier query', () => {
  const base = 'http://localhost/';
  const saved = createSceneDocument('torche', 'L');
  const empty = { getItem: () => null };
  assert.equal(readStudioScene(base, empty).startupTierEligible, true);
  assert.equal(readStudioScene(`${base}?preset=bougie`, empty).startupTierEligible, true);
  for (const tier of ['S', 'M', 'L', 'XL', '', 'unknown']) {
    assert.equal(readStudioScene(`${base}?tier=${tier}`, empty).startupTierEligible, false);
  }
  const autosave = readStudioScene(base, { getItem: (key) => key === AUTOSAVE_KEY ? serializeSceneDocument(saved) : null });
  assert.equal(autosave.startupTierEligible, false);
  assert.deepEqual(autosave.document, saved);
  const link = readStudioScene(createShareUrl(saved, base), empty);
  assert.equal(link.startupTierEligible, false);
  assert.deepEqual(link.document, saved);
  // The first-visit choice is recorded apart from the autosave and reused, not re-detected.
  const store = new Map();
  const memory = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  saveStartupTier('S', memory);
  assert.equal(store.get(STARTUP_TIER_KEY), 'S');
  assert.equal(loadStartupTier(memory), 'S');
  const second = readStudioScene(`${base}?preset=torche`, memory);
  assert.equal(second.startupTierEligible, false);
  assert.equal(second.document.tier, 'S');
  assert.equal(second.document.preset, 'torche');
  assert.equal(readStudioScene(`${base}?tier=L`, memory).document.tier, 'L', 'explicit tier wins');
  store.set(STARTUP_TIER_KEY, 'XL');
  assert.equal(loadStartupTier(memory), null, 'only S/M are recorded choices');
  assert.equal(readStudioScene(base, memory).startupTierEligible, true);
  assert.equal(loadStartupTier({ getItem() { throw new Error('denied'); } }), null);
  assert.doesNotThrow(() => saveStartupTier('M', { setItem() { throw new Error('quota'); } }));
  for (const result of [readStudioScene(`${base}#bad`, empty), readStudioScene(base, { getItem: () => '{' }),
    readStudioScene(base, { getItem() { throw new Error('denied'); } })]) {
    assert.equal(result.startupTierEligible, false, 'unreadable existing data is not a first visit');
  }
});

test('metadata detection: no device, absent/rejected/slow adapter, cancellation', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let request;
  let requested = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    deviceMemory: 8,
    gpu: { requestAdapter: (options) => { assert.equal(options.powerPreference, 'high-performance'); requested++; return request(); } },
  } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    screen: desktop.screen, matchMedia: (query) => { assert.equal(query, '(pointer: coarse)'); return { matches: false }; },
  } });
  try {
    const signal = new AbortController().signal;
    request = async () => ({ info: { isFallbackAdapter: true }, requestDevice: () => assert.fail('no device allowed') });
    assert.equal(await detectStartupTier(signal), 'S');
    request = async () => ({ info: { vendor: 'intel', description: 'Intel(R) Iris(R) Xe Graphics' }, requestDevice: () => assert.fail('no device allowed') });
    assert.equal(await detectStartupTier(signal), 'S');
    request = async () => null;
    assert.equal(await detectStartupTier(signal), 'M');
    request = async () => { throw new Error('denied'); };
    assert.equal(await detectStartupTier(signal), 'M');
    request = () => new Promise(() => {});
    assert.equal(await detectStartupTier(signal), 'M', 'optional adapter discovery has a deadline');
    const abort = new AbortController();
    request = async () => { abort.abort(); return null; };
    await assert.rejects(detectStartupTier(abort.signal), { name: 'AbortError' });
    abort.abort();
    const before = requested;
    await assert.rejects(detectStartupTier(abort.signal), { name: 'AbortError' });
    assert.equal(requested, before);
    delete navigator.gpu;
    assert.equal(await detectStartupTier(signal), 'M');
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator); else delete globalThis.navigator;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow); else delete globalThis.window;
  }
});

test('render profile uses the same first-visit probe, with precedence for explicit settings', (t) => {
  for (const [name, signals, tier] of cases) {
    assert.equal(startupRenderProfile(chooseStartupTier(signals), true), tier === 'S' ? 'fluid' : 'balanced', name);
    assert.equal(startupRenderProfile(chooseStartupTier(signals), false), 'approx', `${name} without WebGPU`);
  }
  assert.equal(startupRenderProfile('M', false), 'approx', 'switch automatically to approx without WebGPU');
  assert.equal(startupRenderProfile('S', false), 'approx', 'switch automatically to approx on S without WebGPU');
  const values = new Map();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
  t.after(() => { if (old) Object.defineProperty(globalThis, 'localStorage', old); else delete globalThis.localStorage; });
  const base = new URL('http://localhost/');
  assert.equal(canDetectStudioProfile('tsl', base), true);
  for (const suffix of ['?preset=bois', '?engine=tsl', '?tier=S', '?scene=test', '#flame-core-v1=test']) {
    assert.equal(canDetectStudioProfile('tsl', new URL(suffix, base)), false);
  }
  for (const engine of ['approx', 'wasm']) assert.equal(canDetectStudioProfile(engine, base), false);
  for (const id of ['approx', 'fluid', 'balanced', 'detailed', 'ultra']) {
    saveStudioProfile(id, base.href);
    assert.equal(canDetectStudioProfile('tsl', base), false);
  }
});
