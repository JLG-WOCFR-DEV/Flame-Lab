// C62: show scores and player, CPU only. All effects are visual.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRESETS, getPreset } from '../src/core/presets.ts';
import { TSL_ONLY_PRESETS, assertWasmRecipe, EngineRecipeError } from '../src/core/engine/select.ts';
import { GRID_TIERS, createGridSpec } from '../src/core/sim/gridSpec.ts';
import { MAX_BRUSHES } from '../src/core/sim/emitters.ts';
import { FESTIVAL_SCORE } from '../src/core/show/festival.ts';
import { SHOW_LIMITS, SHOW_SCORE_VERSION, cueSteps, scoreSteps, showDomain, validateScore } from '../src/core/show/score.ts';
import { createShowSession } from '../src/core/show/session.ts';

const dt = 1 / 60;
const domain = { min: [-2, 0, -1], max: [2, 3, 1] };
const flame = (patch = {}) => ({
  effect: 'flame', voice: 'a', beat: 0, beats: 1, at: [0, 0.1, 0], radius: 0.1, softness: 0.02, fuelRate: 10, heat: 1,
  attack: 0, release: 0, ...patch,
});
const score = (patch = {}) => ({
  version: SHOW_SCORE_VERSION, bpm: 120, beatsPerBar: 4, beats: 8,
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
    assert.deepEqual(session.sample(session.totalSteps), []);
  }
});

test('flames light up one by one on the beat', () => {
  const session = createShowSession(FESTIVAL_SCORE, showDomain(createGridSpec('M', 3, [2, 1.5, 1.25]).worldSize), MAX_BRUSHES, dt);
  const spb = 60 / FESTIVAL_SCORE.bpm / dt;
  for (let beat = 0; beat < 6; beat += 1) {
    const fuel = session.sample(Math.round(beat * spb)).filter((brush) => brush.kind === 'fuel');
    assert.equal(fuel.length, beat + 1);
  }
});

test('festival stays out of the wasm engine, existing recipes carry no score', () => {
  assert.ok(TSL_ONLY_PRESETS.has('festival'));
  assert.throws(() => assertWasmRecipe('festival'), EngineRecipeError);
  for (const preset of PRESETS) if (preset.id !== 'festival') assert.equal(preset.show, undefined, preset.id);
});
