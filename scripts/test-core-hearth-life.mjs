// C177: a hearth left alone: pockets of sap, clock of the wood, fireplace mode. CPU only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SAP_SPARKS, birthSap, sapTraits } from '../src/core/embers/sap.ts';
import { stepThrown } from '../src/core/embers/burst.ts';
import { createEmberRandom, pcg } from '../src/core/embers/emberModel.ts';
import { foyerPreset } from '../src/core/foyer.ts';
import { FoyerSession } from '../src/core/foyerSession.ts';
import { HEARTHSIDE, SAP, SapPockets, WOOD_PACE, hearthsideSway, sapPlace } from '../src/core/hearthLife.ts';
import { getPreset } from '../src/core/presets.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { DEFAULT_SOLID_FUEL, resetWood, stepWoodCpu, woodBoxOf } from '../src/core/sim/solidFuel.ts';
import { rasterizeCombustible } from '../src/core/sim/solids.ts';
import { logFrame } from '../src/core/sim/woodWetness.ts';

const dt = 1 / 60, bois = getPreset('bois'), logs = foyerPreset(bois, 'buches');
const place = () => ({ point: [0, 0.2, 0], normal: [0, 1, 0] });
/** Times (s) of the pockets over `seconds`. */
const pops = (seconds, level, where = place, pockets = new SapPockets()) => { const at = []; for (let i = 0; i < seconds * 60; i += 1) if (pockets.step(dt, level, where)) at.push(i * dt); return at; };

test('sève : de temps en temps, jamais deux fois de suite, le même tirage à chaque fois', () => {
  const full = pops(600, 1), gaps = full.slice(1).map((t, i) => t - full[i]), mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  assert.ok(Math.min(...gaps) >= SAP.minGap - dt && Math.max(...gaps) <= SAP.maxGap + dt); assert.ok(mean > 7 && mean < 13, `${mean}`);
  assert.ok(full[0] >= SAP.first - dt); assert.deepEqual(pops(600, 1), full);
  assert.ok(pops(600, 0.3).length < full.length, 'a weak fire cracks less'); assert.equal(pops(600, SAP.quiet).length, 0);
  assert.equal(pops(60, 1, () => null).length, 0, 'no dry bark, no crack');
  const pockets = new SapPockets(), once = pops(60, 1, place, pockets); pockets.reset(); assert.deepEqual(pops(60, 1, place, pockets), once);
});
test('sève : un point de l’écorce, à l’air libre, jamais sur du bois mouillé', () => {
  const solids = logs.solids.filter((solid) => solid.combustible), frames = solids.map((solid) => logFrame(solid)), random = createEmberRandom(pcg(7)), seen = new Set(); let found = 0;
  for (let i = 0; i < 400; i += 1) {
    const spot = sapPlace(solids, random, 200); if (!spot) continue; found += 1;
    const far = frames.map(({ mid, axis, half, radius }) => { const d = spot.point.map((v, k) => v - mid[k]), a = Math.max(-half, Math.min(half, d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2])); return Math.hypot(...d.map((v, k) => v - axis[k] * a)) - radius; });
    const own = far.findIndex((d) => Math.abs(d) < 1e-6); assert.ok(own >= 0, 'on the bark'); seen.add(own);
    assert.ok(far.every((d, k) => k === own || d >= 0.02) && spot.point[1] >= 0.03 && Math.abs(Math.hypot(...spot.normal) - 1) < 1e-9);
  }
  assert.ok(found > 300 && seen.size === solids.length, `${found} ${[...seen]}`);
  assert.equal(sapPlace(solids, random, 200, () => 1), null); assert.equal(sapPlace([], random, 200), null);
  for (let i = 0; i < 100; i += 1) { const p = sapPlace(solids, random, 200, (log) => (log === 0 ? 1 : 0)); if (p) assert.ok(Math.abs(frames[0].radius - Math.hypot(...p.point.map((v, k) => { const f = frames[0], a = p.point.reduce((s, w, j) => s + (w - f.mid[j]) * f.axis[j], 0); return v - f.mid[k] - f.axis[k] * a; }))) > 1e-6, 'the wet log stays quiet'); }
});
test('sève : les étincelles partent du point, vers l’air, et meurent avant le claquement suivant', () => {
  const point = [0.1, 0.25, 0], normal = [1, 0, 0]; let strong = 0, weak = 0;
  for (let slot = 0; slot < SAP_SPARKS.count; slot += 1) {
    const traits = sapTraits(slot, 0.004), ember = birthSap(slot, 900, point, normal, 1); assert.ok(traits.life >= SAP_SPARKS.lifeMin && traits.life <= SAP_SPARKS.lifeMax && traits.life < SAP.minGap && traits.light >= 0 && traits.light <= 1);
    if (birthSap(slot, 900, point, normal, 0.4).age >= 0) weak += 1;
    if (ember.age < 0) continue; strong += 1;
    assert.ok(Math.hypot(...ember.position.map((v, k) => v - point[k])) < 0.02 && ember.velocity[0] > 0 && ember.temperature >= SAP_SPARKS.heatMin && ember.temperature <= SAP_SPARKS.heatMax);
    const fields = { velocity: () => [0, 0, 0], noise: () => [0, 0, 0], solid: () => 0, heat: () => 0 }, domain = { min: [-0.5, 0, -0.5], size: [1, 2, 1] };
    let live = ember, high = 0; for (let i = 0; i < 60 * 3; i += 1) { live = stepThrown(live, traits, traits.light, domain, 0.02, fields, 6, 300, dt); if (live.age >= 0) { assert.ok(live.position.every(Number.isFinite) && live.position[1] >= 0); high = Math.max(high, live.position[1]); } }
    assert.ok(live.age < 0, 'out before the next crack'); assert.ok(high < 2);
  }
  assert.ok(strong > weak && weak > 0, `${strong} ${weak}`);
});
test('temps du bois : ×1 identique à l’octet ; plus vite, il s’use autant plus, sans plus de flamme', () => {
  const grid = createGridSpec('S', logs.worldHeight), params = { ...DEFAULT_SOLID_FUEL, ...logs.solidFuel };
  const occupancy = rasterizeCombustible(grid, [0, 0, 0], logs.solids), box = woodBoxOf(grid.dims, occupancy), solid = Uint8Array.from(occupancy, (v) => (v > 127 ? 1 : 0)); assert.ok(box);
  const run = (steps, ...rate) => {
    const d = { dims: grid.dims, h: grid.cellSize, solid, heat: new Float32Array(grid.cellCount).fill(1), fuel: new Float32Array(grid.cellCount), box, wood: resetWood(box, params) };
    for (let i = 0; i < d.wood.length; i += 4) if (d.wood[i] > 0) d.wood[i + 1] = 0.9;
    const sum = (k) => { let s = 0; for (let i = k; i < d.wood.length; i += 4) s += d.wood[i]; return s; }, first = sum(0); let gas = 0;
    for (let i = 0; i < steps; i += 1) { stepWoodCpu(d, params, dt, undefined, undefined, undefined, null, [0, 0, 0], ...rate); gas += sum(2); }
    return { wood: d.wood, used: first - sum(0), gas: gas / steps };
  };
  assert.deepEqual(run(12, 1).wood, run(12).wood);
  const slow = run(120), fast = run(10, WOOD_PACE.fast); assert.ok(slow.used > 0 && slow.gas > 0);
  assert.ok(Math.abs(fast.used / slow.used - 1) < 0.1, `wood ${fast.used} / ${slow.used}`); assert.ok(Math.abs(fast.gas / slow.gas - 1) < 0.1, `gas ${fast.gas} / ${slow.gas}`);
});
test('temps du bois : l’horloge du foyer avance avec lui et s’arrête aux braises', () => {
  const session = new FoyerSession('buches', dt, () => ({ needsUpdate: false, dispose() {} })), preset = session.resolvePreset(bois, false, false);
  let time = 0; const run = (seconds) => { let steps = 0; for (; steps < seconds * 60; steps += 1) { const before = session.clock(time), rate = session.advanceWood(preset, dt, time); time += dt; assert.ok(Math.abs(session.clock(time) - before - rate * dt) < 1e-9); if (rate === 1 && session.woodPace === 1) break; } return steps / 60; };
  assert.equal(session.advanceWood(preset, dt, 0), 1); assert.equal(session.clock(3), 3);
  time = 40; session.setWoodPace(WOOD_PACE.fast); const took = run(60);
  assert.ok(took > 15 && took < 25, `${took} s until the embers`); assert.equal(session.woodPace, 1); assert.ok(session.hearthLevel(preset, time) <= WOOD_PACE.embers);
  for (const bad of [0, -3, NaN, Infinity]) { session.setWoodPace(bad); assert.equal(session.woodPace, 1); }
  assert.equal(session.advanceWood(getPreset('torche'), dt, time), 1, 'a scene without this wood ignores it');
});
test('cheminée : la caméra part du repos et bouge à peine', () => {
  assert.deepEqual(hearthsideSway(0), { turn: 0, rise: 0, dolly: 1 }); let last = hearthsideSway(0);
  for (let t = 0; t < 600; t += 0.1) { const s = hearthsideSway(t); assert.ok(Math.abs(s.turn) <= HEARTHSIDE.turn * Math.PI / 180 + 1e-9 && Math.abs(s.rise) <= HEARTHSIDE.rise * Math.PI / 180 + 1e-9 && Math.abs(s.dolly - 1) <= HEARTHSIDE.dolly + 1e-9); assert.ok(Math.abs(s.turn - last.turn) < 0.0015); last = s; }
});
