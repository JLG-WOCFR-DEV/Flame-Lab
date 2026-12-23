// C209: the house comes down — broken logs and their fall, puffs of ash, thrown embers, order of a ruin. CPU only: mirrors and data, no image.
import assert from 'node:assert/strict';
import { FlameEmbers } from '../src/core/embers/FlameEmbers.ts';
import { BURST, birthBurst, burstLeaves, burstTraits, planBurst, stepBurst, wayOut } from '../src/core/embers/burst.ts';
import { EMBER_MAX_SPEED, MAX_EMBERS, emberCapacity, resolveEmbers } from '../src/core/embers/emberModel.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { logGeometry } from '../src/core/render/cabinLook.ts';
import { pieceGeometry } from '../src/core/render/rubbleLook.ts';
import { CabinRescue } from '../src/core/rescue.ts';
import { FlameSolver } from '../src/core/sim/FlameSolver.ts';
import { buildCollapseLayout, collapsePuffs, emptyGroupStates, puffAt, puffTime, PUFF } from '../src/core/sim/collapse.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { breakLog, buildRubble, rotate, RUBBLE } from '../src/core/sim/rubble.ts';
import { DEFAULT_SOLID_FUEL } from '../src/core/sim/solidFuel.ts';
import { logFrame } from '../src/core/sim/woodWetness.ts';

const checks = [], DT = 1 / 60, close = (a, b, eps, text) => assert.ok(Math.abs(a - b) <= eps, `${text} : ${a} ≠ ${b}`);
const preset = getPreset('cabane'), groups = preset.collapse, rubble = buildRubble(preset.solids, groups), { pieces, frames, poses, knocks, landing } = rubble;
const middle = (i, f) => [...poses.subarray((i * 2 * frames + f) * 4, (i * 2 * frames + f) * 4 + 3)], turn = (i, f) => [...poses.subarray(((i * 2 + 1) * frames + f) * 4, ((i * 2 + 1) * frames + f) * 4 + 4)];
assert.deepEqual(PRESETS.filter((p) => p.collapse).map((p) => p.id), ['cabane'], 'aucune autre recette ne construit de débris');

// 1. The breaks: whole logs, uneven pieces, none tiny.
{
  const fallen = preset.solids.filter((s) => groups.some((g) => g.members.includes(s.tag)) && s.shape === 'capsule');
  for (const log of fallen) {
    const mine = pieces.filter((p) => p.log === log), { half } = logFrame(log);
    assert.ok(mine.length > 1); assert.equal(mine[0].from, -1); assert.equal(mine.at(-1).to, 1);
    mine.forEach((p, i) => { assert.ok((p.to - p.from) * half > 0.05, `morceau de ${(p.to - p.from) * half} m`); if (i) assert.equal(p.from, mine[i - 1].to, 'les morceaux se touchent'); assert.deepEqual(p.broken, [i > 0, i < mine.length - 1]); });
  }
  assert.deepEqual(new Set(pieces.map((p) => p.group)).size, groups.length);
  assert.deepEqual(breakLog(fallen[0], 3), breakLog(fallen[0], 3)); assert.notDeepEqual(breakLog(fallen[0], 3), breakLog(fallen[0], 4));
  assert.deepEqual(breakLog({ shape: 'capsule', a: [0, 0, 0], b: [0.05, 0, 0], radius: 0.03 }, 1), [-1, 1], 'un bout court ne casse pas');
  // Before the fall the pieces of the drawing fill the log exactly.
  const volume = (g) => { const p = g.getAttribute('position'), at = (i) => { const k = g.index.getX(i); return [p.getX(k), p.getY(k), p.getZ(k)]; }; let sum = 0; for (let i = 0; i < g.index.count; i += 3) { const [a, b, c] = [at(i), at(i + 1), at(i + 2)]; sum += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } g.dispose(); return sum; };
  for (const log of [fallen[0], fallen.at(-1)]) { const parts = pieces.filter((p) => p.log === log).map((p, i) => volume(pieceGeometry(p, 7, i))); assert.ok(parts.every((v) => v > 0), 'faces vers l’extérieur'); close(parts.reduce((a, b) => a + b, 0) / volume(logGeometry(log, 7)), 1, 0.06, 'les morceaux refont le rondin'); }
  checks.push(`${pieces.length} morceaux`);
}

// 2. The fall: same every time, finite, continuous, nothing in the ground nor in the air at the end.
{
  assert.deepEqual(buildRubble(preset.solids, groups).poses, poses, 'chute déterministe'); assert.ok(poses.every(Number.isFinite));
  let still = 0, turned = 0;
  pieces.forEach((piece, i) => {
    const { radius, axis, half } = logFrame(piece.log), length = (piece.to - piece.from) * half; let before = middle(i, 0);
    before.forEach((v, k) => close(v, piece.rest[k], 1e-6, 'départ en place')); assert.deepEqual(turn(i, 0), [0, 0, 0, 1]);
    for (let f = 1; f < frames; f += 1) {
      const now = middle(i, f), q = turn(i, f); close(Math.hypot(...q), 1, 1e-5, 'rotation');
      assert.ok(Math.hypot(...now.map((v, k) => v - before[k])) < 1.8 * RUBBLE.fastest / RUBBLE.rate, `saut du morceau ${i} à la pose ${f}`);
      const end = rotate(q, axis).map((v) => v * length / 2); assert.ok(now[1] - Math.abs(end[1]) > radius * 0.96 - 0.03, `morceau ${i} dans le sol à la pose ${f} (${now[1] - Math.abs(end[1])})`);
      before = now;
    }
    const last = middle(i, frames - 1), past = middle(i, frames - 7); assert.ok(last[1] < 0.5, `morceau ${i} resté en l’air (${last[1]})`); assert.ok(Math.hypot(last[0], last[2]) < 1.6, `morceau ${i} parti trop loin`);
    if (Math.hypot(...last.map((v, k) => v - past[k])) < 0.004) still += 1; if (Math.abs(turn(i, frames - 1)[3]) < 0.97) turned += 1;
  });
  assert.equal(still, pieces.length, 'tout est au repos'); assert.ok(turned > pieces.length * 0.6, `${turned} morceaux ont tourné`);
  assert.ok(knocks.every((k) => k.time > 0 && k.time <= RUBBLE.seconds && k.power > 0 && k.point.every(Number.isFinite)));
  assert.ok(landing.every((t) => t > 0.5 && t < 1.6), `retombée vers une seconde (${landing})`);
  const empty = buildRubble(preset.solids, [{ ...groups[0], members: ['rien'] }]); assert.deepEqual([empty.pieces.length, empty.landing], [0, [0]]);
  checks.push('chute');
}

// 3. The puffs of ash.
{
  const puffs = collapsePuffs(groups.length, knocks, landing), states = emptyGroupStates(), at = puffs[0].at;
  assert.equal(puffTime(landing[0] - PUFF.lead - 0.01, landing[0]), 0); assert.ok(puffTime(landing[0], landing[0]) > 0.7); assert.ok(puffTime(landing[0] + 3, landing[0]) < 1e-4, 'elle s’arrête');
  assert.equal(puffAt(at, puffs, states, 5), 0, 'rien tant que rien ne tombe');
  states[0] = { collapsed: 1, time: 4 }; assert.ok(puffAt(at, puffs, states, 4 + landing[0]) > 0.7); assert.equal(puffAt([at[0], at[1] + 0.6, at[2]], puffs, states, 4 + landing[0]), 0, 'elle part du sol');
  const none = collapsePuffs(1, [], [0]); states[0].time = 0; for (const t of [0, 1, 100]) assert.equal(puffAt([0, 0, 0], none, states, t), 0, 'groupe sans choc');
  checks.push('cendres');
}

// 4. The thrown embers.
{
  const plan = planBurst(rubble, groups), radius = 0.006, half = preset.worldHeight / 2, domain = { min: [-half, 0, -half], size: [2 * half, preset.worldHeight, 2 * half] }, h = 1 / 32;
  const still = { reaction: () => 0, heat: () => 0, solid: () => 0, velocity: () => [0, 0, 0], noise: () => [0, 0, 0] };
  assert.deepEqual(planBurst(rubble, groups).data, plan.data); assert.equal(plan.count, BURST.count); assert.ok(plan.data.every(Number.isFinite));
  assert.equal(planBurst({ ...rubble, knocks: [] }, groups).count, 0); assert.ok(emberCapacity(resolveEmbers(preset.embers)) + plan.count <= MAX_EMBERS, 'dans la place des braises');
  const group = (slot) => Math.floor(plan.data[(plan.count + slot) * 4 + 3]), share = groups.map((_, g) => Array.from({ length: plan.count }, (_, s) => s).filter((s) => group(s) === g).length);
  const power = groups.map((_, g) => knocks.filter((k) => k.group === g).reduce((s, k) => s + k.power, 0)), total = power.reduce((a, b) => a + b, 0);
  share.forEach((n, g) => close(n / plan.count, power[g] / total, 0.01, 'un grand pan jette plus de braises'));
  // Every slot of a fallen group leaves exactly once, whatever the date; the others never do.
  for (const time of [0, 12.34]) { const state = { collapsed: 1, time }, first = Math.ceil(time / DT); let births = 0; for (let s = 0; s < plan.count; s += 7) for (let i = first; i < first + 300; i += 1) if (birthBurst(plan, s, state, i * DT, DT, radius).age === 0) births += 1; assert.equal(births, Math.ceil(plan.count / 7), 'une naissance chacune'); }
  assert.equal(birthBurst(plan, 0, { collapsed: 0, time: 0 }, plan.data[3], DT, radius).age, -1); assert.ok(burstLeaves(1, 1, DT) && !burstLeaves(1 + 1.01 * DT, 1, DT) && !burstLeaves(0.999, 1, DT));
  const live = (slot, fields, seconds, watch = () => {}) => { let e = { position: [...plan.data.subarray(slot * 4, slot * 4 + 3)], age: 0, velocity: [...plan.data.subarray((plan.count + slot) * 4, (plan.count + slot) * 4 + 3)], temperature: 1700 }; for (let i = 0; i < seconds * 60 && e.age >= 0; i += 1) { e = stepBurst(e, plan, slot, domain, h, { ...still, ...fields }, 4, 300, radius, DT); watch(e, i); } return e; };
  let resting = 0, bounced = 0, seen = 0;
  for (let s = 0; s < plan.count; s += 31) {
    let up = false, down = false, past = 0; seen += 1;
    live(s, {}, 9, (e) => { if (e.age < 0) return; assert.ok([...e.position, ...e.velocity].every(Number.isFinite) && e.position[1] >= 0.004 - 1e-9 && Math.hypot(...e.velocity) <= EMBER_MAX_SPEED + 1e-6); if (past < -0.1 && e.velocity[1] > 0) up = true; past = e.velocity[1]; if (e.velocity.every((v) => v === 0)) down = true; });
    bounced += up; resting += down; assert.equal(live(s, {}, BURST.lifeMax + 0.1).age, -1, 'elle finit par s’éteindre');
  }
  assert.ok(bounced > seen * 0.2, `${bounced} rebondissent sur ${seen}`); assert.ok(resting > seen * 0.5, `${resting} se posent sur ${seen}`);
  // The gas lifts the light ones and leaves the heavy ones.
  const lightness = (s) => plan.data[(plan.count + s) * 4 + 3] % 1, order = Array.from({ length: 400 }, (_, s) => s).sort((a, b) => lightness(a) - lightness(b)), rise = (s) => { let top = 0; live(s, { velocity: () => [0, 2.5, 0] }, 0.8, (e) => { if (e.age >= 0) top = e.position[1]; }); return top; };
  assert.ok(rise(order.at(-1)) > rise(order[0]) + 0.3, 'le gaz emporte les légères');
  // A wall: out by its nearest side, and never through it.
  const wall = (p) => (p[0] > 0.2 ? 1 : 0); assert.ok(wayOut([0.2, 0.5, 0], h, wall)[0] < -0.9); assert.ok(wayOut([0, 0.5, 0], h, () => 0)[1] > 0.99);
  const right = Array.from({ length: plan.count }, (_, s) => s).find((s) => plan.data[s * 4] < 0.1 && plan.data[(plan.count + s) * 4] > 0.8); live(right, { solid: wall }, 3, (e) => { if (e.age >= 0) assert.ok(e.position[0] <= 0.2 + 1e-9, 'à travers le mur'); });
  for (const s of [0, 99]) { const t = burstTraits(s, radius); assert.ok(t.life >= BURST.lifeMin && t.life <= BURST.lifeMax && t.size > 0); }
  checks.push('gerbe de braises');

  // The GPU object on a double: slots after the ring, same passes, released once.
  const params = { ...DEFAULT_SOLID_FUEL, ...preset.solidFuel }, grid = createGridSpec('S', preset.worldHeight, preset.aspect), renderer = { compute() {} }, layout = buildCollapseLayout(grid, preset.solids, groups, params.woodLoad);
  const solver = new FlameSolver({ renderer, grid, solidFuel: { layout, params }, collapse: { layout, groups, puffs: collapsePuffs(groups.length, knocks, landing) } });
  const embers = new FlameEmbers({ renderer, solver, brushes: preset.brushes, params: preset.embers, burst: { plan, view: solver.collapseView } }), ring = emberCapacity(resolveEmbers(preset.embers));
  assert.equal(embers.capacity, ring + plan.count); for (let i = 0; i < 2000; i += 1) embers.step(DT); assert.ok(embers.u.birthStart.value < ring, 'les braises ordinaires restent dans leur anneau');
  embers.dispose(); embers.dispose();
  // A released group has a limit no wood reaches; the reset gives it its own back.

  solver.releaseGroup(-1); solver.releaseGroup(99); assert.ok(solver.released.every((v) => !v)); solver.releaseGroup(1); assert.deepEqual([...solver.released].indexOf(true), 1); solver.reset(); assert.ok(solver.released.every((v) => !v), 'relancer remet la maison debout'); solver.dispose();
}

// 5. A lost house: every group in turn, none before the end of the game.
{
  const run = new CabinRescue(preset.rescue), bad = { sound: 0.1, burning: 90, hottest: [0, 1, 0], fallen: [], fellAt: [] }, { ruin } = preset.rescue;
  assert.deepEqual(new Set(ruin.map((r) => r.group)), new Set(groups.map((g) => g.id)), 'toute la charpente vient'); assert.deepEqual(run.ruined(100), []);
  run.step(DT, 10, []); run.judge(bad, 10); assert.equal(run.view.phase, 'lost'); assert.deepEqual(run.ruined(10.1), []); const last = Math.max(...ruin.map((r) => r.after)); assert.equal(run.ruined(10 + last / 2).length > 0 && run.ruined(10 + last / 2).length < groups.length, true); assert.equal(run.ruined(10 + last).length, groups.length);
  const ok = new CabinRescue(preset.rescue); ok.step(DT, 10, []); ok.judge({ ...bad, sound: 0.95 }, 10); assert.deepEqual(ok.ruined(99), []);
  checks.push('fin de partie');
}
console.log(`core rubble PASS : ${checks.join(', ')}`);
