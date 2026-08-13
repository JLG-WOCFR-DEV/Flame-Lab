#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  formatParameterAriaValue,
  formatParameterValue,
  roundParameterValue,
} from '../src/components/parameterDescriptors.ts';

assert.equal(roundParameterValue(1.2349, 2), 1.23);
assert.equal(roundParameterValue(1.235, 2), 1.24);
assert.equal(formatParameterValue(1.2, { digits: 2 }), '1.20');
assert.equal(formatParameterValue(-3, { digits: 0, unit: '°' }), '-3 °');
assert.equal(formatParameterValue(0.5, { digits: 3, unit: 's' }), '0.500 s');
assert.equal(
  formatParameterAriaValue(0.5, { label: 'Durée fumée', digits: 1, unit: 's' }),
  'Durée fumée : 0.5 s',
);
assert.equal(
  formatParameterAriaValue(2, { label: 'Cycles', digits: 0 }),
  'Cycles : 2',
);
assert.equal(
  formatParameterValue(Number.NaN, { digits: 2 }),
  '0.00',
  'les valeurs non finies ne doivent pas fuiter dans le texte accessible',
);

console.log('[control-formatting:behavior] arrondi, décimales, unités et aria-valuetext vérifiés.');
