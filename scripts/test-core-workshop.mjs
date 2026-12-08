// Gasoline trail and reactive props: CPU only, bounded, visual (no GPU, no readback).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FuelTrail, TRAIL_BURN_SECONDS, TRAIL_MAX_POINTS, TRAIL_SPREAD_SECONDS, clampToFloor, intensity } from '../src/core/sim/fuelTrail.ts';
import { BIDON_SECONDS, CHAIN_REACH, CLOCHE_SECONDS, LIFT_SECONDS, MAX_BIDONS, ReactiveProps, reactiveLayout } from '../src/core/sim/reactiveProps.ts';

const h = 2, dt = 1 / 60;
const line = (trail, from, to, start = true) => {
  trail.pour([from, 0, 0], h, start);
  return trail.pour([to, 0, 0], h, false);
};

test('pouring fills gaps, opens strokes and stays bounded', () => {
  const trail = new FuelTrail();
  assert.equal(trail.pour([0, 0, 0], h, true), true);
  assert.equal(trail.pour([0.001, 0, 0], h, false), false, 'trop près du dernier point');
  trail.pour([0.56, 0, 0], h, false);
  assert.ok(trail.points.length >= 9, 'un glissé rapide comble le trou');
  assert.ok(trail.points.every(p => p.stroke === trail.points[0].stroke));
  trail.end();
  trail.pour([1, 0, 1], h, false);
  assert.notEqual(trail.points.at(-1).stroke, trail.points[0].stroke, 'nouveau trait après relâchement');
  assert.equal(trail.pour([NaN, 0, 0], h, true), false);
  for (let i = 0; i < 400; i += 1) trail.pour([i * 0.06, 0, 2], h, false);
  assert.equal(trail.points.length, TRAIL_MAX_POINTS);
  trail.clear();
  assert.equal(trail.points.length, 0);
});

test('the front runs along its stroke, skips a distant one, then burns out', () => {
  const trail = new FuelTrail();
  line(trail, 0, 1);
  trail.end();
  line(trail, 0, 1, true);
  for (const p of trail.points.slice(trail.points.findIndex(q => q.stroke !== trail.points[0].stroke))) p.z = 0.4; // second stroke apart
  const first = trail.points.filter(p => p.stroke === trail.points[0].stroke).length;
  const sources = [{ point: [0, 0, -0.01], radius: 0.01 }];
  trail.update(dt, sources, h, 6);
  assert.equal(trail.points[0].state, 1, 'allumée par la source');
  let t = 0;
  while (trail.points[first - 1].state === 0 && t < 5) { trail.update(dt, [], h, 6); t += dt; }
  assert.ok(t > (first - 2) * TRAIL_SPREAD_SECONDS * 0.9 && t < first * (TRAIL_SPREAD_SECONDS + 2 * dt), `front en ${t.toFixed(2)} s`);
  assert.ok(trail.points.slice(first).every(p => p.state === 0), 'le second trait reste mouillé');
  for (let i = 0; i < (TRAIL_BURN_SECONDS + 1) / dt; i += 1) trail.update(dt, [], h, 6);
  assert.ok(trail.points.slice(0, first).every(p => p.state === 2), 'tout le trait finit consumé');
});

test('the fire crosses to a stroke that touches the burning one', () => {
  const trail = new FuelTrail();
  line(trail, 0, 1);
  trail.end();
  trail.pour([0.5, 0, -0.5], h, true);
  trail.pour([0.5, 0, 0.5], h, false); // crosses the first at x = 0.5
  trail.end();
  trail.pour([2, 0, 2], h, true);
  trail.pour([2.4, 0, 2], h, false); // far away
  trail.update(dt, [{ point: [0, 0, 0], radius: 0.01 }], h, 6);
  for (let i = 0; i < 3 / dt; i += 1) trail.update(dt, [], h, 6);
  const strokes = [...new Set(trail.points.map(p => p.stroke))];
  const lit = s => trail.points.filter(p => p.stroke === s).every(p => p.state !== 0);
  assert.ok(lit(strokes[0]) && lit(strokes[1]), 'la croix brûle entièrement');
  assert.ok(!lit(strokes[2]), 'le trait éloigné reste mouillé');
});

test('brushes are bounded capsules on the floor, finite, at most room', () => {
  const trail = new FuelTrail();
  for (let s = 0; s < 6; s += 1) { line(trail, 0, 0.5, true); trail.end(); }
  for (const p of trail.points) { p.state = 1; p.burn = 0.5; }
  for (const room of [0, 1, 3, 8]) {
    const brushes = trail.update(dt, [], h, room);
    assert.ok(brushes.length <= room, `room ${room}`);
    for (const b of brushes) {
      assert.equal(b.shape, 'capsule');
      assert.ok([...b.a, ...b.b, b.radius, b.fuelRate, b.heat].every(Number.isFinite));
      assert.ok(b.a[1] < h * 0.05 && b.fuelRate > 0);
    }
  }
  assert.equal(intensity(0), 0);
  assert.equal(intensity(TRAIL_BURN_SECONDS), 0);
  assert.equal(intensity(1), 1);
});

test('canisters heat by the fire, faster on burning gasoline, then burst once', () => {
  const props = new ReactiveProps();
  props.set('bidon', true, 0, [0, 0, 0], h);
  assert.equal(props.state.bidons.length, 1);
  let t = 0, event = null;
  while (!event && t < 20) { event = props.update(dt, 1, [0, 0, 0], h, 4).event; t += dt; }
  assert.equal(event?.kind, 'explosion');
  assert.ok(Math.abs(t - BIDON_SECONDS) < 0.1, `éclate en ${t.toFixed(2)} s`);
  assert.equal(props.state.bidons.length, 0, 'le bidon éclaté disparaît');
  assert.equal(props.update(dt, 1, [0, 0, 0], h, 4).event, null, 'un seul éclatement');
  const boosted = new ReactiveProps();
  boosted.set('bidon', true, 0, [0, 0, 0], h);
  t = 0; event = null;
  while (!event && t < 20) { event = boosted.update(dt, 1, [0, 0, 0], h, 4, () => 1).event; t += dt; }
  assert.ok(t < BIDON_SECONDS * 0.6, 'l’essence en feu au pied accélère');
  const cold = new ReactiveProps();
  cold.set('bidon', true, 0, [0, 0, 0], h);
  for (let i = 0; i < 600; i += 1) cold.update(dt, 0, [0, 0, 0], h, 4);
  assert.equal(cold.state.bidons[0].heat, 0, 'sans feu il ne chauffe pas');
  const far = new ReactiveProps();
  assert.ok(far.placeBidon([h * 0.9, 0, 0], h));
  for (let i = 0; i < 600; i += 1) far.update(dt, 1, [0, 0, 0], h, 4);
  assert.equal(far.state.bidons[0].heat, 0, 'loin du feu il reste froid');
});

test('three canisters at most, placed apart, and a burst sets off its neighbours', () => {
  const props = new ReactiveProps();
  for (let n = 0; n < 5; n += 1) props.set('bidon', true, 0, [0, 0, 0], h);
  assert.equal(props.state.bidons.length, MAX_BIDONS);
  assert.equal(props.placeBidon([0, 0, 0], h), false, 'plein');
  props.set('bidon', false);
  assert.equal(props.state.bidons.length, 0);
  assert.ok(props.placeBidon([h * 0.2, 0, 0], h));
  assert.equal(props.placeBidon([h * 0.21, 0, 0], h), false, 'trop près');
  assert.ok(props.placeBidon([h * 0.5, 0, 0], h)); // out of the fire's reach, within chain reach
  assert.ok(props.placeBidon([h * 2, 0, 0], h)); // out of both
  const events = [];
  for (let i = 0; i < 10 / dt; i += 1) { const e = props.update(dt, 1, [0, 0, 0], h, 4).event; if (e) events.push(e); }
  assert.equal(events.length, 2, 'le premier puis son voisin');
  assert.ok(events[1].point[0] > events[0].point[0]);
  assert.equal(props.state.bidons.length, 1, 'le bidon éloigné tient');
  assert.ok(CHAIN_REACH * h > h * 0.3);
});

test('the bell smothers with one quench brush and flares back when lifted', () => {
  const props = new ReactiveProps();
  props.set('cloche', true);
  let out;
  for (let i = 0; i < (CLOCHE_SECONDS + 1) / dt; i += 1) out = props.update(dt, 1, [0, 0, 0], h, 2);
  assert.equal(props.state.smother, 1);
  assert.equal(out.brushes.length, 1);
  assert.equal(out.brushes[0].kind, 'quench');
  assert.equal(props.update(dt, 1, [0, 0, 0], h, 0).brushes.length, 0, 'sans place, pas de brosse');
  const event = props.set('cloche', false);
  assert.equal(event?.kind, 'backdraft');
  assert.ok(event.power > 0.5 && event.power <= 1);
  for (let i = 0; i < (LIFT_SECONDS + 0.1) / dt; i += 1) props.update(dt, 1, [0, 0, 0], h, 2);
  assert.equal(props.state.cloche, 'absent');
  // A bell lifted at once holds no gas: no flare.
  props.set('cloche', true);
  props.update(dt, 1, [0, 0, 0], h, 2);
  assert.equal(props.set('cloche', false), null);
});

test('the plate glows toward yellow in the fire and cools down; layout scales with h', () => {
  const props = new ReactiveProps();
  props.set('plaque', true);
  for (let i = 0; i < 30 / dt; i += 1) props.update(dt, 1, [0, 0, 0], h, 2);
  assert.ok(props.state.plateHeat > 0.95);
  for (let i = 0; i < 10 / dt; i += 1) props.update(dt, 0, [0, 0, 0], h, 2);
  assert.ok(props.state.plateHeat < 0.7 && props.state.plateHeat > 0.3, 'refroidit lentement');
  props.clear();
  assert.equal(props.state.plaque, 'absent');
  const a = reactiveLayout([0, 0, 0], 1), b = reactiveLayout([0, 0, 0], 2);
  assert.equal(b.clocheRadius, 2 * a.clocheRadius);
  assert.equal(b.plaque[0], 2 * a.plaque[0]);
});

test('a near miss lands just inside the floor; a far one is refused', () => {
  // Floor of the Bois recipe: 0.9 m × 0.9 m centred on the origin.
  assert.deepEqual(clampToFloor(0.1, -0.2, -0.45, -0.45, 0.9, 0.9), [0.1, 0, -0.2]);
  const [x, y, z] = clampToFloor(0.55, -0.6, -0.45, -0.45, 0.9, 0.9);
  assert.equal(y, 0);
  assert.ok(Math.abs(x - (0.45 - 0.018)) < 1e-9 && Math.abs(z - (-0.45 + 0.018)) < 1e-9);
  assert.equal(clampToFloor(0.7, 0, -0.45, -0.45, 0.9, 0.9), null);
  assert.equal(clampToFloor(0, -0.64, -0.45, -0.45, 0.9, 0.9), null);
});
