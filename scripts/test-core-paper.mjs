/** F01 trial: burning sheets, CPU model (no GPU). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPreset } from '../src/core/presets.ts';
import { requestedPaper } from '../src/core/engine/select.ts';
import { MAX_FLAKES, MAX_PAPER_FUEL_RATE, MAX_SHEETS, PaperFire, heatAt } from '../src/core/sim/paperBurn.ts';

const DT = 1 / 60, bois = getPreset('bois');
const thrown = (center = [0, 0, 0]) => { const fire = new PaperFire(); assert.equal(fire.throw(center, 0.67, bois.solids), true); return fire; };
const run = (fire, seconds, { activity = 1, room = 4, each } = {}) => {
  for (let i = 0; i < Math.round(seconds / DT); i += 1) { const brushes = fire.update(DT, bois.brushes, activity, room); each?.(brushes, i * DT); }
};

test('only ?papier=on asks for the trial', () => {
  assert.equal(requestedPaper('?papier=on'), 'on');
  for (const search of ['', '?papier', '?papier=off', '?papier=1']) assert.equal(requestedPaper(search), null);
});

test('a sheet on the logs browns by patches, catches, then leaves ash that crumbles away', () => {
  const fire = thrown(), sheet = fire.sheets[0];
  let firstFlame = -1, spread = 0;
  run(fire, 2.2, { each: (b, t) => { if (b.length && firstFlame < 0) firstFlame = t; } });
  const scorch = [...sheet.scorch].sort((a, b) => a - b);
  spread = scorch[Math.floor(scorch.length * 0.9)] - scorch[Math.floor(scorch.length * 0.1)];
  assert.ok(spread > 0.3, `patches: ${spread}`);
  run(fire, 9, { each: (b, t) => { if (b.length && firstFlame < 0) firstFlame = 2.2 + t; } });
  assert.ok(firstFlame > 2 && firstFlame < 4.5, `first flame: ${firstFlame}`);
  assert.ok(sheet.burnt > 0.99 && sheet.ashAge > 0);
  assert.equal(fire.sheets.length, 1, 'the ash keeps the sheet');
  // Burnt out: no fuel is emitted ever again.
  run(fire, 20, { each: (b) => assert.equal(b.length, 0) });
  assert.equal(fire.sheets.length, 0); assert.equal(fire.flakes.length, 0);
});

test('a sheet away from the heat, or on a cold hearth, never burns', () => {
  const far = thrown([1.2, 0, 1.2]); run(far, 60, { each: (b) => assert.equal(b.length, 0) });
  assert.ok(Math.max(...far.sheets[0].scorch) < 0.02);
  const cold = thrown(); run(cold, 60, { activity: 0, each: (b) => assert.equal(b.length, 0) });
  assert.equal(Math.max(...cold.sheets[0].scorch), 0);
  assert.equal(heatAt([0, 0.3, 0], bois.brushes, 0), 0);
});

test('three sheets at most; brushes and flakes stay bounded and finite', () => {
  const fire = thrown();
  assert.equal(fire.throw([0, 0, 0], 0.67, bois.solids), true);
  assert.equal(fire.throw([0, 0, 0], 0.67, bois.solids), true);
  assert.equal(fire.throw([0, 0, 0], 0.67, bois.solids), false);
  assert.equal(fire.sheets.length, MAX_SHEETS);
  assert.equal(new PaperFire().throw([NaN, 0, 0], 0, bois.solids), false);
  for (const room of [4, 1, 0]) run(fire, 2.4, { room, each: (b) => {
    assert.ok(b.length <= room && fire.flakes.length <= MAX_FLAKES);
    for (const x of b) assert.ok([...x.a, ...x.b, x.fuelRate, x.radius].every(Number.isFinite) && x.fuelRate >= 0 && x.fuelRate <= MAX_PAPER_FUEL_RATE);
  } });
  for (const sheet of fire.sheets) for (const u of [0, 0.3, 1]) for (const v of [0, 0.5, 1]) {
    const p = sheet.position(u, v);
    assert.ok(p.every(Number.isFinite) && p[1] >= 0.004);
  }
});

test('pause, reset and determinism: a zero step changes nothing, a clear leaves nothing, two runs agree', () => {
  const a = thrown(), b = thrown();
  run(a, 4.2); run(b, 4.2);
  assert.deepEqual(a.sheets[0].pixels, b.sheets[0].pixels); assert.deepEqual(a.flakes, b.flakes);
  const { version, age } = a.sheets[0];
  assert.deepEqual(a.update(0, bois.brushes, 1, 4), []);
  assert.equal(a.sheets[0].version, version); assert.equal(a.sheets[0].age, age);
  a.clear();
  assert.equal(a.sheets.length + a.flakes.length, 0);
  assert.deepEqual(a.update(DT, bois.brushes, 1, 4), []);
  assert.equal(a.throw([0, 0, 0], 0.67, bois.solids), true);
  run(a, 4.2);
  assert.deepEqual(a.sheets[0].pixels, b.sheets[0].pixels, 'same sheet after a reset');
});
