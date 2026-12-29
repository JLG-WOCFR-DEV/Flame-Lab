import assert from 'node:assert/strict';
import { PARAMETERS, filterParameters, applyParameter, boundParameter, deserializeParameters, parameterId, parametersFromPreset, serializeParameters } from '../src/app/parameters.ts';
import { DEFAULT_COMBUSTION } from '../src/core/sim/combustion.ts';
import { DEFAULT_FLOW } from '../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER } from '../src/core/render/flameShading.ts';
import { PRESETS } from '../src/core/presets.ts';
import { createSceneDocument, parseSceneDocument, serializeSceneDocument, SCENE_PARAMETER_LIMITS, validateSceneDocument } from '../src/core/persistence/sceneDocument.ts';
import { SIMPLE_CONTROLS, SIMPLE_CONTROL_LIMIT, effectiveSimplePatch, sceneWithSimplePatch, simpleControlPatch, simpleControlPositions } from '../src/app/simpleControls.ts';
import { createSimpleControlPreview } from '../src/app/simpleControlPreview.ts';
import { resetSceneParameter, parametersFromScene, sceneWithParameter } from '../src/app/sceneState.ts';
import { AIR_CHOICES, currentChoice, fuelChoices } from '../src/app/fireChoices.ts';

const sources = { combustion: DEFAULT_COMBUSTION, flow: DEFAULT_FLOW, render: DEFAULT_RENDER };
assert.equal(new Set(PARAMETERS.map(parameterId)).size, PARAMETERS.length);
const calls = [];
const target = {
  setCombustion: (patch) => calls.push(['combustion', patch]),
  setFlow: (patch) => calls.push(['flow', patch]),
  setRenderParams: (patch) => calls.push(['render', patch]),
};
for (const descriptor of PARAMETERS) {
  assert.ok(Object.hasOwn(sources[descriptor.section], descriptor.key), parameterId(descriptor));
  assert.equal(typeof sources[descriptor.section][descriptor.key], 'number');
  assert.ok(descriptor.label && descriptor.group);
  assert.ok(Number.isFinite(descriptor.min) && Number.isFinite(descriptor.max));
  assert.ok(descriptor.min < descriptor.max && descriptor.step > 0 && descriptor.step <= descriptor.max - descriptor.min);
  assert.equal(boundParameter(descriptor, descriptor.min - 1000), descriptor.min);
  assert.equal(boundParameter(descriptor, descriptor.max + 1000), descriptor.max);
  const middle = boundParameter(descriptor, (descriptor.min + descriptor.max) / 2);
  assert.ok(middle >= descriptor.min && middle <= descriptor.max);
  for (const invalid of [NaN, Infinity, -Infinity]) assert.throws(() => boundParameter(descriptor, invalid), RangeError);
  const bounded = applyParameter(target, descriptor, descriptor.max + 1000);
  assert.deepEqual(calls.at(-1), [descriptor.section, { [descriptor.key]: bounded }]);
}
for (const preset of PRESETS) {
  const values = parametersFromPreset(preset);
  const serialized = serializeParameters(values);
  assert.deepEqual(deserializeParameters(serialized), values, preset.id);
  assert.equal(serializeParameters(deserializeParameters(serialized)), serialized);
  const copy = deserializeParameters(serialized);
  copy['render.exposure'] = 0;
  assert.notEqual(values['render.exposure'], 0, 'deserialized values never alias the recipe');
}
const valid = parametersFromPreset(PRESETS[0]);
for (const input of [null, [], {}, { ...valid, alien: 1 }, { ...valid, 'render.exposure': NaN }, { ...valid, 'render.exposure': Infinity }, { ...valid, 'render.exposure': -1 }, { ...valid, 'render.exposure': '2' }]) {
  assert.throws(() => serializeParameters(input));
}
for (const json of ['{', 'null', '[]', '{"version":2,"values":{}}', '{"version":1,"values":{}}']) assert.throws(() => deserializeParameters(json));
assert.ok(!PARAMETERS.some((d) => d.key === 'lightSteps'), 'compiled light kernel is not advertised as a live control');
console.log(`[app:parameters] PASS · ${PARAMETERS.length} descriptors, ${PRESETS.length} recipes, bounds, exact round trips, corrupt input and setter routing.`);

const expertLimits = new Map(PARAMETERS.map((descriptor) => [parameterId(descriptor), descriptor]));
const sections = ['combustion', 'flow', 'render'];
const neutral = Object.fromEntries(SIMPLE_CONTROLS.map(({ id }) => [id, 0]));
const patchEntries = (patch) => sections.flatMap((section) => Object.entries(patch[section] ?? {})
  .map(([key, value]) => ({ section, key, value })));
const components = (patch) => patchEntries(patch).flatMap(({ value }) => [value].flat());
for (const preset of PRESETS) {
  const original = createSceneDocument(preset.id);
  assert.deepEqual(simpleControlPositions(original), neutral);
  const allKeys = new Set();
  let combined = original;
  const mixedPositions = { size: 27, liveliness: -18, smoke: 34, color: -56, wind: 61 };
  for (const { id } of SIMPLE_CONTROLS) {
    const patch = (position) => simpleControlPatch(preset.id, id, position);
    const center = patch(0);
    for (const { section, key, value } of patchEntries(center)) {
      const path = `${section}.${key}`;
      assert.ok(!allKeys.has(path), `Commandes indépendantes : ${path}`);
      allKeys.add(path);
      assert.deepEqual(value, preset[section][key] ?? sources[section][key], `${preset.id} / ${path} au centre`);
    }
    const low = components(patch(-SIMPLE_CONTROL_LIMIT));
    const high = components(patch(SIMPLE_CONTROL_LIMIT));
    let previous = low;
    for (let position = -SIMPLE_CONTROL_LIMIT; position <= SIMPLE_CONTROL_LIMIT; position++) {
      const current = patch(position);
      const label = `${preset.id} / ${id} / ${position}`;
      const saved = parseSceneDocument(serializeSceneDocument(sceneWithSimplePatch(original, current)));
      assert.deepEqual(simpleControlPositions(saved), { ...neutral, [id]: position }, label);
      for (const { section, key, value } of patchEntries(current)) {
        const sceneLimit = SCENE_PARAMETER_LIMITS[section][key];
        const expertLimit = expertLimits.get(`${section}.${key}`);
        assert.ok(expertLimit || (section === 'flow' && key === 'wind'));
        for (const component of [value].flat()) {
          assert.ok(Number.isFinite(component) && component >= sceneLimit.min && component <= sceneLimit.max, label);
          if (expertLimit) assert.ok(component >= expertLimit.min && component <= expertLimit.max, label);
        }
      }
      const next = components(current);
      next.forEach((value, index) => {
        assert.ok(high[index] >= low[index] ? value >= previous[index] : value <= previous[index], label);
      });
      previous = next;
      const restored = validateSceneDocument(sceneWithSimplePatch(saved, center));
      assert.deepEqual(simpleControlPositions(restored), neutral, label);
      assert.deepEqual(restored, validateSceneDocument(sceneWithSimplePatch(original, center)), label);
    }
    assert.deepEqual(patch(-999), patch(-SIMPLE_CONTROL_LIMIT));
    assert.deepEqual(patch(999), patch(SIMPLE_CONTROL_LIMIT));
    assert.throws(() => patch(NaN), RangeError);
    combined = sceneWithSimplePatch(combined, patch(mixedPositions[id]));
  }
  combined = validateSceneDocument({ ...combined, render: { ...combined.render, exposure: 4.25 } });
  assert.deepEqual(simpleControlPositions(combined), mixedPositions);
  const customEdits = {
    size: { combustion: { heatRelease: 0.51 } },
    liveliness: { flow: { vorticity: 0 } },
    smoke: { render: { sootExtinction: 60 } },
    color: { render: { kelvinBase: 305 } },
    wind: { flow: { wind: [1, 2, 3] } },
  };
  for (const { id } of SIMPLE_CONTROLS) {
    const custom = validateSceneDocument(sceneWithSimplePatch(combined, customEdits[id]));
    assert.deepEqual(simpleControlPositions(custom), { ...mixedPositions, [id]: null }, preset.id);
    const recovered = validateSceneDocument(sceneWithSimplePatch(custom, simpleControlPatch(preset.id, id, mixedPositions[id])));
    assert.deepEqual(recovered, combined, preset.id);
  }
}
console.log(`[app:simple-controls] PASS · cinq curseurs × 201 positions × ${PRESETS.length} recettes, centre exact, bornes, monotonie, inversion, aller-retour et reprise après retouche.`);

assert.deepEqual(simpleControlPatch('bougie', 'wind', 100).flow.wind, [0.35, 0, 0]);
assert.deepEqual(simpleControlPatch('brasier', 'wind', 100).flow.wind, [0.8, 0, 0]);
assert.deepEqual(simpleControlPatch('bois', 'wind', 100).flow.wind, [4.4, 0, 0]);
// Both ends are announced as symmetric: halving only the negative side must fail (Astra, C78 re-check).
assert.deepEqual(simpleControlPatch('bougie', 'wind', -100).flow.wind, [-0.35, 0, 0]);
assert.deepEqual(simpleControlPatch('brasier', 'wind', -100).flow.wind, [-0.8, 0, 0]);
assert.deepEqual(simpleControlPatch('bois', 'wind', -100).flow.wind, [-4.4, 0, 0]);
assert.equal(simpleControlPatch('fumee', 'smoke', 100).combustion.sootYield, 3);
for (const [preset, id, position, key, expertValue, expertStep] of [
  ['bois', 'size', -50, 'combustion.expansion', 0.9, 0.05],
  ['bougie', 'liveliness', -100, 'flow.vorticity', 0.005, 0.005],
]) {
  const descriptor = expertLimits.get(key);
  const initial = sceneWithSimplePatch(createSceneDocument(preset), simpleControlPatch(preset, id, position));
  const expertEdit = (document, value) => sceneWithParameter(document, descriptor, applyParameter(target, descriptor, value));
  const away = expertEdit(initial, expertValue + expertStep);
  assert.equal(simpleControlPositions(away)[id], null, `${preset}: un cran Expert reste personnalisé`);
  const back = expertEdit(away, expertValue);
  assert.equal(back[descriptor.section][descriptor.key], expertValue);
  assert.equal(simpleControlPositions(back)[id], position, `${preset}: le retour Expert retrouve le curseur simple`);
}

let nextFrame = 0;
const frames = new Map();
const preview = createSimpleControlPreview((tick) => { frames.set(++nextFrame, tick); return nextFrame; }, (frame) => frames.delete(frame));
const patches = [];
const core = { applyOverrides: (patch) => patches.push(patch) };
const custom = sceneWithSimplePatch(createSceneDocument('bois'), { flow: { wind: [0.1, 2, 3], drag: 2 } });
const restore = () => core.applyOverrides(effectiveSimplePatch(custom, 'wind'));
const wind = (value) => simpleControlPatch('bois', 'wind', value);
preview.input(core, 'wind', 1, wind(1), restore);
preview.input(core, 'wind', 2, wind(2), restore);
assert.equal(frames.size, 1);
assert.deepEqual(patches, []);
frames.get(1)(); frames.delete(1);
assert.deepEqual(patches, [wind(2)]);
preview.input(core, 'wind', 3, wind(3), restore);
const stale = frames.get(2);
preview.cancel('wind');
assert.equal(frames.size, 0);
stale();
assert.deepEqual(patches.at(-1), { flow: { wind: [0.1, 2, 3] } });
assert.equal(preview.commit(core, 'wind', 3, wind(3)), false);
preview.input(core, 'wind', 4, wind(4), restore);
assert.equal(preview.commit(core, 'wind', 4, wind(4)), true);
assert.equal(frames.size, 0);
assert.deepEqual(patches.at(-1), wind(4));
preview.input(core, 'wind', 5, wind(5), restore);
const oldRenderer = frames.get(4);
preview.discard();
oldRenderer();
assert.deepEqual(patches, [wind(2), { flow: { wind: [0.1, 2, 3] } }, wind(4)]);
console.log('[app:simple-preview] PASS · dernière entrée par image, annulation exacte et aucune application sur moteur remplacé.');

assert.deepEqual(filterParameters('Combustion', '  elevation ').map((d) => d.key), ['buoyancy']);
assert.deepEqual(filterParameters('Flux', 'RENDU'), PARAMETERS.filter((d) => d.group === 'Rendu'));
assert.deepEqual(filterParameters('Flux', '  '), PARAMETERS.filter((d) => d.group === 'Flux'));
assert.deepEqual(filterParameters('Flux', 'zzz'), []);
for (const preset of PRESETS) {
  const defaults = parametersFromPreset(preset);
  const original = createSceneDocument(preset.id);
  for (const d of PARAMETERS) {
    const other = PARAMETERS.find((entry) => entry.section === d.section && entry.key !== d.key);
    const before = sceneWithParameter(original, other, other.max);
    const edited = sceneWithParameter(before, d, d.min);
    const applied = [];
    const reset = resetSceneParameter({ applyOverrides: (patch) => applied.push(patch) }, edited, d);
    assert.deepEqual(reset, before);
    assert.deepEqual(applied, [{ [d.section]: { [d.key]: defaults[parameterId(d)] } }]);
    assert.equal(parametersFromScene(reset)[parameterId(d)], defaults[parameterId(d)]);
  }
}
console.log('[app:expert] PASS · recherche intergroupes et restauration exacte des 40 réglages pour chaque recette.');

// C249: the air and the fuel offered by the inspector.
for (const preset of PRESETS) {
  const fuels = fuelChoices(preset.id), scene = createSceneDocument(preset.id);
  assert.equal(fuels.length, preset.id === 'brasier' ? 4 : 0, preset.id);
  assert.equal(currentChoice(scene, AIR_CHOICES), 'normal', preset.id);
  if (fuels.length) assert.equal(currentChoice(scene, fuels), 'essence');
  for (const list of [AIR_CHOICES, fuels]) for (const { id, patch } of list) {
    const chosen = sceneWithSimplePatch(scene, patch);
    validateSceneDocument(chosen);
    assert.equal(currentChoice(parseSceneDocument(serializeSceneDocument(chosen)), list), id, `${preset.id} ${id}`);
    const back = sceneWithSimplePatch(chosen, list[0].patch);
    assert.equal(currentChoice(back, list), list[0].id);
  }
}
{
  const scene = createSceneDocument('brasier'), fuels = fuelChoices('brasier');
  const both = sceneWithSimplePatch(sceneWithSimplePatch(scene, fuels[2].patch), AIR_CHOICES[1].patch);
  assert.deepEqual([currentChoice(both, fuels), currentChoice(both, AIR_CHOICES)], ['alcool', 'confine'], 'l’air ne change pas le combustible');
  assert.equal(currentChoice(sceneWithSimplePatch(scene, { flow: { oxygen: 18 } }), AIR_CHOICES), null);
}
console.log('[app:fire-choices] PASS · air et combustible : bornes, aller-retour, retour à la recette, réglage à la main.');
