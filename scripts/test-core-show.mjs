// C62–C63: show scores and player, CPU only. All effects are visual.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRESETS, getPreset } from '../src/core/presets.ts';
import { TSL_ONLY_PRESETS, assertWasmRecipe, EngineRecipeError } from '../src/core/engine/select.ts';
import { GRID_TIERS, createGridSpec } from '../src/core/sim/gridSpec.ts';
import { MAX_BRUSHES } from '../src/core/sim/emitters.ts';
import { FESTIVAL_LANCE, FESTIVAL_SCORE } from '../src/core/show/festival.ts';
import {
  PLANE_AXES, SHOW_LEADS, SHOW_LIMITS, SHOW_SCORE_VERSION, cueLead, cueSteps, scoreSteps, showDomain, validateScore,
} from '../src/core/show/score.ts';
import { bolasSpin, bolasTurns, createShowSession, lanceAngle } from '../src/core/show/session.ts';

const dt = 1 / 60;
const domain = { min: [-2, 0, -1], max: [2, 3, 1] };
const flame = (patch = {}) => ({
  effect: 'flame', voice: 'a', beat: 0, beats: 1, at: [0, 0.1, 0], radius: 0.1, softness: 0.02, fuelRate: 10, heat: 1,
  attack: 0, release: 0, ...patch,
});
// Played as written: lead tests opt in explicitly.
const score = (patch = {}) => ({
  version: SHOW_SCORE_VERSION, bpm: 120, beatsPerBar: 4, beats: 8, lead: false,
  tableaux: [{ id: 'un', label: 'Un', beat: 0 }], cues: [flame()], ...patch,
});
const check = (value, room = MAX_BRUSHES) => validateScore(value, domain, room, dt);
const snapshot = (brushes) => JSON.stringify(brushes);

test('a valid score passes and steps are whole', () => {
  assert.doesNotThrow(() => check(score()));
  assert.deepEqual(cueSteps(flame({ beat: 1, beats: 2, release: 0.5 }), 120, dt), { start: 30, holdEnd: 90, stop: 120 });
  assert.equal(scoreSteps(score(), dt), 240);
});

test('invalid scores are refused in French', () => {
  const bad = [
    [null, /objet/],
    [score({ version: 2 }), /version 2 inconnue/],
    [score({ version: undefined }), /version/],
    [score({ bpm: Number.NaN }), /tempo doit/],
    [score({ bpm: SHOW_LIMITS.minBpm - 1 }), /tempo hors/],
    [score({ bpm: SHOW_LIMITS.maxBpm + 1 }), /tempo hors/],
    [score({ beatsPerBar: 0 }), /mesure/],
    [score({ beats: Number.POSITIVE_INFINITY }), /longueur/],
    [score({ beats: 0 }), /longueur/],
    [score({ bpm: 40, beats: 201 }), /plus de 300 s/],
    [score({ tableaux: [] }), /aucun tableau/],
    [score({ tableaux: [{ id: 'un', label: 'Un', beat: 1 }] }), /ordre/],
    [score({ tableaux: [{ id: 'un', label: 'Un', beat: 0 }, { id: 'un', label: 'Bis', beat: 1 }] }), /double/],
    [score({ tableaux: [{ id: 'un', label: 'Un', beat: 0 }, { id: 'deux', label: 'Deux', beat: 9 }] }), /après la partition/],
    [score({ cues: [] }), /aucun repère/],
    [score({ cues: Array.from({ length: SHOW_LIMITS.maxCues + 1 }, (_, i) => flame({ voice: `v${i}` })) }), /plus de 256/],
    [score({ cues: [flame({ voice: '' })] }), /sans voix/],
    [score({ cues: [flame({ effect: 'laser' })] }), /effet inconnu/],
    [score({ cues: [flame({ at: [0, 0.1] })] }), /trois composantes/],
    [score({ cues: [flame({ at: [0, Number.NaN, 0] })] }), /nombre fini/],
    [score({ cues: [flame({ at: [3, 0.1, 0] })] }), /sort du domaine/],
    [score({ cues: [flame({ at: [0, -0.1, 0] })] }), /sort du domaine/],
    [score({ cues: [flame({ radius: 0 })] }), /rayon/],
    [score({ cues: [flame({ fuelRate: -1 })] }), /débit/],
    [score({ cues: [flame({ flicker: 2 })] }), /scintillement/],
    [score({ cues: [flame({ attack: 6 })] }), /attaque/],
    [score({ cues: [flame({ beats: 0 })] }), /durée/],
    [score({ cues: [flame({ beat: 7.5, beats: 1 })] }), /finit après/],
    [score({ cues: [flame({ beat: 7, beats: 1, release: 0.5 })] }), /relâche après/],
    [score({ cues: [{ ...flame(), effect: 'gust', direction: [0, 0, 0], strength: 1 }] }), /direction nulle/],
    [score({ cues: [{ ...flame(), effect: 'cut', halfExtents: [1, 0, 1], strength: 1 }] }), /demi-taille/],
    [score({ cues: [flame(), flame({ beat: 0.5 })] }), /deux repères à la fois/],
  ];
  for (const [value, pattern] of bad) assert.throws(() => check(value), (error) => error instanceof RangeError && pattern.test(error.message), String(pattern));
});

test('polyphony is checked before playing, with the release included', () => {
  const voices = (count, patch = {}) => Array.from({ length: count }, (_, i) => flame({ voice: `v${i}`, ...patch }));
  assert.doesNotThrow(() => check(score({ cues: voices(MAX_BRUSHES) })));
  assert.throws(() => check(score({ cues: voices(MAX_BRUSHES + 1) })), /9 brosses en même temps pour 8 places/);
  assert.throws(() => check(score({ cues: voices(3) }), 2), /3 brosses en même temps pour 2 places/);
  assert.doesNotThrow(() => check(score({ cues: [flame(), flame({ voice: 'b', beat: 1 })] }), 1), 'a cue ending on a step frees its slot');
  assert.throws(() => check(score({ cues: [flame({ release: 0.2 }), flame({ voice: 'b', beat: 1 })] }), 1), /2 brosses/);
});

test('the same step gives the same brushes, in any order', () => {
  const session = () => createShowSession(FESTIVAL_SCORE, showDomain(createGridSpec('M', 3, [2, 1.5, 1.25]).worldSize), MAX_BRUSHES, dt);
  const a = session(), b = session();
  const forward = Array.from({ length: a.totalSteps + 3 }, (_, step) => snapshot(a.sample(step)));
  for (let step = forward.length - 1; step >= 0; step -= 1) assert.equal(snapshot(b.sample(step)), forward[step], `pas ${step}`);
  for (const step of [0, 299, 1, 512]) assert.equal(snapshot(a.sample(step)), forward[step]);
  assert.throws(() => a.sample(-1), /entier/);
  assert.throws(() => a.sample(1.5), /entier/);
});

test('envelopes ramp, hold and fall without an empty first step', () => {
  const session = createShowSession(score({ cues: [flame({ beat: 1, beats: 1, attack: 0.1, release: 0.1 })] }), domain, MAX_BRUSHES, dt);
  assert.equal(session.sample(29).length, 0);
  assert.ok(Math.abs(session.sample(30)[0].fuelRate - 10 / 6) < 1e-9, 'first step already emits');
  assert.equal(session.sample(35)[0].fuelRate, 10);
  assert.equal(session.sample(59)[0].fuelRate, 10);
  assert.equal(session.sample(60)[0].fuelRate, 10);
  assert.ok(session.sample(65)[0].fuelRate < 2);
  assert.equal(session.sample(66).length, 0);
});

test('a cue released during its attack never jumps', () => {
  const session = createShowSession(score({ cues: [flame({ beats: 0.1, attack: 1, release: 0.1 })] }), domain, MAX_BRUSHES, dt);
  let last = 0;
  for (let step = 0; step < 9; step += 1) {
    const [brush] = session.sample(step);
    assert.ok(Math.abs(brush.fuelRate - last) <= 10 / 6, `pas ${step}`);
    last = brush.fuelRate;
  }
});

test('gust and cut map to force and quench, with the source data untouched', () => {
  const cues = [
    { ...flame({ voice: 'g' }), effect: 'gust', direction: [1, 0, 0], strength: 4 },
    { ...flame({ voice: 'c' }), effect: 'cut', halfExtents: [1, 1, 1], strength: 9 },
  ];
  const before = JSON.stringify(cues);
  const [gust, cut] = createShowSession(score({ cues }), domain, MAX_BRUSHES, dt).sample(1);
  assert.deepEqual([gust.kind, gust.shape, gust.strength, gust.fuelRate], ['force', 'sphere', 4, 0]);
  assert.deepEqual([cut.kind, cut.shape, cut.strength, cut.b], ['quench', 'box', 9, [1, 1, 1]]);
  assert.equal(JSON.stringify(cues), before);
});

test('no new brush reference from one step to the next', () => {
  const session = createShowSession(score({ cues: [flame({ beats: 4 }), flame({ voice: 'b', beats: 4 })] }), domain, MAX_BRUSHES, dt);
  const list = session.sample(10);
  const refs = [...list];
  for (let step = 11; step < 40; step += 1) {
    assert.equal(session.sample(step), list);
    assert.ok(list.every((brush, index) => brush === refs[index]));
  }
});

test('locate gives beat, tableau and end', () => {
  const session = createShowSession(score({ tableaux: [{ id: 'un', label: 'Un', beat: 0 }, { id: 'deux', label: 'Deux', beat: 4 }] }), domain, MAX_BRUSHES, dt);
  const position = { step: 0, beat: 0, tableau: '', ended: false };
  assert.equal(session.locate(0, position).tableau, 'un');
  assert.equal(session.locate(119, position).tableau, 'un');
  assert.equal(session.locate(120, position).tableau, 'deux');
  assert.equal(position.beat, 4);
  assert.equal(position.ended, false);
  assert.equal(session.locate(240, position).ended, true);
  assert.deepEqual(session.sample(240), []);
});

test('the festival score fits every tier and ends in silence', () => {
  const preset = getPreset('festival');
  assert.equal(preset.show, FESTIVAL_SCORE);
  assert.equal(preset.brushes.length, 0);
  for (const tier of GRID_TIERS) {
    const grid = createGridSpec(tier, preset.worldHeight, preset.aspect);
    const session = createShowSession(preset.show, showDomain(grid.worldSize), MAX_BRUSHES - preset.brushes.length, dt);
    const seen = new Set();
    let most = 0;
    for (let step = 0; step < session.totalSteps; step += 1) {
      const brushes = session.sample(step);
      most = Math.max(most, brushes.length);
      for (const brush of brushes) {
        seen.add(brush.kind);
        for (const value of [brush.radius, brush.softness, brush.fuelRate, brush.heat, brush.strength, ...brush.a, ...brush.b]) assert.ok(Number.isFinite(value));
      }
    }
    assert.ok(most <= MAX_BRUSHES, tier);
    assert.deepEqual([...seen].sort(), ['force', 'fuel', 'quench']);
    assert.deepEqual(preset.show.tableaux.map((tableau) => tableau.id), ['ouverture', 'bolas', 'lances']);
    const domainBox = showDomain(grid.worldSize);
    for (let step = 0; step < session.totalSteps; step += 1) {
      for (const brush of session.sample(step)) {
        if (brush.kind !== 'fuel') continue;
        for (const point of brush.shape === 'capsule' ? [brush.a, brush.b] : [brush.a]) {
          for (let axis = 0; axis < 3; axis += 1) assert.ok(point[axis] >= domainBox.min[axis] && point[axis] <= domainBox.max[axis], `${tier} pas ${step}`);
        }
      }
    }
    assert.deepEqual(session.sample(session.totalSteps), []);
  }
});

test('flames light up one by one, each commanded its lead before the beat', () => {
  const session = createShowSession(FESTIVAL_SCORE, showDomain(createGridSpec('M', 3, [2, 1.5, 1.25]).worldSize), MAX_BRUSHES, dt);
  const flames = FESTIVAL_SCORE.cues.filter((cue) => cue.effect === 'flame');
  assert.equal(flames.length, 6);
  flames.forEach((cue, index) => {
    const { start } = cueSteps(cue, FESTIVAL_SCORE.bpm, dt, SHOW_LEADS.flame);
    assert.equal(start, Math.round(cue.beat * 60 / FESTIVAL_SCORE.bpm / dt) - Math.round(SHOW_LEADS.flame.rise / dt));
    const fuel = (step) => session.sample(step).filter((brush) => brush.kind === 'fuel').length;
    assert.equal(fuel(start), index + 1);
    if (start > 0) assert.equal(fuel(start - 1), index);
  });
});

// --- C63: bolas, lances and leads ------------------------------------------------

const bolasCue = (patch = {}) => ({
  effect: 'bolas', voice: 'b', beat: 0, beats: 4, at: [0, 1.5, 0], plane: 'xy', reach: 0.5, radius: 0.07, softness: 0.04,
  fuelRate: 20, heat: 0.9, turns: 2, attack: 0, release: 0, ...patch,
});
const lanceCue = (patch = {}) => ({
  effect: 'lance', voice: 'l', beat: 0, beats: 4, at: [0, 0.1, 0], direction: [0, 1, 0], length: 0.13, radius: 0.085,
  softness: 0.04, fuelRate: 24, heat: 0.9, speed: 5, velocityResponse: 40, attack: 0, release: 0, ...patch,
});
const close = (actual, expected, label, tolerance = 1e-9) => {
  for (let axis = 0; axis < 3; axis += 1) assert.ok(Math.abs(actual[axis] - expected[axis]) <= tolerance, `${label} : ${actual} ≠ ${expected}`);
};

test('bolas heads follow the closed form, worked by hand', () => {
  const session = createShowSession(score({ cues: [bolasCue({ phase: 0.25 })] }), domain, MAX_BRUSHES, dt);
  // Step 0: a quarter turn, head a straight above the hub, head b below.
  let [a, b] = session.sample(0);
  close(a.b, [0, 2, 0], 'tête a au pas 0');
  close(b.b, [0, 1, 0], 'tête b au pas 0');
  close(a.a, a.b, 'capsule nulle au départ');
  // Step 15 at 2 turns/s: half a turn more, the heads have swapped.
  [a, b] = session.sample(15);
  close(a.b, [0, 1, 0], 'tête a au pas 15');
  close(b.b, [0, 2, 0], 'tête b au pas 15');
  // Tangent target velocity: zero without `follow`; with it, a share of 2π·2·0.5 m/s.
  assert.equal(a.speed, 0);
  const [moving] = createShowSession(score({ cues: [bolasCue({ follow: 0.5 })] }), domain, MAX_BRUSHES, dt).sample(0);
  assert.ok(Math.abs(moving.speed - 0.5 * 2 * Math.PI * 2 * 0.5) < 1e-9);
  close(moving.direction, [0, 1, 0], 'tangente à angle nul');
  assert.equal(PLANE_AXES.xz[1][2], 1);
});

test('a swept head is a capsule from its previous position, continuous step to step', () => {
  const session = createShowSession(score({ cues: [bolasCue({ turns: 3 })] }), domain, MAX_BRUSHES, dt);
  let previous = session.sample(0).map((brush) => [...brush.b]);
  for (let step = 1; step < 200; step += 1) {
    const heads = session.sample(step);
    heads.forEach((brush, index) => {
      assert.equal(brush.shape, 'capsule');
      close(brush.a, previous[index], `pas ${step}, tête ${index}`, 1e-12);
      const radius = Math.hypot(brush.b[0], brush.b[1] - 1.5, brush.b[2]);
      assert.ok(Math.abs(radius - 0.5) < 1e-12, 'tête sur le cercle');
    });
    previous = heads.map((brush) => [...brush.b]);
  }
  const [sphere] = createShowSession(score({ cues: [bolasCue({ swept: false })] }), domain, MAX_BRUSHES, dt).sample(7);
  assert.equal(sphere.shape, 'sphere');
  close(sphere.a, sphere.b, 'sphère sans balayage');
});

test('bolas spin ramps over the held part, angle continuous at the end of the hold', () => {
  const cue = bolasCue({ turns: 1, turnsEnd: 3, phase: 0.1 });
  const hold = 2;
  assert.equal(bolasSpin(cue, 0, hold), 1);
  assert.equal(bolasSpin(cue, 1, hold), 2);
  assert.equal(bolasSpin(cue, 5, hold), 3);
  assert.ok(Math.abs(bolasTurns(cue, hold, hold) - (0.1 + 4)) < 1e-12);
  assert.ok(Math.abs(bolasTurns(cue, hold + 1e-9, hold) - bolasTurns(cue, hold, hold)) < 1e-8);
  // Derivative of the angle is the spin.
  for (const t of [0.3, 1.1, 1.9, 2.5]) {
    const slope = (bolasTurns(cue, t + 1e-6, hold) - bolasTurns(cue, t - 1e-6, hold)) / 2e-6;
    assert.ok(Math.abs(slope - bolasSpin(cue, t, hold)) < 1e-5, `t = ${t}`);
  }
});

test('lance aim sweeps about the camera axis, nozzle of fixed length', () => {
  const cue = lanceCue({ sweep: 30, sweepBeats: 2 });
  assert.ok(Math.abs(lanceAngle(cue, 0.25, 0.5) - Math.PI / 6) < 1e-12, 'quart de cycle : plein balayage');
  const session = createShowSession(score({ cues: [cue] }), domain, MAX_BRUSHES, dt);
  const [jet] = session.sample(15);
  assert.deepEqual([jet.kind, jet.shape], ['fuel', 'capsule']);
  close(jet.direction, [-Math.sin(Math.PI / 6), Math.cos(Math.PI / 6), 0], 'visée à 30°', 1e-12);
  close(jet.a, [0, 0.1, 0], 'buse fixe');
  close(jet.b, [jet.a[0] + 0.13 * jet.direction[0], jet.a[1] + 0.13 * jet.direction[1], 0], 'longueur', 1e-12);
  const lance = getPreset('lance').brushes[0];
  for (const key of ['radius', 'softness', 'fuelRate', 'heat', 'speed', 'velocityResponse', 'flicker']) assert.equal(FESTIVAL_LANCE[key], lance[key], key);
  assert.ok(Math.abs(FESTIVAL_LANCE.length - Math.hypot(...lance.b.map((value, axis) => value - lance.a[axis]))) < 1e-12);
});

test('moving effects reuse their slots and vectors and leave the score untouched', () => {
  const cues = [bolasCue(), lanceCue({ sweep: 20, sweepBeats: 1 })];
  const before = JSON.stringify(cues);
  const session = createShowSession(score({ cues }), domain, MAX_BRUSHES, dt);
  const list = session.sample(3);
  const refs = list.map((brush) => [brush, brush.a, brush.b, brush.direction]);
  for (let step = 4; step < 120; step += 1) {
    assert.equal(session.sample(step), list);
    list.forEach((brush, index) => assert.deepEqual([brush, brush.a, brush.b, brush.direction], refs[index]));
  }
  assert.equal(JSON.stringify(cues), before);
});

test('moving effects are refused when they leave the domain or spin too fast', () => {
  const bad = [
    [bolasCue({ plane: 'xw' }), /plan inconnu/],
    [bolasCue({ reach: 0 }), /bras/],
    [bolasCue({ at: [1.8, 1.5, 0] }), /tête sort du domaine/],
    [bolasCue({ at: [0, 0.3, 0] }), /tête sort du domaine/],
    [bolasCue({ plane: 'xz', at: [0, 1.5, 0.7] }), /tête sort du domaine/],
    [bolasCue({ turns: 5 }), /rotation au-delà de 4/],
    [bolasCue({ turnsEnd: -4.5 }), /rotation finale/],
    [bolasCue({ follow: 2 }), /entraînement/],
    [bolasCue({ phase: Number.NaN }), /phase/],
    [lanceCue({ direction: [0, 0, 1] }), /axe de la caméra/],
    [lanceCue({ length: 0 }), /longueur/],
    [lanceCue({ sweep: 91, sweepBeats: 1 }), /balayage au-delà/],
    [lanceCue({ sweep: 10 }), /période du balayage/],
    [lanceCue({ at: [0, 0.02, 0], direction: [1, 0.2, 0], sweep: 30, sweepBeats: 1 }), /buse sort du domaine/],
    [lanceCue({ at: [1.95, 0.1, 0], direction: [1, 1, 0] }), /buse sort du domaine/],
  ];
  for (const [cue, pattern] of bad) assert.throws(() => check(score({ cues: [cue] })), (error) => error instanceof RangeError && pattern.test(error.message), String(pattern));
  assert.doesNotThrow(() => check(score({ cues: [lanceCue({ at: [0, 0.05, 0], direction: [1, 1, 0], sweep: 30, sweepBeats: 1 })] })));
});

test('a bolas holds two slots in the polyphony', () => {
  assert.doesNotThrow(() => check(score({ cues: [bolasCue(), bolasCue({ voice: 'c' })] }), 4));
  assert.throws(() => check(score({ cues: [bolasCue(), bolasCue({ voice: 'c' })] }), 3), /4 brosses en même temps pour 3 places/);
  assert.equal(createShowSession(score({ cues: [bolasCue()] }), domain, 2, dt).sample(0).length, 2);
});

test('leads command early, are counted in the polyphony and cannot start before the score', () => {
  const lead = { rise: 0.1, fall: 0.05 };
  assert.deepEqual(cueSteps(flame({ beat: 1, beats: 1, release: 0.1 }), 120, dt, lead), { start: 24, holdEnd: 57, stop: 63 });
  assert.equal(cueLead(flame(), { lead: false }).rise, 0);
  assert.equal(cueLead(flame(), {}), SHOW_LEADS.flame);
  assert.equal(cueLead({ effect: 'gust' }, {}).rise, 0, 'une rafale ne se devance pas');
  const led = (cues) => score({ lead: true, cues });
  const late = flame({ beat: 1, beats: 1 });
  assert.ok(SHOW_LEADS.flame.rise > 0 && SHOW_LEADS.bolas.rise > 0 && SHOW_LEADS.lance.rise > 0, 'avances mesurées');
  assert.throws(() => check(led([flame({ beat: 0 })])), /démarre avant la partition/);
  // Back-to-back on one slot as written; with leads, the second starts before the first stops.
  const pair = [late, flame({ voice: 'b', beat: 2, beats: 1 })];
  assert.doesNotThrow(() => check(score({ cues: pair }), 1));
  assert.throws(() => check(led(pair), 1), /2 brosses/);
  assert.doesNotThrow(() => check(led([late])));
  // A cue may replace part of its lead, checked like an envelope.
  assert.deepEqual(cueLead({ effect: 'flame', lead: { fall: 0.05 } }, {}), { rise: SHOW_LEADS.flame.rise, fall: 0.05 });
  assert.throws(() => check(led([flame({ beat: 1, lead: { fall: -1 } })])), /avance de chute/);
  assert.throws(() => check(led([flame({ beat: 1, lead: { rise: 6 } })])), /avance de montée/);
});

test('festival stays out of the wasm engine, existing recipes carry no score', () => {
  assert.ok(TSL_ONLY_PRESETS.has('festival'));
  assert.throws(() => assertWasmRecipe('festival'), EngineRecipeError);
  for (const preset of PRESETS) if (preset.id !== 'festival') assert.equal(preset.show, undefined, preset.id);
});
