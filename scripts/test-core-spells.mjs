// C67: grimoire and spell player, CPU only. All effects are visual.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getPreset } from '../src/core/presets.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { MAX_BRUSHES, brushSignedDistance, estimateBrushPower } from '../src/core/sim/emitters.ts';
import { showDomain } from '../src/core/show/score.ts';
import { createShowSession } from '../src/core/show/session.ts';
import { createToolSession } from '../src/core/tools.ts';
import {
  SPELLS, SPELL_SETTINGS, castRay, compileSpell, createSpellSpace, spellClearance, spellInfo,
} from '../src/core/spells/grimoire.ts';
import { MAX_ACTIVE_SPELLS, createSpellBook, scoreOccupancy } from '../src/core/spells/book.ts';

const dt = 1 / 60;
const close = (actual, expected, label, epsilon = 1e-9) => assert.ok(Math.abs(actual - expected) <= epsilon, `${label}: ${actual} ≠ ${expected}`);
const closeVec = (actual, expected, label, epsilon = 1e-9) => expected.forEach((value, axis) => close(actual[axis], value, `${label}[${axis}]`, epsilon));
const snapshot = (brushes) => JSON.stringify(brushes);
const box = { min: [-2, 0, -1], max: [2, 3, 1] };
const openSpace = () => createSpellSpace(box, []);
const recipeSpace = (id, tier = 'M') => {
  const preset = getPreset(id);
  return createSpellSpace(showDomain(createGridSpec(tier, preset.worldHeight, preset.aspect).worldSize), preset.solids);
};
// Brasier: camera of the recipe, aimed at the middle of the fire; couloir: the eye, down the corridor.
const BRASIER_AIM = { origin: getPreset('brasier').camera.position, point: [0, 0.6, 0] };
const COULOIR_AIM = { origin: getPreset('couloir').camera.position, point: [-0.6, 1.2, -0.2] };
const ids = SPELLS.map((spell) => spell.id);

test('the grimoire lists six spells with their slots and cooldowns', () => {
  assert.deepEqual(ids, ['boule', 'mur', 'cercle', 'tourbillon', 'souffle', 'etouffement']);
  assert.deepEqual(SPELLS.map((spell) => spell.slots), [5, 3, 2, 5, 5, 2]);
  for (const spell of SPELLS) assert.ok(spell.cooldown > 0 && spell.label && spell.hint);
  assert.throws(() => spellInfo('meteore'), /Sort inconnu/);
});

test('every spell compiles on the Brasier and in the corridor, at its declared slots, finite and inside the domain', () => {
  for (const [recipe, aim] of [['brasier', BRASIER_AIM], ['couloir', COULOIR_AIM]]) {
    const space = recipeSpace(recipe);
    for (const id of ids) {
      const spell = compileSpell(id, aim, space, dt);
      assert.equal(spell.slots, spellInfo(id).slots, `${recipe} ${id} slots`);
      assert.ok(spell.steps > 0);
      const book = createSpellBook(space, dt);
      assert.equal(book.cast(id, aim, 0, MAX_BRUSHES).ok, true, `${recipe} ${id} cast`);
      let peak = 0;
      for (let step = 0; step <= spell.steps; step += 1) {
        const brushes = book.sample(step);
        peak = Math.max(peak, brushes.length);
        for (const brush of brushes) {
          for (const key of ['radius', 'softness', 'speed', 'velocityResponse', 'fuelRate', 'heat', 'strength', 'flicker']) {
            assert.ok(Number.isFinite(brush[key]) && brush[key] >= 0, `${recipe} ${id} ${key}`);
          }
          for (const v of [brush.a, brush.direction, ...(brush.shape === 'sphere' ? [] : [brush.b])]) assert.ok(v.every(Number.isFinite));
          if (brush.kind !== 'force') {
            for (let axis = 0; axis < 3; axis += 1) {
              assert.ok(brush.a[axis] >= space.min[axis] - 1e-9 && brush.a[axis] <= space.max[axis] + 1e-9, `${recipe} ${id} inside`);
            }
          }
        }
      }
      assert.equal(peak, spell.slots, `${recipe} ${id} peak`);
      assert.equal(book.sample(spell.steps).length, 0, `${recipe} ${id} ends`);
    }
  }
});

test('the same step gives the same brushes, in any order and from another book', () => {
  const space = recipeSpace('brasier');
  const a = createSpellBook(space, dt), b = createSpellBook(space, dt);
  for (const book of [a, b]) {
    assert.equal(book.cast('cercle', BRASIER_AIM, 10, 7).ok, true);
    assert.equal(book.cast('etouffement', BRASIER_AIM, 40, 7).ok, true);
  }
  const forward = [];
  for (let step = 0; step < 400; step += 1) forward.push(snapshot(a.sample(step)));
  for (let step = 399; step >= 0; step -= 7) assert.equal(snapshot(b.sample(step)), forward[step], `step ${step}`);
  assert.equal(snapshot(a.sample(123)), forward[123]);
  // Nothing before the cast.
  assert.equal(a.sample(9).length, 0);
});

test('fireball: trajectory and impacts worked by hand (domain face, solid, floor)', () => {
  const s = SPELL_SETTINGS.boule;
  // Caster inside the domain, aiming along +x: launch 0.6 m ahead, impact one radius before the face x = 2.
  let spell = compileSpell('boule', { origin: [-1.4, 1, 0], point: [0, 1, 0] }, openSpace(), dt);
  closeVec(spell.flight.launch, [-0.8, 1, 0], 'launch');
  closeVec(spell.flight.direction, [1, 0, 0], 'direction');
  closeVec(spell.flight.impact, [2 - s.radius, 1, 0], 'impact on the face', 1e-6);
  assert.equal(spell.flight.steps, Math.ceil(2.7 / (s.speed * dt)));
  assert.equal(spell.flight.steps, 21);
  const book = createSpellBook(openSpace(), dt);
  book.cast('boule', { origin: [-1.4, 1, 0], point: [0, 1, 0] }, 100, MAX_BRUSHES);
  // Five steps after the cast: a capsule from 5 to 6 steps of flight at 8 m/s.
  let [ball] = book.sample(105);
  assert.equal(ball.kind, 'fuel'); assert.equal(ball.shape, 'capsule');
  closeVec(ball.a, [-0.8 + 8 * 5 / 60, 1, 0], 'tail at k = 5');
  closeVec(ball.b, [-0.8 + 8 * 6 / 60, 1, 0], 'head at k = 5');
  closeVec(ball.direction, [1, 0, 0], 'target velocity along the flight');
  assert.equal(ball.speed, 8);
  // Last flight step stops at the impact; then the existing explosion tool, at the impact.
  [ball] = book.sample(100 + 20);
  closeVec(ball.b, [2 - s.radius, 1, 0], 'head stopped at the impact', 1e-6);
  const blast = book.sample(100 + 21);
  assert.deepEqual(blast.map((brush) => brush.kind), ['fuel', 'force', 'force', 'force', 'force']);
  closeVec(blast[0].a, [2 - s.radius, 1, 0], 'hot puff at the impact', 1e-6);
  let sum = [0, 0, 0];
  for (const lobe of blast.slice(1)) lobe.direction.forEach((value, axis) => { sum[axis] += value * lobe.strength; });
  closeVec(sum, [0, 0, 0], 'blast lobes balanced', 1e-9);
  assert.ok(blast[0].heat > 0 && blast[0].fuelRate > 0);
  // A solid on the way: impact one radius before its face.
  const wall = createSpellSpace(box, [{ shape: 'box', a: [1, 1.5, 0], b: [0.1, 1.5, 1], radius: 0 }]);
  spell = compileSpell('boule', { origin: [-1.4, 1, 0], point: [0, 1, 0] }, wall, dt);
  closeVec(spell.flight.impact, [0.9 - s.radius, 1, 0], 'impact on the solid', 1e-6);
  // Down at the floor.
  spell = compileSpell('boule', { origin: [0.3, 2, 0], point: [0.3, 1, 0] }, openSpace(), dt);
  closeVec(spell.flight.launch, [0.3, 1.4, 0], 'launch below the caster');
  closeVec(spell.flight.impact, [0.3, s.radius, 0], 'impact on the floor', 1e-6);
  // A caster outside the domain launches where the aim enters it (margin included).
  spell = compileSpell('boule', { origin: [-5, 1, 0], point: [0, 1, 0] }, openSpace(), dt);
  closeVec(spell.flight.launch, [-2 + SPELL_SETTINGS.margin, 1, 0], 'launch at the entry', 1e-9);
  // castRay is the closest contact within 2 cm marching and bisection.
  close(castRay(openSpace(), [0, 1, 0], [0, 1, 0], 0.1, 10), 1.9, 'up to the lid', 1e-6);
});

test('whirl: four tangent lobes a quarter turn apart, balanced, turning about the vertical axis', () => {
  const s = SPELL_SETTINGS.tourbillon;
  const book = createSpellBook(openSpace(), dt);
  const result = book.cast('tourbillon', { origin: [0, 2, 3], point: [0.2, 0.5, 0.1] }, 0, MAX_BRUSHES);
  assert.equal(result.ok, true);
  const axis = [0.2, 0, 0.1];
  let previous = null;
  for (const step of [0, 1, 17, 60, 200, 299]) {
    const brushes = book.sample(step);
    assert.deepEqual(brushes.map((brush) => brush.kind), ['fuel', 'force', 'force', 'force', 'force']);
    closeVec(brushes[0].a, [0.2, s.footHeight, 0.1], 'foot at the ground target');
    const sum = [0, 0, 0];
    const angles = [];
    for (const lobe of brushes.slice(1)) {
      const radial = [lobe.a[0] - axis[0], 0, lobe.a[2] - axis[2]];
      close(Math.hypot(...radial), s.lobeReach, 'lobe on its circle');
      close(lobe.a[0], lobe.b[0], 'vertical lobe x'); close(lobe.a[2], lobe.b[2], 'vertical lobe z');
      close(Math.hypot(...lobe.direction), 1, 'unit direction');
      close(lobe.direction[0] * radial[0] + lobe.direction[2] * radial[2], 0, 'tangent');
      close(lobe.direction[1], 0, 'horizontal');
      // Same way round for every lobe: from +x toward +z (radial × direction along −y).
      close(radial[2] * lobe.direction[0] - radial[0] * lobe.direction[2], -s.lobeReach, 'same way round');
      lobe.direction.forEach((value, k) => { sum[k] += value * lobe.strength; });
      angles.push(Math.atan2(radial[2], radial[0]));
    }
    closeVec(sum, [0, 0, 0], `forces sum to zero at step ${step}`, 1e-9);
    assert.ok(brushes.slice(1).every((lobe) => lobe.strength === brushes[1].strength), 'equal strengths');
    for (let i = 1; i < 4; i += 1) close(((angles[i] - angles[0]) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), i * Math.PI / 2, 'quarter turns', 1e-9);
    if (previous !== null) assert.notEqual(angles[0], previous, 'turning');
    previous = angles[0];
  }
  // Half a turn per second: after one second the first lobe is half a turn on.
  const angleAt = (step) => { const lobe = book.sample(step)[1]; return Math.atan2(lobe.a[2] - axis[2], lobe.a[0] - axis[0]); };
  close(Math.abs(Math.cos(angleAt(60) - angleAt(0))), 1, 'half a turn per second', 1e-9);
  close(Math.cos(angleAt(60) - angleAt(0)), -1, 'half a turn per second', 1e-9);
});

test('ground spells: wall across the aim, ring flat on the ground, breath lit at the mouth, smother pushes down', () => {
  const space = openSpace();
  const aim = { origin: [0.1, 1.5, 5], point: [0.1, 0.4, 0] };
  const wall = createSpellBook(space, dt);
  wall.cast('mur', aim, 0, MAX_BRUSHES);
  const segments = wall.sample(100);
  assert.equal(segments.length, 3);
  const length = segments.reduce((sum, brush) => sum + Math.hypot(...brush.b.map((v, k) => v - brush.a[k])), 0);
  assert.ok(length >= 2 && length <= 3, `wall length ${length}`);
  for (const brush of segments) {
    assert.equal(brush.kind, 'fuel'); assert.equal(brush.shape, 'capsule');
    close(brush.a[1], SPELL_SETTINGS.mur.height, 'on the ground'); close(brush.b[1], SPELL_SETTINGS.mur.height, 'on the ground');
    close(brush.a[2], 0, 'across the aim (z)'); close(brush.b[2], 0, 'across the aim (z)');
  }
  // Held 6 s, then released: full rate at 5.9 s, nothing after the release.
  assert.equal(wall.sample(Math.round(5.9 / dt))[0].fuelRate, SPELL_SETTINGS.mur.fuelRate);
  assert.equal(wall.sample(Math.round((6 + SPELL_SETTINGS.mur.release) / dt)).length, 0);
  // Narrow domain: the wall shrinks to fit; too narrow, it is refused.
  const narrow = createSpellSpace({ min: [-0.8, 0, -0.8], max: [0.8, 3.2, 0.8] }, []);
  const fitted = compileSpell('mur', aim, narrow, dt);
  const span = Math.hypot(...fitted.voices[0].brushes[2].b.map((v, k) => v - fitted.voices[0].brushes[0].a[k]));
  close(span, 2 * (0.8 - 0.1 - SPELL_SETTINGS.margin - SPELL_SETTINGS.mur.radius), 'wall centred on the target, fitted to the domain', 1e-9);
  assert.equal(createSpellBook(createSpellSpace({ min: [-0.3, 0, -0.3], max: [0.3, 1, 0.3] }, []), dt).cast('mur', aim, 0, 8).reason, 'visee');

  const ring = createSpellBook(space, dt);
  ring.cast('cercle', aim, 0, MAX_BRUSHES);
  for (const step of [3, 50, 200]) {
    const heads = ring.sample(step);
    assert.equal(heads.length, 2);
    for (const head of heads) {
      close(head.b[1], SPELL_SETTINGS.cercle.height, 'flat on the ground');
      close(Math.hypot(head.b[0] - 0.1, head.b[2]), SPELL_SETTINGS.cercle.reach, 'on the ring');
    }
    closeVec(heads[0].b.map((v, k) => v + heads[1].b[k]), [0.2, 2 * SPELL_SETTINGS.cercle.height, 0], 'heads opposite');
  }
  // 2.5 turns per second: the swept head covers 15° per step, the trail closes the ring.
  const [h] = ring.sample(60);
  close(Math.acos(((h.a[0] - 0.1) * (h.b[0] - 0.1) + h.a[2] * h.b[2]) / SPELL_SETTINGS.cercle.reach ** 2), 2 * Math.PI * 2.5 * dt, 'swept arc', 1e-9);

  const breath = createSpellBook(space, dt);
  breath.cast('souffle', { origin: [-1.4, 1, 0], point: [0, 1, 0] }, 0, MAX_BRUSHES);
  const cone = breath.sample(30);
  assert.deepEqual(cone.map((brush) => brush.kind), ['heat', 'fuel', 'fuel', 'fuel', 'force']);
  assert.ok(cone.slice(1, 4).every((brush) => brush.heat === 0), 'cold fuel: only the igniter is hot');
  assert.ok(cone[1].radius < cone[2].radius && cone[2].radius < cone[3].radius, 'widening');
  closeVec(cone[0].a, [-0.8, 1, 0], 'igniter at the mouth');
  closeVec(cone[1].a, [-0.8, 1, 0], 'cone from the mouth');
  close(cone[3].b[0] - cone[1].a[0], SPELL_SETTINGS.souffle.length, 'cone length');

  const smother = createSpellBook(space, dt);
  smother.cast('etouffement', { origin: [0, 1.5, 5], point: [0.2, 0.8, 0] }, 0, MAX_BRUSHES);
  const [quench, pull] = smother.sample(40);
  assert.equal(quench.kind, 'quench'); assert.equal(quench.shape, 'sphere');
  closeVec(quench.a, [0.2, 0.8, 0], 'quench at the aimed point');
  assert.equal(pull.kind, 'force'); closeVec(pull.direction, [0, -1, 0], 'down to the centre');
  assert.ok(pull.a[1] > quench.a[1]);
  assert.equal(smother.sample(40).every((brush) => brush.fuelRate === 0 && brush.heat === 0), true, 'no fuel, no heat');
});

test('replacement (C73) and refusals: slots, cooldown, two active spells, aim', () => {
  const space = recipeSpace('brasier');
  const book = createSpellBook(space, dt);
  // Brasier: one recipe brush, seven slots left.
  let result = book.cast('tourbillon', BRASIER_AIM, 0, 7);
  assert.equal(result.ok, true);
  assert.equal(result.replaced, 0);
  // C73: five slots are missing for the breath: it replaces the whirl, which stops at once.
  result = book.cast('souffle', BRASIER_AIM, 10, 7);
  assert.deepEqual([result.ok, result.replaced], [true, 1]);
  assert.deepEqual(book.sample(10).map((brush) => brush.id.split('-')[1]).filter((name, i, all) => all.indexOf(name) === i), ['souffle']);
  result = book.cast('cercle', BRASIER_AIM, 10, 7);
  assert.deepEqual([result.ok, result.replaced], [true, 0], 'two slots left: the ring fits beside the breath');
  // Two spells active: a third replaces the oldest one only (the breath), the ring stays.
  result = book.cast('etouffement', BRASIER_AIM, 11, 7);
  assert.deepEqual([result.ok, result.replaced], [true, 1]);
  book.sample(11);
  assert.equal(book.state.active, 2);
  assert.deepEqual(book.state.casts.map((entry) => entry.id).sort(), ['cercle', 'etouffement']);
  // A five-slot spell over two small ones: both go if one is not enough.
  const crowded = createSpellBook(space, dt);
  crowded.cast('mur', BRASIER_AIM, 0, 7); crowded.cast('cercle', BRASIER_AIM, 1, 7);
  result = crowded.cast('boule', BRASIER_AIM, 2, 7);
  assert.deepEqual([result.ok, result.replaced], [true, 1], 'wall (3) gone, ring (2) + ball (5) fit in 7');
  result = crowded.cast('souffle', BRASIER_AIM, 3, 7);
  assert.deepEqual([result.ok, result.replaced], [true, 2], 'ring then ball replaced');
  result = book.cast('tourbillon', BRASIER_AIM, 20, 7);
  assert.deepEqual([result.ok, result.reason], [false, 'recharge']);
  assert.match(result.message, /Tourbillon se recharge encore 7,7 s\./);
  assert.equal(MAX_ACTIVE_SPELLS, 2);
  // The whirl needs five slots: refused only on a recipe that leaves four by itself.
  result = createSpellBook(space, dt).cast('tourbillon', BRASIER_AIM, 0, 4);
  assert.deepEqual([result.ok, result.reason], [false, 'places']);
  assert.match(result.message, /Tourbillon n’a pas la place dans cette recette pour l’instant\./);
  // After the ring and the whirl end, and the cooldown, the whirl again.
  const ready = Math.round(spellInfo('tourbillon').cooldown / dt);
  assert.ok(compileSpell('tourbillon', BRASIER_AIM, space, dt).steps <= ready, 'the whirl is over when it is ready again');
  assert.equal(book.cast('tourbillon', BRASIER_AIM, ready - 1, 7).reason, 'recharge');
  assert.equal(book.cast('tourbillon', BRASIER_AIM, ready, 7).ok, true);
  // Room as a function of the spell's length (the score's peak over its life).
  const seen = [];
  result = createSpellBook(space, dt).cast('mur', BRASIER_AIM, 0, (steps) => { seen.push(steps); return 2; });
  assert.deepEqual([result.ok, result.reason, seen], [false, 'places', [compileSpell('mur', BRASIER_AIM, space, dt).steps]]);
  // Aim refusals and errors.
  result = createSpellBook(space, dt).cast('boule', { origin: [5, 50, 5], point: [6, 51, 6] }, 0, 7);
  assert.deepEqual([result.ok, result.reason], [false, 'visee']);
  assert.match(result.message, /Boule de feu : La visée ne traverse pas le domaine\./);
  assert.equal(createSpellBook(space, dt).cast('boule', { origin: [0, 1, 0], point: [0, 1, 0] }, 0, 7).reason, 'visee');
  assert.throws(() => createSpellBook(space, dt).cast('boule', { origin: [0, Number.NaN, 0], point: [0, 1, 0] }, 0, 7), /Visée de sort finie/);
  assert.throws(() => createSpellBook(space, dt).cast('boule', BRASIER_AIM, -1, 7), /Pas de sort entier/);
  assert.throws(() => createSpellBook(space, dt).cast('rayon', BRASIER_AIM, 0, 7), /Sort inconnu/);
  assert.equal(createSpellBook(space, dt).cast('cercle', BRASIER_AIM, 0, Number.NaN).reason, 'places');
});

test('reset() clears the spells and the cooldowns', () => {
  const book = createSpellBook(recipeSpace('brasier'), dt);
  book.cast('boule', BRASIER_AIM, 0, 7);
  book.cast('cercle', BRASIER_AIM, 0, 7);
  assert.equal(book.sample(1).length, 3);
  assert.equal(book.state.active, 2);
  book.reset();
  assert.equal(book.sample(1).length, 0);
  assert.deepEqual([book.state.active, book.state.slots], [0, 0]);
  assert.ok(book.state.casts.every((cast) => cast.id === null));
  assert.equal(book.cast('boule', BRASIER_AIM, 0, 7).ok, true, 'no cooldown left');
});

test('no allocation per step: same array, same slot objects and vectors', () => {
  const book = createSpellBook(recipeSpace('couloir'), dt);
  book.cast('cercle', COULOIR_AIM, 0, 8);
  book.cast('tourbillon', COULOIR_AIM, 0, 8);
  const first = book.sample(0);
  const slots = [...first], vectors = first.map((brush) => [brush.a, brush.b, brush.direction]);
  assert.equal(first.length, 7);
  for (let step = 1; step < 200; step += 1) {
    const next = book.sample(step);
    assert.equal(next, first, 'same borrowed array');
    next.forEach((brush, index) => {
      assert.equal(brush, slots[index], 'same slot object');
      assert.equal(brush.a, vectors[index][0]); assert.equal(brush.b, vectors[index][1]); assert.equal(brush.direction, vectors[index][2]);
    });
  }
});

test('score occupancy equals what the show player emits, step by step (festival)', () => {
  const preset = getPreset('festival');
  const domain = showDomain(createGridSpec('M', preset.worldHeight, preset.aspect).worldSize);
  const session = createShowSession(preset.show, domain, MAX_BRUSHES, dt);
  const slots = scoreOccupancy(preset.show, dt);
  assert.equal(slots.length, session.totalSteps);
  for (let step = 0; step < slots.length; step += 1) assert.equal(slots[step], session.sample(step).length, `step ${step}`);
});

// --- FlameCore without GPU ------------------------------------------------------

async function harness(presetId) {
  const THREE = await import('three/webgpu');
  const { FlameCore } = await import('../src/core/FlameCore.ts');
  const preset = getPreset(presetId);
  const grid = createGridSpec('M', preset.worldHeight, preset.aspect);
  const sent = [];
  const solver = { setBrushes: (brushes) => sent.push(brushes), simulationTime: 0, reset: () => {} };
  const showSession = preset.show ? createShowSession(preset.show, showDomain(grid.worldSize), MAX_BRUSHES - preset.brushes.length, dt) : null;
  const core = Object.assign(Object.create(FlameCore.prototype), {
    preset, solver, camera: new THREE.PerspectiveCamera(), controls: { target: new THREE.Vector3() },
    toolBrushes: [], stepBrushes: [], transientBrushes: [], toolSession: createToolSession(),
    toolStepInput: { tool: 'none', active: false, point: [0, 0, 0], cameraForward: [0, 0, -1], domainHeight: 1, room: 0 },
    showSession, showStep: 0, carriedPilotLit: true, view: null, carried: null,
    showSlots: preset.show ? scoreOccupancy(preset.show, dt) : null,
    spellBook: createSpellBook(createSpellSpace(showDomain(grid.worldSize), preset.solids), dt), spellStep: 0,
    metrics: { activity: { fire: 0, jet: 0 } }, running: true,
  });
  return { core, sent, preset, FlameCore };
}

/** The C66 advanceTools, before spells, as a reference (score, carried tool absent, tools). */
function referenceStepper(preset) {
  const grid = createGridSpec('M', preset.worldHeight, preset.aspect);
  const show = preset.show ? createShowSession(preset.show, showDomain(grid.worldSize), MAX_BRUSHES - preset.brushes.length, dt) : null;
  const tools = createToolSession();
  let showStep = 0, previous = [];
  return (aim) => {
    const shown = show ? show.sample(showStep) : [];
    if (show && showStep < show.totalSteps) showStep += 1;
    const input = { tool: aim?.tool ?? 'none', active: aim?.active ?? false, point: aim?.point ?? [0, 0, 0],
      cameraForward: aim?.cameraForward ?? [0, 0, -1], domainHeight: preset.worldHeight, room: MAX_BRUSHES - preset.brushes.length - shown.length };
    const previousCount = previous.length;
    const brushes = tools.updateReused(dt, input);
    if (brushes.length === 0 && shown.length === 0 && previousCount === 0) return null;
    previous = [...shown, ...brushes];
    return snapshot([...preset.brushes, ...previous]);
  };
}

test('FlameCore: without a spell, advanceTools preserves brush order and values for off-target water and explosions', async () => {
  for (const id of ['festival', 'brasier']) {
    const { core, sent, preset } = await harness(id);
    const reference = referenceStepper(preset);
    const aims = (i) => i < 60 ? null : i < 200 ? { tool: 'eau', active: true, point: [0.1, 2.8, 0], cameraForward: [0, -0.2, -1] }
      : i < 260 ? { tool: 'explosion', active: true, point: [0, 1, 0], cameraForward: [0, 0, -1] } : null;
    for (let i = 0; i < 900; i += 1) {
      const aim = aims(i);
      core.setToolInput(aim);
      const before = sent.length;
      core.advanceTools(dt);
      const expected = reference(aim);
      if (expected === null) assert.equal(sent.length, before, `${id} step ${i}: nothing sent`);
      else assert.equal(snapshot(sent.at(-1)), expected, `${id} step ${i}`);
    }
  }
});

test('FlameCore: castSpell plays after the recipe and the score, before the tools; reset clears it', async () => {
  const { core, sent, preset, FlameCore } = await harness('brasier');
  core.setToolInput({ tool: 'souffle', active: true, point: [0, 1, 0], cameraForward: [0, 0, -1] });
  const result = core.castSpell('tourbillon', BRASIER_AIM);
  assert.equal(result.ok, true);
  assert.equal(result.step, 0);
  core.advanceTools(dt);
  let last = sent.at(-1);
  assert.deepEqual(last.map((brush) => brush.id), ['nappe', 'sort-tourbillon-foyer', ...[0, 1, 2, 3].map((i) => `sort-tourbillon-lobe-${i}`), 'outil-souffle']);
  // The light estimate reads the spells as transient brushes.
  assert.ok(core.toolBrushes.some((brush) => brush.id === 'sort-tourbillon-foyer'));
  // Two slots left: a ring fits beside the whirl.
  assert.equal(core.castSpell('cercle', BRASIER_AIM).ok, true);
  core.advanceTools(dt);
  last = sent.at(-1);
  assert.equal(last.length, MAX_BRUSHES, 'eight slots: recipe, whirl, ring, no room for the tool');
  assert.ok(!last.some((brush) => brush.id === 'outil-souffle'), 'the tool gets what is left');
  assert.equal(core.metrics.spells ?? core.spellBook.state, core.spellBook.state);
  assert.equal(core.spellBook.state.active, 2);
  const combined = last;
  for (let i = 0; i < 30; i += 1) { core.advanceTools(dt); assert.equal(sent.at(-1), combined, 'same combined array'); }
  // Reset: no spell, no cooldown.
  core.resetSimulation = FlameCore.prototype.resetSimulation;
  core.resetSimulation();
  assert.equal(core.spellStep, 0);
  core.setToolInput(null);
  for (let i = 0; i < 12; i += 1) core.advanceTools(dt);
  assert.deepEqual(sent.at(-1).map((brush) => brush.id), ['nappe']);
  assert.equal(core.castSpell('tourbillon', BRASIER_AIM).ok, true, 'cooldown cleared by the reset');
  void preset;
});

test('FlameCore: the score keeps its slots; a spell is refused over a busy part of the festival', async () => {
  const { core } = await harness('festival');
  const slots = scoreOccupancy(getPreset('festival').show, dt);
  const busy = slots.findIndex((count) => count >= 4);
  core.showStep = busy; core.spellStep = busy;
  const result = core.castSpell('tourbillon', { origin: [0, 1, 4], point: [0, 0.5, 0] });
  assert.deepEqual([result.ok, result.reason], [false, 'places']);
  // Before the score starts its first voice there is room for the ring.
  core.showStep = 0; core.spellStep = 0;
  const ring = compileSpell('cercle', { origin: [0, 1, 4], point: [0, 0.5, 0] }, core.spellBook ? recipeSpace('festival') : null, dt).steps;
  assert.equal(core.castSpell('cercle', { origin: [0, 1, 4], point: [0, 0.5, 0] }).ok, MAX_BRUSHES - Math.max(...slots.slice(0, ring)) >= 2);
});

test('player cost per step (indicative, two spells, CPU only)', () => {
  const book = createSpellBook(recipeSpace('couloir'), dt);
  book.cast('tourbillon', COULOIR_AIM, 0, 8);
  book.cast('cercle', COULOIR_AIM, 0, 8);
  for (let i = 0; i < 2000; i += 1) book.sample(i % 200);
  const series = [];
  for (let r = 0; r < 7; r += 1) {
    const start = process.hrtime.bigint();
    for (let i = 0; i < 20000; i += 1) book.sample(i % 200);
    series.push(Number(process.hrtime.bigint() - start) / 20000 / 1000);
  }
  series.sort((a, b) => a - b);
  console.log(`[C67] coût du lecteur, 7 brosses par pas : médiane ${series[3].toFixed(2)} µs (de ${series[0].toFixed(2)} à ${series[6].toFixed(2)})`);
  assert.ok(series[3] < 1000);
});

test('table of the spells: fuel rate, length and slots', () => {
  const space = recipeSpace('couloir');
  const rows = SPELLS.map(({ id, slots }) => {
    const spell = compileSpell(id, COULOIR_AIM, space, dt);
    let fuel = 0, peak = 0;
    const book = createSpellBook(space, dt);
    book.cast(id, COULOIR_AIM, 0, 8);
    for (let step = 0; step < spell.steps; step += 1) {
      const power = book.sample(step).reduce((sum, brush) => sum + estimateBrushPower(brush), 0);
      fuel += power * dt; peak = Math.max(peak, power);
    }
    return { id, slots, seconds: +(spell.steps * dt).toFixed(3), peakPower: +peak.toFixed(4), fuel: +fuel.toFixed(4) };
  });
  console.log(`[C67] sorts (couloir, M) : ${JSON.stringify(rows)}`);
  assert.ok(rows.every((row) => Number.isFinite(row.fuel)));
  // Spells without fuel bring no fuel at all.
  assert.equal(rows.find((row) => row.id === 'etouffement').fuel, 0);
  void brushSignedDistance; void spellClearance;
});
