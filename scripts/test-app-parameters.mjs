import assert from 'node:assert/strict';
import { PARAMETERS, applyParameter, boundParameter, deserializeParameters, parameterId, parametersFromPreset, serializeParameters } from '../src/app/parameters.ts';
import { DEFAULT_COMBUSTION } from '../src/core/sim/combustion.ts';
import { DEFAULT_FLOW } from '../src/core/sim/FlameSolver.ts';
import { DEFAULT_RENDER } from '../src/core/render/flameShading.ts';
import { PRESETS } from '../src/core/presets.ts';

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
