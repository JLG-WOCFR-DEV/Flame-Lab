// C250: the burning stream, CPU side (no GPU, no DOM).
import assert from 'node:assert/strict';
import test from 'node:test';
import { entryCamera } from '../src/app/entryFraming.ts';
import { hearJet, JetShot, StagedSources, streamStandIn } from '../src/core/fx/jet.ts';
import { follow, HANDHELD, Handheld, SPLASHES } from '../src/core/fx/handheld.ts';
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
  assert.ok(longest > 4.8 && longest < 7, `portée ${longest}`);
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
  const shot = new JetShot(spec);
  for (let time = 0; time < on + off; time += 0.1) { const out = streamStandIn(shot, time, 0.1); assert.ok(out.length >= 1 && out.length < MAX_BRUSHES - 1); }
  assert.equal(streamStandIn(shot, 3, 0.1).filter((b) => b.shape === 'capsule').length, 5);
  shot.hand = hands(); shot.hand.set({ at: [0, 0], trigger: true });
  for (let k = 0; k < 240; k += 1) { shot.hand.set({ at: [Math.sin(k / 20), 0], trigger: true }); assert.ok(streamStandIn(shot, k * STEP, STEP).length < MAX_BRUSHES); }
});

// C251: the weapon in the hands.
const STEP = 1 / 60, half = [grid.worldSize[0] / 2, grid.worldSize[2] / 2];
function hands(aspect = 16 / 9, box = half) { const hand = new Handheld(spec, { half: box }); hand.aspect = aspect; return hand; }
/** Runs the hand and its stream; `play(time)` gives the input. */
function run(hand, seconds, play, each = () => {}) {
  const shot = new JetShot(spec); shot.hand = hand;
  for (let k = 1; k <= seconds * 60; k += 1) { const time = k * STEP; hand.set(play(time)); shot.lay(time, STEP, grid.cellSize); each(shot.state, time); }
  return shot;
}

test('en main : le jet tombe là où l’on pointe, tant que c’est à portée', () => {
  for (const at of [[0, -0.25], [0.15, -0.3], [-0.2, -0.35], [0.1, -0.5]]) {
    const hand = hands(), { landing } = run(hand, 3, () => ({ at, trigger: true })).state, { eye, forward, fov } = hand.view();
    assert.ok(landing, 'il touche le sol');
    // The landing, back in the picture.
    const right = [-forward[2], 0, forward[0]].map((v) => v / Math.hypot(forward[0], forward[2])), up = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
    const to = [landing[0] - eye[0], STREAM_FLOOR - eye[1], landing[1] - eye[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], t = Math.tan(fov * Math.PI / 360), z = dot(to, forward);
    const seen = [dot(to, right) / z / t / hand.aspect, dot(to, up) / z / t];
    assert.ok(Math.hypot(seen[0] - at[0], seen[1] - at[1]) < 0.09, `visé ${at}, touché ${seen}`);
  }
});

test('en main : partout sur l’image, au bureau comme au téléphone, le jet reste dans la boîte', () => {
  for (const tier of ['S', 'M', 'L', 'XL']) {
    const box = createGridSpec(tier, preset.worldHeight, preset.aspect).worldSize;
    for (const aspect of [16 / 9, 0.46]) {
      const hand = hands(aspect, [box[0] / 2, box[2] / 2]); let far = -9, wide = 0;
      for (let x = -1; x <= 1; x += 0.25) for (let y = -1; y <= 1; y += 0.25) {
        const { yaw, pitch } = hand.aimFor([x, y]), tip = hand.nozzle(yaw, pitch, 0), v = [spec.speed * Math.cos(pitch) * Math.cos(yaw), spec.speed * Math.sin(pitch), spec.speed * Math.cos(pitch) * Math.sin(yaw)];
        const { p } = flight(tip, v, flightTime(tip, v, spec.drag), spec.drag);
        assert.ok([yaw, pitch, ...p].every(Number.isFinite)); assert.ok(pitch >= HANDHELD.lowest && pitch <= HANDHELD.highest);
        assert.ok(Math.abs(p[0]) < box[0] / 2 - 0.3 && Math.abs(p[2]) < box[2] / 2 - 0.3, `${tier} ${aspect} [${x}, ${y}] → ${p}`);
        assert.ok(Math.abs(tip[0]) < box[0] / 2 && Math.abs(tip[2]) < box[2] / 2, 'la buse aussi');
        far = Math.max(far, p[0]); wide = Math.max(wide, Math.abs(p[2]));
      }
      if (tier === 'M' && aspect > 1) assert.ok(far > 2 && wide > 1.9, `toute la scène est à portée : ${far}, ${wide}`);
    }
  }
});

test('en main : un balayage de gauche à droite ne coupe pas le jet et ne le détache pas de la buse', () => {
  const hand = hands(); let left = 9, right = -9;
  run(hand, 6, (time) => ({ at: [Math.sin(time * 2.4), -0.1], trigger: true }), (state, time) => {
    const { tip } = hand.pose, first = node(state, 0);
    assert.ok(Math.hypot(...first.p.map((x, k) => x - tip[k])) < 1e-6, `détaché à ${time}`);
    if (time < 1.5) return;
    assert.ok(state.pressure > 0.999); assert.ok(state.landing, `rien au sol à ${time}`); left = Math.min(left, state.landing[1]); right = Math.max(right, state.landing[1]);
    let live = 0;
    for (let i = 1; i < STREAM_NODES; i += 1) { const a = node(state, i - 1), b = node(state, i); if (b.rate <= 0) break; live = i; assert.ok(Math.hypot(...a.p.map((x, k) => x - b.p[k])) < 0.6, `troué à ${time}, nœud ${i}`); }
    assert.ok(live > STREAM_NODES * 0.35);
    for (let i = 0; i < STREAM_NODES; i += 1) { const { p, rate } = node(state, i); if (rate > 0) assert.ok(Math.abs(p[0]) < half[0] && Math.abs(p[2]) < half[1]); }
  });
  assert.ok(right - left > 3, `balaie ${right - left} m`);
});

test('en main : la gâchette, la coupure nette, puis plus rien ; le feu reste où le jet est passé', () => {
  const hand = hands(), shot = run(hand, 2, () => ({ at: [0, 0], trigger: true })); assert.ok(hand.taken && shot.state.pressure === 1);
  const ear = { jets: 0, cuts: 0, pilot: 0 }; let before = 1, time = 2;
  const go = (trigger, seconds, at = [0, 0]) => { for (let k = 0; k < seconds * 60; k += 1) { time += STEP; hand.set({ at, trigger }); shot.lay(time, STEP, grid.cellSize); hearJet(ear, before, shot.state.pressure); before = shot.state.pressure; } };
  go(false, 0.3); assert.equal(shot.state.pressure, 0); assert.deepEqual([ear.jets, ear.cuts], [0, 1]); assert.equal(ear.pilot, 1);
  assert.ok(node(shot.state, 0).rate === 0 && hand.splashes.length > 0, 'la queue du jet finit sa course, le sol brûle encore');
  go(false, 8); assert.equal(shot.state.pressure, 0, 'il ne tire plus de lui-même'); assert.equal(hand.splashes.length, 0);
  go(true, 1); assert.deepEqual([ear.jets, ear.cuts], [1, 1]); assert.ok(node(shot.state, 6).rate > 0);
  go(true, 2.5, [0.8, 0]); assert.ok(hand.splashes.length > 1 && hand.splashes.length <= SPLASHES.most); for (const { level } of hand.splashes) assert.ok(level >= 0 && level <= 1);
});

test('en main : personne ne touche, la lance tire et balaie seule ; rejouée, elle fait pareil', () => {
  const nobody = () => ({ at: null, trigger: false }), aims = [], first = run(hands(), 10, nobody, (state) => aims.push([state.pressure, state.landing?.[1] ?? 0]));
  assert.equal(first.hand.taken, false); assert.ok(aims.some(([p]) => p === 1) && aims.some(([p]) => p === 0), 'par salves');
  const side = aims.map(([, z]) => z); assert.ok(Math.max(...side) > 0.6 && Math.min(...side) < -0.6, 'elle balaie');
  const again = first.hand; again.reset(); assert.deepEqual(run(again, 10, nobody).state.places, first.state.places);
  // Reduced motion: neither sweep nor shake.
  const calm = hands(); calm.still = true; run(calm, 4, nobody); assert.ok(Math.abs(calm.aim.yaw) < 1e-6); assert.deepEqual(calm.view(0).forward, calm.view(0).forward);
});

test('en main : le suiveur arrive sans dépasser, quel que soit le pas', () => {
  const a = { x: 0, v: 0 }, b = { x: 0, v: 0 }; for (let k = 0; k < 60; k += 1) { follow(a, 1, 15, STEP); assert.ok(a.x <= 1); } for (let k = 0; k < 20; k += 1) follow(b, 1, 15, 3 * STEP);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && a.x > 0.99);
});

test('prise et dépose : la caméra est rendue, la pause la libère, une autre recette n’hérite de rien', () => {
  const vector = (x = 0, y = 0, z = 0) => ({ x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; } });
  const camera = { position: vector(1, 2, 3), up: vector(0, 1, 0), fov: 42, aspect: 1.6, updateProjectionMatrix() {}, lookAt() {}, updateMatrixWorld() {} }, controls = { enabled: true, target: vector(4, 5, 6), update() {} };
  const rig = { camera, controls }, staged = new StagedSources(), solver = (simulationTime) => ({ stream: { set() {} }, grid, gasGiven: 1, simulationTime });
  staged.take({ at: null, trigger: false }, getPreset('bois'), half, false, rig); assert.equal(staged.held, null, 'rien à prendre dans une autre recette');
  staged.take({ at: [0, 0], trigger: true }, preset, half, false, rig); assert.ok(staged.held); assert.deepEqual(staged.resting, { position: [1, 2, 3], target: [4, 5, 6], fov: 42 });
  for (let k = 1; k < 60; k += 1) staged.at(preset, solver(k * STEP), null, STEP);
  assert.equal(staged.look(rig, false, 0), true); assert.equal(controls.enabled, false); assert.ok(camera.position.x < spec.nozzle[0]); assert.equal(camera.fov, HANDHELD.fov);
  assert.equal(staged.look(rig, true, 0), false); assert.equal(controls.enabled, true, 'image figée : on tourne autour');
  assert.ok(staged.pressure === 1); staged.at(preset, solver(STEP), null, STEP); assert.equal(staged.held.taken, true, 'l’horloge repart sous le doigt : la lance reste en main');
  staged.held.set({ at: [0, 0], trigger: false }); staged.at(preset, solver(2 * STEP), null, STEP); staged.at(preset, solver(STEP), null, STEP); assert.equal(staged.held.taken, false, 'l’horloge repart, personne n’appuie : la lance aussi');
  staged.leave(rig); assert.deepEqual([camera.position.x, camera.position.y, camera.position.z, camera.fov, controls.target.y, controls.enabled], [1, 2, 3, 42, 5, true]);
  assert.equal(staged.pressure, null); assert.equal(staged.ear.pilot, 0);
});

test('cadrage : au téléphone, derrière l’arme ; ailleurs, la caméra de la recette', () => {
  const area = { width: 1280, height: 800, top: 60, bottom: 690, offset: 0 };
  assert.equal(entryCamera('jet', preset.camera, area), null);
  assert.ok(entryCamera('jet', preset.camera, { ...area, width: 390, height: 844 }).position[0] < spec.nozzle[0]);
});
