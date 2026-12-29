// C250: the burning stream, CPU side (no GPU, no DOM).
import assert from 'node:assert/strict';
import test from 'node:test';
import { entryCamera } from '../src/app/entryFraming.ts';
import { JetShot, StagedSources, streamStandIn } from '../src/core/fx/jet.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { MAX_BRUSHES } from '../src/core/sim/emitters.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import {
  STREAM_FLOOR, STREAM_NODES, createStreamState, flight, flightTime, launchVelocity, layStream, splashBrush, streamAt, streamPressure,
} from '../src/core/sim/jetStream.ts';

const preset = getPreset('jet'), spec = preset.stream, grid = createGridSpec('M', preset.worldHeight, preset.aspect);
const [on, off] = spec.shot, lay = (time, cell = grid.cellSize) => layStream(spec, time, cell, createStreamState());
const node = (state, i) => ({ p: [...state.places.slice(i * 4, i * 4 + 3)], radius: state.places[i * 4 + 3], v: [...state.motions.slice(i * 4, i * 4 + 3)], rate: state.motions[i * 4 + 3] });

test('trajectoire : solution exacte de la pesanteur avec freinage', () => {
  // Against small explicit steps, with and without drag.
  for (const drag of [0, 0.35, 2]) {
    const p = [0, 1, 0], v = [9, 2, 0.5]; let steps = 0;
    for (; steps < 60000; steps += 1) { const dt = 1e-5; for (let k = 0; k < 3; k += 1) { const a = -drag * v[k] - (k === 1 ? 9.81 : 0); p[k] += v[k] * dt + a * dt * dt / 2; v[k] += a * dt; } }
    const exact = flight([0, 1, 0], [9, 2, 0.5], steps * 1e-5, drag);
    for (let k = 0; k < 3; k += 1) { assert.ok(Math.abs(exact.p[k] - p[k]) < 1e-3, `${drag} p${k}`); assert.ok(Math.abs(exact.v[k] - v[k]) < 1e-3, `${drag} v${k}`); }
  }
  const v = launchVelocity(spec, 2), t = flightTime(spec.nozzle, v, spec.drag);
  assert.ok(Math.abs(flight(spec.nozzle, v, t, spec.drag).p[1] - STREAM_FLOOR) < 1e-3);
});

test('salve : pression à l’attaque, tenue, coupure, silence, et encore', () => {
  assert.equal(streamPressure(spec, -1), 0); assert.equal(streamPressure(spec, 0), 0);
  assert.equal(streamPressure(spec, 1), 1); assert.equal(streamPressure(spec, on + off - 0.1), 0); assert.equal(streamPressure(spec, on + off + 1), 1);
  const speed = (t) => Math.hypot(...launchVelocity(spec, t));
  assert.ok(speed(0.001) > spec.speed * 0.9, 'les premiers paquets partent à pleine vitesse'); assert.ok(speed(on + 0.3) < spec.speed * 0.4, 'la queue retombe');
});

test('filet : une cloche continue, dans la boîte, qui avance puis se vide', () => {
  const half = grid.worldSize.map((x) => x / 2);
  let longest = 0;
  for (let time = 0; time < 2 * (on + off); time += 0.05) {
    const state = lay(time);
    for (let i = 0; i < STREAM_NODES; i += 1) {
      const { p, radius, v, rate } = node(state, i);
      assert.ok([...p, radius, ...v, rate].every(Number.isFinite)); assert.ok(rate >= 0 && radius >= grid.cellSize * 0.89);
      if (rate <= 0) continue;
      longest = Math.max(longest, p[0] - spec.nozzle[0]);
      assert.ok(Math.abs(p[0]) + radius < half[0] && Math.abs(p[2]) + radius < half[2] && p[1] + radius < grid.worldSize[1], `hors de la boîte à ${time}`);
    }
  }
  assert.ok(longest > 6 && longest < 8, `portée ${longest}`);
  const early = lay(0.3), full = lay(3), empty = lay(on + off - 0.05);
  const live = (state) => Array.from({ length: STREAM_NODES }, (_, i) => node(state, i).rate).filter((rate) => rate > 0).length;
  assert.ok(live(early) > 5 && live(early) < live(full) / 2); assert.ok(live(full) > STREAM_NODES * 0.85); assert.equal(live(empty), 0);
  assert.ok(empty.min[0] > empty.max[0], 'boîte vide : les cases sortent aussitôt');
  const top = Math.max(...Array.from({ length: STREAM_NODES }, (_, i) => node(full, i).p[1])); assert.ok(top > spec.nozzle[1] + 0.1, 'il monte avant de retomber');
  for (let i = 1; i < STREAM_NODES; i += 1) { const a = node(full, i - 1), b = node(full, i); if (b.rate > 0) assert.ok(Math.hypot(...a.p.map((x, k) => x - b.p[k])) < 0.4, 'sans trou'); }
});

test('rejoué : le même instant donne le même filet', () => { assert.deepEqual(lay(7.31), lay(7.31)); });

test('apport à la grille : plein sur l’axe, nul au-delà du bord et dans la boîte vide', () => {
  const state = lay(3), { p, radius, v, rate } = node(state, 12), at = streamAt(state, p);
  assert.ok(at.weight > 0.99); assert.ok(Math.abs(at.rate - rate) < 1e-6 && Math.hypot(...at.velocity.map((x, k) => x - v[k])) < 1e-6);
  assert.equal(streamAt(state, [p[0], p[1] + radius * 1.6, p[2]]).weight, 0); assert.equal(streamAt(state, [p[0], p[1], p[2] + 1]).weight, 0);
  assert.equal(streamAt(lay(on + off - 0.05), p).weight, 0);
  const edge = streamAt(state, [p[0], p[1], p[2] + radius * 0.85]).weight; assert.ok(edge > 0.05 && edge < 0.95);
});

test('au sol : le feu grandit avec le jet et s’éteint après lui, sans jamais bondir', () => {
  assert.equal(splashBrush(spec, 0.2).enabled, false); assert.ok(splashBrush(spec, 3).fuelRate > spec.splash.fuel * 0.95);
  assert.ok(splashBrush(spec, on + off - 0.05).fuelRate < spec.splash.fuel * 0.15);
  let last = splashBrush(spec, 1.5);
  for (let time = 1.5; time < 2 * (on + off); time += 1 / 60) {
    const now = splashBrush(spec, time);
    assert.ok(Math.hypot(now.a[0] - last.a[0], now.a[2] - last.a[2]) < 0.35 && Math.abs(now.fuelRate - last.fuelRate) < spec.splash.fuel * 0.12, `bond à ${time}`); last = now;
  }
});

test('recette : le filet part au solveur, deux sources ordinaires, le gaz suit l’air', () => {
  const sent = [], solver = (gasGiven) => ({ stream: { set: (state, own, time, dt) => sent.push([state.motions[4 * 5 + 3], own, time, dt]) }, grid, gasGiven, simulationTime: 2 });
  assert.equal(new JetShot(spec).brushes(solver(1), 2, 1 / 60).length, 2); new JetShot(spec).brushes(solver(0.5), 2, 1 / 60);
  assert.ok(Math.abs(sent[1][0] / sent[0][0] - 0.5) < 1e-6); assert.equal(sent[0][1], spec);
  const staged = new StagedSources(); assert.equal(staged.pressure, null);
  assert.equal(staged.at(preset, solver(1), null, 1 / 60), staged.at(preset, solver(1), null, 1 / 60), 'une seule fois par instant'); assert.equal(staged.pressure, 1);
  staged.at(getPreset('bois'), solver(1), null, 1 / 60); assert.equal(staged.pressure, null, 'une autre recette oublie le jet');
  for (const other of PRESETS) assert.equal(StagedSources.plays(other, null), ['tornade', 'jet'].includes(other.id));
});

test('Basique : des morceaux du même arc, sans dépasser les places', () => {
  const state = createStreamState();
  for (let time = 0; time < on + off; time += 0.1) { const out = streamStandIn(spec, time, state); assert.ok(out.length >= 1 && out.length < MAX_BRUSHES - 1); }
  assert.equal(streamStandIn(spec, 3, state).filter((b) => b.shape === 'capsule').length, 5);
});

test('cadrage : au téléphone, derrière l’arme ; ailleurs, la caméra de la recette', () => {
  const area = { width: 1280, height: 800, top: 60, bottom: 690, offset: 0 };
  assert.equal(entryCamera('jet', preset.camera, area), null);
  assert.ok(entryCamera('jet', preset.camera, { ...area, width: 390, height: 844 }).position[0] < spec.nozzle[0]);
});
