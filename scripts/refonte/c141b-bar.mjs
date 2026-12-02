import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { conductBarCell, stepMetalHeat } from '../../src/core/render/heatedMetal.ts';

const dt = 1 / 60;
const targets = Array.from({ length: 24 }, (_, i) => Math.max(0, 1 - i / 9));
let temperatures = targets.map(() => 0);
for (let tick = 0; tick < 90; tick++) {
  temperatures = temperatures.map((value, i) => {
    const previous = conductBarCell(temperatures[Math.max(0, i - 1)], value,
      temperatures[Math.min(23, i + 1)], dt);
    const target = targets[i];
    return target > previous ? stepMetalHeat(previous, target, dt)
      : previous + (target - previous) * -Math.expm1(-dt / 16);
  });
}
const file = new URL('../../crates/flame-core/tests/fixtures/c141b-bar.json', import.meta.url);
const bytes = JSON.stringify({ dt, ticks: 90, targets, temperatures }) + '\n';
if (process.argv.includes('--check')) assert.equal(readFileSync(file, 'utf8'), bytes);
else writeFileSync(file, bytes);
