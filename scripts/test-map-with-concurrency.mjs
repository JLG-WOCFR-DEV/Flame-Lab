import assert from 'node:assert/strict';
import { mapWithConcurrency } from '../src/utils/mapWithConcurrency.ts';

let active = 0;
let peakActive = 0;
const values = await mapWithConcurrency([0, 1, 2, 3, 4], 2, async (value) => {
  active += 1;
  peakActive = Math.max(peakActive, active);
  await new Promise((resolve) => setTimeout(resolve, (4 - value) * 2));
  active -= 1;
  return value * 10;
});

assert.deepEqual(values, [0, 10, 20, 30, 40]);
assert.equal(peakActive, 2);
assert.deepEqual(await mapWithConcurrency([], 4, async (value) => value), []);
await assert.rejects(
  mapWithConcurrency([1, 2], 2, async (value) => {
    if (value === 2) throw new Error('échec attendu');
    return value;
  }),
  /échec attendu/,
);

console.log('[async-pool:behavior] concurrence bornée, ordre et propagation d’erreur vérifiés.');
