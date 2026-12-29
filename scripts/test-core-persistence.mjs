// C6: logical scene/transport contracts and photo orchestration, no GPU claims.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { windAtTime } from '../src/core/sim/windGust.ts';
import { PRESETS } from '../src/core/presets.ts';
import { DEFAULT_COMBUSTION, TSL_ONLY_COMBUSTION_KEYS } from '../src/core/sim/combustion.ts';
import { DEFAULT_FLOW } from '../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER, TSL_ONLY_RENDER_KEYS } from '../src/core/render/flameShading.ts';
import { createGridSpec, GRID_TIERS } from '../src/core/sim/gridSpec.ts';
import {
  AUTOSAVE_KEY, SCENE_HASH_PREFIX, SCENE_PARAMETER_LIMITS, MAX_SCENE_JSON_LENGTH, MAX_SCENE_HASH_LENGTH,
  SCENE_RENDER_NEUTRAL, SCENE_COMBUSTION_NEUTRAL, SceneDocumentError, createSceneDocument, validateSceneDocument, parseSceneDocument, serializeSceneDocument,
  saveAutosave, loadAutosave, clearAutosave, encodeSceneHash, decodeSceneHash, createShareUrl, readSceneFromUrl,
  captureStill,
} from '../src/core/persistence/index.ts';

const clone = (value) => structuredClone(value);
// Canonical document: the C75/C76 render keys and the C81 combustion keys are always explicit (here neutral).
const scene = () => ({
  ...createSceneDocument('bois', 'M'),
  combustion: { burnRate: 20, ignitionWidth: 0.1, ...SCENE_COMBUSTION_NEUTRAL },
  flow: { wind: [-2, 0.25, 3], drag: 0.4 },
  render: { exposure: 4, blueColor: [0.1, 0.2, 1], lightDirection: [-0.4, 0.8, 0.4], raySteps: 128, ...SCENE_RENDER_NEUTRAL },
});
const invalid = (value, message) => assert.throws(() => validateSceneDocument(value), (error) => {
  assert.ok(error instanceof SceneDocumentError);
  assert.match(error.message, /^Scène invalide/);
  if (message) assert.match(error.message, message);
  return true;
});

test('C122: still wind orientation round-trips and legacy share bytes stay readable', () => {
  const legacyDoc = {
    version: 1, preset: 'brasier',
    combustion: { oxygenDemand: 0, sootFormation: 0, oxygenMix: 0 },
    flow: { wind: [0, 0, 0] },
    render: { fireGlow: 0.15, fireGlowRadius: 14, edgeFade: 1, edgeFadeCells: 10, sharpen: 0.5, multiScatter: 0, detailOctaves: 1, lightUpdateStride: 1, floorShadow: 0 },
    camera: { position: [3.3, 1.7, 4], target: [0, 1.25, 0], fov: 42 },
    tier: 'S',
  };
  const legacy = '#flame-core-v1=' + Buffer.from(JSON.stringify(legacyDoc)).toString('base64url');
  assert.equal(createHash('sha256').update(legacy).digest('hex'), 'c96b9754a98c02c5d0df8fc7b76de2fe3aa846c48ee082bb5273dfe7be87f07e');
  const calm = { ...legacyDoc, version: 2 };
  assert.deepEqual(decodeSceneHash(legacy), calm);
  assert.equal(Object.hasOwn(decodeSceneHash(legacy), 'windOrientation'), false);

  for (const [bearing, elevation] of [[135.5, 30], [0, -90], [360, 90]]) {
    const windOrientation = { bearing, elevation };
    const oriented = { ...calm, windOrientation };
    const restored = decodeSceneHash(encodeSceneHash(oriented));
    assert.deepEqual(restored, oriented);
    assert.notEqual(validateSceneDocument(oriented).windOrientation, windOrientation);
  }
  for (const windOrientation of [null, [], {}, { bearing: 135 }, { elevation: 30 }, { bearing: -1, elevation: 30 },
    { bearing: 361, elevation: 30 }, { bearing: 135, elevation: -91 }, { bearing: 135, elevation: 91 },
    { bearing: NaN, elevation: 30 }, { bearing: 135, elevation: Infinity },
    { bearing: '135', elevation: 30 }, { bearing: 135, elevation: 30, roll: 0 }]) {
    invalid({ ...calm, windOrientation }, /windOrientation/);
  }
});

test('gusts peak and recede on simulation time, including in still air and shared scenes', () => {
  const base = [0, 0, 0];
  const gust = { frequency: 30, peak: [0, 0, -3] };
  assert.deepEqual(windAtTime(base, gust, 0), base);
  assert.deepEqual(windAtTime(base, gust, 1), gust.peak);
  assert.deepEqual(windAtTime(base, gust, 2), base);
  assert.deepEqual(windAtTime([1, 0, 0], gust, 1), [1, 0, -3]);
  assert.deepEqual(decodeSceneHash(encodeSceneHash({...scene(), gust})).gust, gust);
  for (const bad of [null, {}, {...gust, frequency: 0}, {...gust, frequency: 121}, {...gust, peak: [40, 40, 0]}]) {
    invalid({...scene(), gust: bad}, /gust/);
  }
});

test('gust peaks vary independently inside the requested cone and strength range', () => {
  const base = [0, 0, 0];
  for (const peak of [[0,3,0], [1,2,2]]) {
    const gust = {frequency: 60, peak, spread: 35, variation: 40};
    assert.deepEqual(decodeSceneHash(encodeSceneHash({...scene(), gust})).gust, gust);
    const samples = Array.from({length: 40}, (_, i) => {
      const t = i + 0.5;
      const sample = windAtTime(base, gust, t);
      assert.deepEqual(sample, windAtTime(base, gust, t));
      const norm = Math.hypot(...sample);
      assert.ok(norm >= 1.8 && norm <= 3);
      const cosine = sample.reduce((sum, n, axis) => sum + n * peak[axis], 0) / (3 * norm);
      assert.ok(cosine >= Math.cos(35 * Math.PI / 180) - 1e-12);
      assert.ok(Math.abs(Math.hypot(...windAtTime(base, {...gust, variation: 0}, t)) - 3) < 1e-12);
      assert.ok(windAtTime(base, {...gust, spread: 0}, t).every((n, axis) => Math.abs(n - peak[axis]*norm/3) < 1e-12));
      return [norm, cosine];
    });
    for (const axis of [0,1]) assert.ok(new Set(samples.map(s => s[axis])).size > 30);
    for (const bad of [{spread: -1}, {spread: 181}, {variation: 101}, {variation: '10'}]) invalid({...scene(), gust: {...gust, ...bad}}, /gust/);
  }
});

test('variable timing changes active and calm intervals independently at a fixed mean frequency', () => {
  for (const [durationVariation, gapVariation] of [[80, 0], [0, 80], [80, 80]]) {
    const gust = {frequency: 60, peak: [1, 0, 0], durationVariation, gapVariation};
    const restored = decodeSceneHash(encodeSceneHash({...scene(), gust})).gust;
    const runs = [[], []];
    let previous = true, start = 0;
    for (let i = 0; i <= 8000; i++) {
      const active = windAtTime([0,0,0], restored, (i + 0.5) / 1000)[0] > 0;
      if (active !== previous) {
        runs[Number(previous)].push(i - start);
        start = i;
        previous = active;
      }
    }
    for (const [active, variation] of [[0, gapVariation], [1, durationVariation]]) {
      const lengths = runs[active];
      assert.equal(lengths.length, 8);
      assert.ok(Math.abs(lengths.reduce((a,b) => a+b) - 4000) <= 4);
      assert.equal(Math.max(...lengths) - Math.min(...lengths) > 2, variation > 0);
    }
    for (const bad of [{durationVariation: 100}, {gapVariation: -1}, {gapVariation: null}]) invalid({...scene(), gust: {...gust, ...bad}}, /gust/);
  }
});

test('tool preferences round-trip, reject corrupt settings and leave old scene defaults canonical', () => {
  const original = scene();
  const settings = {toolRadii: {eau: 1.5, gaz: 0.75}, paddleSettings: {shape: 'barre', target: [0, 1, 0.3], angle: 0.4}, carriedPilot: false, shortcutsEnabled: false};
  const shared = decodeSceneHash(encodeSceneHash({...original, ...settings}));
  for (const [key, value] of Object.entries(settings)) assert.deepEqual(shared[key], value);
  assert.equal(serializeSceneDocument(original), serializeSceneDocument({...original, toolRadii: {eau: 1}, carriedPilot: true, shortcutsEnabled: true}));
  for (const bad of [{toolRadii:{eau:2.5}}, {toolRadii:{porte:1}}, {toolRadii:{gaz:0.8}}, {carriedPilot:0}, {shortcutsEnabled:null},
    {paddleSettings:{...settings.paddleSettings, target:[NaN,0,0]}}, {paddleSettings:{...settings.paddleSettings, shape:'x'}}]) invalid({...original, ...bad});
});

test('active tools round-trip and incompatible selections are rejected', () => {
  for (const selectedTool of ['none','eau','souffle','lance','gaz','etincelle','explosion','sorts','palette']) {
    const doc = {...createSceneDocument('brasier'), selectedTool};
    assert.equal(decodeSceneHash(encodeSceneHash(doc)).selectedTool, selectedTool);
  }
  // C251: the weapon in the hands is a tool of its own recipe only.
  assert.equal(decodeSceneHash(encodeSceneHash({...createSceneDocument('jet'), selectedTool:'porte'})).selectedTool, 'porte');
  const combined = {...createSceneDocument('brasier'), selectedTool:'eau', paddleEquipped:true};
  assert.equal(decodeSceneHash(encodeSceneHash(combined)).paddleEquipped,true);
  invalid({...combined, selectedTool:'porte'}, /selectedTool/);
  invalid({...combined, selectedTool:'gaz'}, /paddleEquipped/);
  invalid({...createSceneDocument('couloir'), selectedTool:'sorts'}, /selectedTool/);
});

test('domain size is optional in v1, bounded and round-trips through a shared scene', () => {
  const original = scene();
  assert.equal(serializeSceneDocument({...original,domainScale:1}),serializeSceneDocument(original));
  const larger = {...original,domainScale:1.5};
  assert.equal(decodeSceneHash(encodeSceneHash(larger)).domainScale,1.5);
  for (const bad of [null,0,-1,20,'1.5',NaN]) invalid({...original,domainScale:bad},/domainScale/);
});

test('axis edits preserve the other extents and round-trip in a shared scene', () => {
  const original = scene();
  assert.equal(serializeSceneDocument({...original, domainSteps: [0, 0, 0]}), serializeSceneDocument(original));
  const edited = {...original, domainSteps: [-0.5, 0.25, 1], domainScale: 1.5};
  assert.deepEqual(decodeSceneHash(encodeSceneHash(edited)).domainSteps, edited.domainSteps);
  for (const bad of [null, [], [0, 1], [0, 0, 0, 0], [3, 0, 0], [0, -1, 0], [0, 0.3, 0], ['1', 0, 0]]) {
    invalid({...original, domainSteps: bad}, /domainSteps/);
  }
  for (const preset of PRESETS) for (const tier of GRID_TIERS) {
    const base = createGridSpec(tier, preset.worldHeight, preset.aspect);
    for (const axis of [0, 1, 2]) {
      const steps = [0, 0, 0];
      steps[axis] = -0.25;
      const grid = createGridSpec(tier, preset.worldHeight, preset.aspect, steps);
      assert.equal(grid.cellSize, base.cellSize);
      assert.deepEqual(grid.worldSize, base.dims.map((n, i) => (n + (i === axis ? -4 : 0)) * base.cellSize));
      assert.equal(grid.cellCount, grid.dims.reduce((a, b) => a * b));
    }
  }
});

test('all recipes and tiers round-trip with the current defaults and overrides', () => {
  for (const preset of PRESETS) for (const tier of GRID_TIERS) {
    const document = createSceneDocument(preset.id, tier);
    const burn = { ...DEFAULT_COMBUSTION, ...preset.combustion };
    assert.deepEqual(document.combustion, Object.fromEntries(TSL_ONLY_COMBUSTION_KEYS.map((key) => [key, burn[key]])));
    assert.deepEqual(document.camera, preset.camera);
    assert.notEqual(document.camera.position, preset.camera.position);
    const full = { ...document,
      combustion: { ...DEFAULT_COMBUSTION, ...preset.combustion },
      flow: { ...DEFAULT_FLOW, ...preset.flow }, render: { ...DEFAULT_RENDER, ...preset.render },
    };
    assert.deepEqual(parseSceneDocument(serializeSceneDocument(full)), full);
    assert.deepEqual(decodeSceneHash(encodeSceneHash(full)), full);
    assert.ok(encodeSceneHash(full).length < MAX_SCENE_HASH_LENGTH);
  }
  for (const [group, defaults] of Object.entries({ combustion: DEFAULT_COMBUSTION, flow: DEFAULT_FLOW, render: DEFAULT_RENDER })) {
    assert.deepEqual(Object.keys(SCENE_PARAMETER_LIMITS[group]).sort(), Object.keys(defaults).sort(), `${group}: every core key is covered`);
  }
});

test('validation detaches nested vectors and canonicalises without mutating input', () => {
  const input = scene();
  const frozen = clone(input);
  const output = validateSceneDocument(input);
  output.camera.position[0] = 12;
  output.flow.wind[0] = 13;
  output.render.blueColor[0] = 0.9;
  assert.deepEqual(input, frozen);
  const reordered = { ...input, flow: { drag: 0.4, wind: [-2, 0.25, 3] }, combustion: { ignitionWidth: 0.1, burnRate: 20 } };
  assert.equal(serializeSceneDocument(input), serializeSceneDocument(reordered));
});

test('temporalBlend is an optional v1 override with inclusive bounds and unchanged old documents', () => {
  const old = scene();
  assert.equal(old.version, 2);
  assert.equal(Object.hasOwn(parseSceneDocument(serializeSceneDocument(old)).render, 'temporalBlend'), false);
  for (const temporalBlend of [0, 0.8, 0.95]) {
    const input = { ...old, render: { ...old.render, temporalBlend } };
    assert.deepEqual(parseSceneDocument(serializeSceneDocument(input)), input);
    assert.deepEqual(decodeSceneHash(encodeSceneHash(input)), input);
  }
  for (const temporalBlend of [-0.001, 0.951, NaN, Infinity, '0.8', null]) {
    invalid({ ...old, render: { temporalBlend } }, /temporalBlend/);
  }
});

test('emptySpaceSkip is an optional integer v1 override with a strict 0/1 rollback', () => {
  const old = scene();
  assert.equal(old.version, 2);
  assert.equal(Object.hasOwn(parseSceneDocument(serializeSceneDocument(old)).render, 'emptySpaceSkip'), false);
  for (const emptySpaceSkip of [0, 1]) {
    const input = { ...old, render: { ...old.render, emptySpaceSkip } };
    assert.deepEqual(parseSceneDocument(serializeSceneDocument(input)), input);
    assert.deepEqual(decodeSceneHash(encodeSceneHash(input)), input);
  }
  for (const emptySpaceSkip of [-1, 2, 0.5, NaN, Infinity, '1', true, null]) invalid({ ...old, render: { emptySpaceSkip } }, /emptySpaceSkip/);
});

test('C75/C76 keys: absent from a loaded document = neutral, new scene = recipe, saved scene reads back the same', () => {
  // The neutral values switch every effect off and lie in the persisted bounds.
  // C221: `pyroGlow` stays optional (omitted when absent) so the frozen scene-v1 corpus stays untouched.
  const NEUTRAL_RENDER_KEYS = TSL_ONLY_RENDER_KEYS.filter((key) => key !== 'pyroGlow');
  assert.deepEqual(Object.keys(SCENE_RENDER_NEUTRAL).sort(), [...NEUTRAL_RENDER_KEYS].sort());
  assert.deepEqual([SCENE_RENDER_NEUTRAL.fireGlow, SCENE_RENDER_NEUTRAL.edgeFade, SCENE_RENDER_NEUTRAL.sharpen], [0, 0, 0]);
  for (const key of TSL_ONLY_RENDER_KEYS) {
    const limit = SCENE_PARAMETER_LIMITS.render[key];
    assert.ok((SCENE_RENDER_NEUTRAL[key] ?? DEFAULT_RENDER[key]) >= limit.min && (SCENE_RENDER_NEUTRAL[key] ?? DEFAULT_RENDER[key]) <= limit.max, key);
  }
  const zero = { ...SCENE_RENDER_NEUTRAL };
  for (const preset of PRESETS) {
    const look = { ...DEFAULT_RENDER, ...preset.render };
    // An old document (written before C75: no new key) loads neutral, through every reader.
    const old = { version: 1, preset: preset.id, tier: 'M', combustion: {}, flow: {}, render: {}, camera: preset.camera };
    const json = JSON.stringify(old);
    const storage = { getItem: () => json, setItem() {}, removeItem() {} };
    for (const loaded of [validateSceneDocument(old), parseSceneDocument(json), loadAutosave(storage).value,
      decodeSceneHash(`${SCENE_HASH_PREFIX}${Buffer.from(json).toString('base64url')}`)]) {
      assert.deepEqual(loaded.render, zero, `${preset.id}: old document is neutral`);
      // Equal to a document that writes the neutral values (zero gains) explicitly.
      assert.deepEqual(loaded, validateSceneDocument({ ...old, render: zero }));
    }
    // Partial old documents: only the absent keys become neutral, in the stable order.
    const partial = validateSceneDocument({ ...old, render: { sharpen: 1.5, exposure: 2 } });
    assert.deepEqual(partial.render, { exposure: 2, ...zero, sharpen: 1.5 });
    assert.equal(serializeSceneDocument({ ...old, render: { exposure: 2, sharpen: 1.5 } }), serializeSceneDocument(partial));
    // A new scene carries the recipe's values, explicitly.
    const created = createSceneDocument(preset.id, 'M');
    assert.deepEqual(created.render, Object.fromEntries(NEUTRAL_RENDER_KEYS.map((key) => [key, look[key]])), `${preset.id}: new scene = recipe`);
    // Saved then read back (autosave, link): the same document, the same values in force.
    assert.deepEqual(parseSceneDocument(serializeSceneDocument(created)), created);
    assert.deepEqual(decodeSceneHash(encodeSceneHash(created)), created);
    assert.ok(encodeSceneHash(created).length < MAX_SCENE_HASH_LENGTH);
  }
  // The recipes that adopt the keys differ from the neutral reading; the Bougie does not.
  assert.equal(createSceneDocument('bois').render.fireGlow, 0.25);
  assert.equal(createSceneDocument('bois').render.sharpen, 1);
  assert.deepEqual(createSceneDocument('bougie').render, zero);
  // Out-of-bounds or corrupt values of the new keys are still refused.
  for (const [key, value] of [['fireGlow', -0.1], ['fireGlow', 4.1], ['fireGlowRadius', 0], ['fireGlowRadius', 25], ['edgeFade', 0.5],
    ['edgeFade', 2], ['edgeFadeCells', 0.5], ['edgeFadeCells', 33], ['sharpen', -1], ['sharpen', 2.1], ['sharpen', NaN], ['fireGlow', '0.2'], ['sharpen', null],
    ['pyroGlow', -0.1], ['pyroGlow', 3.1], ['pyroGlow', NaN], ['pyroGlow', '1']]) {
    invalid({ ...scene(), render: { [key]: value } }, new RegExp(key));
  }
  const pyro = validateSceneDocument({ ...scene(), render: { pyroGlow: 1.4 } });
  assert.equal(pyro.render.pyroGlow, 1.4);
});

test('C81 keys: absent from a loaded document = model off, new scene = recipe, saved scene reads back the same', () => {
  assert.deepEqual(Object.keys(SCENE_COMBUSTION_NEUTRAL).sort(), [...TSL_ONLY_COMBUSTION_KEYS].sort());
  assert.equal(SCENE_COMBUSTION_NEUTRAL.oxygenDemand, 0, 'neutral = model off');
  for (const key of TSL_ONLY_COMBUSTION_KEYS) {
    const limit = SCENE_PARAMETER_LIMITS.combustion[key];
    assert.ok(SCENE_COMBUSTION_NEUTRAL[key] >= limit.min && SCENE_COMBUSTION_NEUTRAL[key] <= limit.max, key);
  }
  for (const preset of PRESETS) {
    const burn = { ...DEFAULT_COMBUSTION, ...preset.combustion };
    const old = { version: 1, preset: preset.id, tier: 'M', combustion: { burnRate: 9 }, flow: {}, render: {}, camera: preset.camera };
    const json = JSON.stringify(old);
    const storage = { getItem: () => json, setItem() {}, removeItem() {} };
    for (const loaded of [validateSceneDocument(old), parseSceneDocument(json), loadAutosave(storage).value,
      decodeSceneHash(`${SCENE_HASH_PREFIX}${Buffer.from(json).toString('base64url')}`)]) {
      assert.deepEqual(loaded.combustion, { burnRate: 9, ...SCENE_COMBUSTION_NEUTRAL }, `${preset.id}: old document keeps the model off`);
    }
    const created = createSceneDocument(preset.id, 'M');
    assert.deepEqual(created.combustion, Object.fromEntries(TSL_ONLY_COMBUSTION_KEYS.map((key) => [key, burn[key]])), `${preset.id}: new scene = recipe`);
    assert.deepEqual(parseSceneDocument(serializeSceneDocument(created)), created);
    assert.deepEqual(decodeSceneHash(encodeSceneHash(created)), created);
  }
  for (const [key, value] of [['oxygenDemand', -0.1], ['oxygenDemand', 8.1], ['oxygenDemand', NaN], ['sootFormation', -1], ['sootFormation', 51], ['sootFormation', '2'], ['oxygenDemand', null], ['oxygenMix', -0.1], ['oxygenMix', 21], ['oxygenMix', NaN]]) {
    invalid({ ...scene(), combustion: { [key]: value } }, new RegExp(key));
  }
});

test('strict corruption rejection: shape, missing keys, unknown values/fields, non-finite numbers', () => {
  for (const value of [null, 3, [], 'scene', true, new Date()]) invalid(value, /objet/);
  for (const key of Object.keys(scene())) {
    const input = scene(); delete input[key]; invalid(input, /requis/);
  }
  for (const patch of [{ version: 3 }, { version: '1' }, { preset: 'inconnu' }, { preset: '__proto__' }, { tier: 'XXL' }, { tier: 1 }]) {
    invalid({ ...scene(), ...patch }, /inconnu/);
  }
  invalid({ ...scene(), field: [] }, /champ inconnu/);
  // C48 stabilizers: optional v1 flow keys, accepted in bounds and rejected outside.
  const stabilized = validateSceneDocument({ ...scene(), flow: { ...scene().flow, confinementHeatMin: 0.3, confinementHeatMax: 1.2,
    confinementSourceCut: 1, confinementFloor: 0.05, viscosity: 2e-4, viscosityHeat: 2, spongeSide: 6, spongeTop: 3, spongeCells: 5 } });
  assert.equal(stabilized.flow.spongeCells, 5);
  assert.equal(validateSceneDocument(scene()).flow.viscosity, undefined, 'Documents without stabilizers stay neutral.');
  for (const [key, value] of [['confinementSourceCut', 1.5], ['viscosity', -1e-4], ['spongeCells', 40], ['spongeTop', 51], ['confinementHeatMax', 5],
    ['plumeEddy', -0.1], ['plumeEddy', 3.1], ['plumeEddy', NaN], ['plumePulse', -0.1], ['plumePulse', 1.1], ['plumePulse', '0.5'],
    ['sourceVents', -0.1], ['sourceVents', 1.1], ['ventScale', 0], ['ventScale', Infinity], ['windFeed', -0.1], ['windFeed', 4.1]]) {
    invalid({ ...scene(), flow: { [key]: value } }, new RegExp(key));
  }
  const free = validateSceneDocument({ ...scene(), flow: { ...scene().flow, plumeEddy: 1.1, plumePulse: 0.7, sourceVents: 0.5, ventScale: 4 } });
  assert.deepEqual([free.flow.plumeEddy, free.flow.plumePulse, free.flow.sourceVents, free.flow.ventScale], [1.1, 0.7, 0.5, 4]);
  for (const group of ['combustion', 'flow', 'render']) {
    invalid({ ...scene(), [group]: null }, /objet/);
    invalid({ ...scene(), [group]: { typo: 1 } }, /champ inconnu/);
  }
  for (const value of [NaN, Infinity, -Infinity, '20', null, undefined, true]) {
    invalid({ ...scene(), combustion: { burnRate: value } }, /nombre fini/);
  }
  invalid({ ...scene(), camera: { ...scene().camera, near: 0 } }, /champ inconnu/);
  invalid(JSON.parse(serializeSceneDocument(scene()).replace('"combustion":{', '"combustion":{"__proto__":{},')), /champ inconnu/);
  invalid({ ...scene(), flow: Object.create({ wind: [0, 0, 0] }) }, /objet/);
  let getterCalls = 0;
  const input = scene(); Object.defineProperty(input, 'render', { get() { getterCalls++; return {}; }, enumerable: true });
  invalid(input, /propriété de données/);
  assert.equal(getterCalls, 0);
  invalid({ ...scene(), [Symbol('inconnu')]: 1 }, /champ inconnu/);
  assert.equal({}.polluted, undefined);
});

test('every scalar/vector bound is enforced inclusively, integers and nonzero directions too', () => {
  for (const [group, limits] of Object.entries(SCENE_PARAMETER_LIMITS)) for (const [key, limit] of Object.entries(limits)) {
    const accepted = limit.nonzero ? [[1, 0, 0], [-1, 1, 0]] : limit.kind === 'vec3'
      ? [[limit.min, limit.min, limit.min], [limit.max, limit.max, limit.max]] : [limit.min, limit.max];
    for (const value of accepted) validateSceneDocument({ ...createSceneDocument(), [group]: { [key]: value } });
    for (const value of [limit.min - 0.01, limit.max + 0.01, NaN, Infinity]) {
      invalid({ ...scene(), [group]: { [key]: limit.kind === 'vec3' ? [0, value, 0] : value } });
    }
    if (limit.integer) invalid({ ...scene(), [group]: { [key]: limit.min + 0.5 } }, /entier/);
  }
  for (const value of [[], [1, 2], [1, 2, 3, 4], [1, NaN, 0], new Array(3), '0,0,0', { 0: 1, 1: 0, 2: 0 }]) {
    invalid({ ...scene(), flow: { wind: value } });
  }
  invalid({ ...scene(), render: { lightDirection: [0, 0, 0] } }, /non nulle/);
  const extra = [0, 0, 0]; extra.typo = 1;
  invalid({ ...scene(), flow: { wind: extra } }, /champ de tableau inconnu/);
  const accessor = [0, 0, 0];
  Object.defineProperty(accessor, '0', { get() { assert.fail('must not invoke vector getters'); } });
  invalid({ ...scene(), flow: { wind: accessor } }, /propriété de données/);
});

test('camera rejects invalid coordinates, FOV and degenerate/too distant views', () => {
  const input = scene();
  for (const camera of [
    { ...input.camera, position: [...input.camera.target] },
    { ...input.camera, position: [1001, 0, 0] },
    { ...input.camera, target: [0, NaN, 0] },
    { ...input.camera, position: [100, 100, 100] },
    ...[0, 9.9, 100.1, 180, Infinity].map((fov) => ({ ...input.camera, fov })),
  ]) invalid({ ...input, camera }, /camera/);
});

test('JSON corruption, future versions, truncation and oversized inputs fail in French', () => {
  for (const json of ['', '{', serializeSceneDocument(scene()).slice(0, -4), 'undefined']) {
    assert.throws(() => parseSceneDocument(json), /corrompu|mal formé/);
  }
  assert.throws(() => parseSceneDocument(' '.repeat(MAX_SCENE_JSON_LENGTH + 1)), /trop volumineux/);
  assert.throws(() => parseSceneDocument(serializeSceneDocument(scene()).replace('"version":2', '"version":7')), /version inconnue/);
  assert.throws(() => parseSceneDocument(serializeSceneDocument(scene()).replace('"exposure":4', '"exposure":1e309')), /nombre fini/);
});

test('C166: duplicate keys keep their portable code and object path at any depth', () => {
  const depth = 8_000;
  const json = '['.repeat(depth) + '{"key":1,"key":2}' + ']'.repeat(depth);
  assert.throws(() => parseSceneDocument(json), (error) => {
    assert.ok(error instanceof SceneDocumentError);
    assert.equal(error.code, 'duplicate-key');
    assert.ok(error.path === '[0]'.repeat(depth));
    return true;
  });
});

function memoryStorage() {
  const entries = new Map(); const calls = [];
  return { entries, calls,
    getItem(key) { calls.push(['get', key]); return entries.get(key) ?? null; },
    setItem(key, value) { calls.push(['set', key]); entries.set(key, value); },
    removeItem(key) { calls.push(['remove', key]); entries.delete(key); },
  };
}

test('autosave is versioned, validates before write, roundtrips and clears only its own entry', () => {
  const storage = memoryStorage(); storage.entries.set('legacy', 'conserver');
  assert.deepEqual(loadAutosave(storage), { ok: true, value: null });
  assert.deepEqual(saveAutosave(scene(), storage), { ok: true, value: undefined });
  assert.deepEqual(loadAutosave(storage), { ok: true, value: scene() });
  const saved = storage.entries.get(AUTOSAVE_KEY); const writes = storage.calls.length;
  assert.equal(saveAutosave({ ...scene(), tier: 'bad' }, storage).ok, false);
  assert.equal(storage.calls.length, writes);
  assert.equal(storage.entries.get(AUTOSAVE_KEY), saved);
  assert.match(AUTOSAVE_KEY, /:v1$/);
  clearAutosave(storage); clearAutosave(storage);
  assert.deepEqual([...storage.entries], [['legacy', 'conserver']]);
});

test('autosave retains corrupt entries and handles thrown get/set/remove operations and getter', () => {
  const storage = memoryStorage(); storage.entries.set(AUTOSAVE_KEY, '{corrompu');
  assert.match(loadAutosave(storage).message, /corrompu/);
  assert.equal(storage.entries.get(AUTOSAVE_KEY), '{corrompu');
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('quota'); }, removeItem() { throw Error('blocked'); } };
  assert.match(saveAutosave(scene(), blocked).message, /quota dépassé/);
  assert.match(loadAutosave(blocked).message, /stockage indisponible/);
  assert.match(clearAutosave(blocked).message, /stockage indisponible/);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('private'); } });
    assert.equal(saveAutosave(scene()).ok, false);
    assert.equal(loadAutosave().ok, false);
    assert.equal(clearAutosave().ok, false);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    assert.equal(saveAutosave(scene()).ok, true);
    assert.deepEqual(loadAutosave().value, scene());
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('sharing keeps document exclusively in hash and preserves path/query without URL mutation', () => {
  const base = 'http://localhost:5206/core.html?preset=torche&tier=S&label=feu%20visuel#ancien';
  const url = new URL(createShareUrl(scene(), base));
  assert.equal(url.origin, 'http://localhost:5206');
  assert.equal(url.pathname, '/core.html');
  assert.equal(url.search, new URL(base).search);
  assert.match(url.hash, /^#flame-core-v1=[A-Za-z0-9_-]+$/);
  assert.deepEqual(readSceneFromUrl(url.href), scene());
  assert.equal(readSceneFromUrl('http://localhost:5206/core.html?preset=bois'), null);
  assert.equal(decodeSceneHash(''), null);
  assert.throws(() => createShareUrl(scene(), '/relative'), /URL absolue/);
  assert.equal(base.endsWith('#ancien'), true);
});

test('share corruption: version, base64url, UTF-8, JSON, schema, size and truncation', () => {
  const encodedJson = (json) => SCENE_HASH_PREFIX + Buffer.from(json).toString('base64url');
  for (const hash of [
    '#flame-core-v2=abcd', '#autre=abcd', SCENE_HASH_PREFIX, SCENE_HASH_PREFIX + 'a', SCENE_HASH_PREFIX + '===',
    SCENE_HASH_PREFIX + 'YQ+', SCENE_HASH_PREFIX + '_w', SCENE_HASH_PREFIX + 'YR',
    SCENE_HASH_PREFIX + 'a'.repeat(MAX_SCENE_HASH_LENGTH),
    encodedJson('{'), encodedJson('{"version":2}'), encodeSceneHash(scene()).slice(0, -6),
  ]) assert.throws(() => decodeSceneHash(hash), SceneDocumentError);
  assert.throws(() => decodeSceneHash(encodedJson(serializeSceneDocument(scene()).replace('"exposure":4', '"exposure":999'))), /hors bornes/);
});

test('import/validation/transport work without window, navigator, storage or GPU access', () => {
  const result = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--experimental-strip-types', '--input-type=module', '-e', `
    for (const key of ['window', 'navigator', 'localStorage']) {
      Object.defineProperty(globalThis, key, { configurable: true, get() { throw Error('unexpected ' + key); } });
    }
    const m = await import('./src/core/persistence/index.ts');
    const scene = m.parseSceneDocument(m.serializeSceneDocument(m.createSceneDocument()));
    m.decodeSceneHash(m.encodeSceneHash(scene));
  `], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

function photoTarget(renderFrame = () => {}) {
  return { canvas: { width: 640, height: 480, toBlob(callback) { callback(new Blob(['image'], { type: 'image/png' })); } }, renderFrame };
}

test('photo renders once then snapshots immediately; asynchronous rendering finishes before toBlob', async () => {
  const events = []; const target = photoTarget(() => { events.push('render'); });
  target.canvas.toBlob = (callback, type, quality) => { events.push('blob'); assert.equal(type, 'image/jpeg'); assert.equal(quality, 0.8); callback(new Blob(['pixels'])); };
  const pending = captureStill(target, { type: 'image/jpeg', quality: 0.8 });
  assert.deepEqual(events, ['render', 'blob'], 'sync rendering and snapshot share the same stack');
  assert.equal((await pending).size, 6);
  let finish; let encodes = 0;
  const asyncTarget = photoTarget(() => new Promise((resolve) => { finish = resolve; }));
  asyncTarget.canvas.toBlob = (callback, type) => { encodes++; assert.equal(type, 'image/png'); callback(new Blob(['pixels'])); };
  const asyncPending = captureStill(asyncTarget);
  assert.equal(encodes, 0); finish(); await asyncPending; assert.equal(encodes, 1);
});

test('photo reports rendering, encoding, empty-blob and option failures without extra work', async () => {
  for (const render of [() => { throw Error('render'); }, () => Promise.reject(Error('render'))]) {
    const target = photoTarget(render); target.canvas.toBlob = () => assert.fail('no encoding after render failure');
    await assert.rejects(captureStill(target), /rendu de la scène échoué/);
  }
  for (const blob of [null, new Blob([])]) {
    const target = photoTarget(); target.canvas.toBlob = (callback) => callback(blob);
    await assert.rejects(captureStill(target), /encodage/);
  }
  const denied = photoTarget(); denied.canvas.toBlob = () => { throw Error('tainted'); };
  await assert.rejects(captureStill(denied), /refusé/);
  const noRender = photoTarget(() => assert.fail('invalid options cannot render'));
  for (const options of [{ quality: NaN }, { quality: -0.1 }, { quality: 1.01 }, { type: 'unknown' }]) {
    await assert.rejects(captureStill(noRender, options), /qualité|format/);
  }
  noRender.canvas.width = 0;
  await assert.rejects(captureStill(noRender), /canevas vide/);
});
