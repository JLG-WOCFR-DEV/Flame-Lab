// C203: the house to save — water kept by the walls, count of the standing wood, firebrands and end of the game, logs of the drawing. CPU only.
import assert from 'node:assert/strict';
import { CabinRescue, RESCUE, whereIsFire } from '../src/core/rescue.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { hasCabinLook, logGeometry } from '../src/core/render/cabinLook.ts';
import { buildCollapseLayout, effectiveSolid, emptyGroupStates, MAX_COLLAPSE_GROUPS } from '../src/core/sim/collapse.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { DEFAULT_SOLID_FUEL, resetWood, soakWood, stepWoodCpu } from '../src/core/sim/solidFuel.ts';
import { initialTally, readTallyRow, TALLY_BURNING, tallyWood } from '../src/core/sim/woodTally.ts';
import { MAX_BRUSHES } from '../src/core/sim/emitters.ts';
import { logFrame } from '../src/core/sim/woodWetness.ts';
import { createToolBrushes } from '../src/core/tools.ts';

const checks = [], DT = 1 / 60, close = (a, b, eps, text) => assert.ok(Math.abs(a - b) <= eps, `${text} : ${a} ≠ ${b}`);
const preset = getPreset('cabane'), params = { ...DEFAULT_SOLID_FUEL, ...preset.solidFuel };
assert.deepEqual(PRESETS.filter((p) => p.rescue).map((p) => p.id), ['cabane']);
assert.deepEqual(PRESETS.filter(hasCabinLook).map((p) => p.id), ['cabane']);

// 1. Water in the walls.
{
  assert.equal(DEFAULT_SOLID_FUEL.soakRate, 0, 'aucune autre recette ne garde d’eau');
  assert.ok(params.soakRate > 0);
  const soak = (water, o = {}) => soakWood(water, o.above ?? 0, o.down ?? false, o.faces ?? 1, o.jet ?? 0, o.heat ?? 0, params, DT);
  let water = 0; for (let i = 0; i < 60; i += 1) water = soak(water, { jet: 14 });
  assert.ok(water > 0.95 && water <= 1, `une seconde de jet trempe le mur (${water})`);
  assert.equal(soak(0, { jet: 14, faces: 0 }), 0, 'pas d’eau au cœur du bois');
  const minutes = (heat) => { let w = 1, t = 0; while (w > 0.3) { w = soak(w, { heat }); t += DT; } return t; };
  const calm = minutes(0), hot = minutes(1);
  assert.ok(calm > 60 && hot < 12, `sèche lentement à l’air, vite au feu (${calm.toFixed(0)} s, ${hot.toFixed(0)} s)`);
  // Running down keeps the amount: what leaves a cell enters the one below.
  const dry = { ...params, soakDry: 0, soakBoil: 0 }, top = soakWood(0.8, 0, true, 1, 0, 0, dry, DT), below = soakWood(0, 0.8, false, 1, 0, 0, dry, DT);
  close(top + below, 0.8, 1e-12, 'eau conservée en coulant'); assert.ok(below > 0);
  for (const jet of [0, 14, 1e6]) for (const heat of [0, 5]) for (const above of [0, 1]) { const w = soak(1, { jet, heat, above }); assert.ok(w >= 0 && w <= 1); }
  checks.push('eau des murs');
}

// 2. The count, on the real house in S.
const grid = createGridSpec('S', preset.worldHeight, preset.aspect), layout = buildCollapseLayout(grid, preset.solids, preset.collapse, params.woodLoad);
const whole = initialTally(layout, params.woodLoad), min = [-grid.worldSize[0] / 2, 0, -grid.worldSize[2] / 2];
const boxCell = (i) => { const [bx, by] = layout.box.dims; return [i % bx, Math.floor(i / bx) % by, Math.floor(i / (bx * by))]; };
const solidOf = (wood, states) => { const mask = effectiveSolid(grid.dims, layout, wood, states, params.erosionThreshold), [nx, ny] = grid.dims, o = layout.box.offset; return (i) => { const [x, y, z] = boxCell(i); return mask[x + o[0] + nx * (y + o[1] + ny * (z + o[2]))] > 0.5; }; };
const read = (wood, states = emptyGroupStates()) => readTallyRow(tallyWood(wood, layout, states, solidOf(wood, states)), layout, whole, min, grid.cellSize);
{
  const wood = resetWood(layout.box, params), fresh = read(wood);
  close(fresh.sound, 1, 1e-6, 'maison neuve'); assert.deepEqual([fresh.burning, fresh.hottest], [0, null]); assert.equal(fresh.fallen.length, MAX_COLLAPSE_GROUPS);
  // Fire on the right half of the front wall: the count finds it there.
  let lit = 0; for (let i = 0; i < wood.length / 4; i += 1) { const [x, y, z] = boxCell(i), at = [x, y, z].map((c, a) => min[a] + (layout.box.offset[a] + c + 0.5) * grid.cellSize); if (wood[i * 4] > 0 && !layout.groups[i * 4 + 2] && at[0] > 0.2 && at[2] > 0.35 && at[2] < 0.45) { wood[i * 4 + 2] = TALLY_BURNING * 2; wood[i * 4 + 3] = 0.5; lit += 1; } }
  const front = read(wood); assert.equal(front.burning, lit); assert.ok(front.hottest[0] > 0.2 && front.hottest[2] > 0.3 && front.hottest[2] < 0.5, `foyer situé (${front.hottest})`);
  assert.ok(front.sound < 1 && front.sound > 0.8, 'le bois noirci ne compte plus');
  const down = emptyGroupStates(); down[0] = { collapsed: 1, time: 3 }; const fell = read(resetWood(layout.box, params), down);
  assert.ok(fell.fallen[0] && !fell.fallen[1] && fell.sound < 0.95, 'un pan tombé est compté tombé et perdu');
  assert.deepEqual([fell.fellAt[0], fell.fellAt[1], fresh.fellAt[0]], [3, null, null], 'C209 : date de la chute');
  // Wet wood does not catch where dry wood does.
  const burnt = (m) => { const w = resetWood(layout.box, params), solid = new Uint8Array(grid.cellCount); layout.occupancy.forEach((v, i) => { solid[i] = v > 127 ? 1 : 0; });
    const domain = { dims: grid.dims, h: grid.cellSize, solid, heat: new Float32Array(grid.cellCount).fill(1.2), fuel: new Float32Array(grid.cellCount), box: layout.box, wood: w };
    for (let i = 0; i < 24; i += 1) stepWoodCpu(domain, params, 0.1, undefined, undefined, () => m); return read(w).burning; };
  const [dry, wet] = [burnt(0), burnt(1)]; assert.ok(dry > 200 && wet === 0, `mur sec ${dry} cellules en feu, mur trempé ${wet}`);
  checks.push('comptage du bois');
}

// 3. The rescue.
const calm = { sound: 0.9, burning: 0, hottest: null, fallen: [] }, fire = { ...calm, burning: 50, hottest: [0, 0.8, 0] };
const play = (tally, seconds, tools = () => []) => { const run = new CabinRescue(preset.rescue); let seen = 0, most = 0; for (let i = 0; i < seconds * 60; i += 1) { const t = i * DT, brushes = run.step(DT, t, tools(t)); seen += brushes.length; most = Math.max(most, brushes.length); if (i % 60 === 0) run.judge(tally(t), t); if (run.view.phase !== 'running') return { run, t, seen, most }; } return { run, t: seconds, seen, most }; };
{
  const { brands, pile } = preset.rescue, lastBrand = Math.max(...brands.map((b) => b.at));
  assert.ok(preset.brushes.some((b) => b.id === pile.id)); assert.ok(brands.every((b, i) => i === 0 || b.at > brands[i - 1].at));
  const half = grid.worldSize.map((s) => s / 2);
  for (const b of brands) assert.ok(Math.abs(b.point[0] + RESCUE.from[0]) < half[0] && Math.abs(b.point[2] + RESCUE.from[2]) < half[2] && b.point[1] + RESCUE.from[1] < grid.worldSize[1], 'le brandon part du domaine');
  const won = play(() => calm, 120);
  assert.equal(won.run.view.phase, 'won'); assert.ok(won.t > lastBrand + RESCUE.burns && won.t < lastBrand + RESCUE.burns + 6, `gagné après le dernier brandon (${won.t.toFixed(1)} s)`);
  assert.ok(won.seen > 0 && won.most + preset.brushes.length + 1 <= MAX_BRUSHES, 'il reste une place pour l’eau');
  assert.equal(won.run.view.brands, 0); assert.deepEqual(won.run.step(DT, 200, []), [], 'plus de brandon une fois fini');
  assert.equal(play(() => fire, 90).run.view.phase, 'running', 'tant que ça brûle, rien n’est gagné');
  assert.equal(play((t) => (t < 50 ? calm : { ...calm, fallen: [false, true] }), 60).run.view.phase, 'won');
  assert.equal(play((t) => (t < 20 ? fire : { ...fire, fallen: [false, true] }), 60).run.view.phase, 'lost', 'un pan tombé');
  assert.equal(play(() => ({ ...fire, sound: RESCUE.ruin - 0.01 }), 5).run.view.phase, 'lost', 'trop de bois perdu');
  // Same rescue, same firebrands.
  const path = () => { const run = new CabinRescue(preset.rescue), out = []; for (let i = 0; i < 900; i += 1) out.push(run.step(DT, i * DT, []).map((b) => [b.a, b.fuelRate])); return JSON.stringify(out); };
  assert.equal(path(), path());
  // Water on a landed firebrand puts it out; a flying one ignores it.
  const first = brands[0], jet = createToolBrushes('eau', { point: first.point, domainHeight: preset.worldHeight, cameraForward: [0, 0, -1] });
  const run = new CabinRescue(preset.rescue); for (let t = 0; t < first.at - 0.1; t += DT) run.step(DT, t, jet);
  assert.equal(run.step(DT, first.at - 0.05, jet).length, 1, 'en vol, l’eau ne l’arrête pas');
  let out = null; for (let t = first.at; t < first.at + 3; t += DT) if (run.step(DT, t, jet).length === 0) { out = t - first.at; break; }
  assert.ok(out !== null && out > 0.3 && out < 1.5, `éteint en ${out} s`);
  // The pile burns out by itself; before, the recipe is untouched.
  const pileRun = new CabinRescue(preset.rescue); pileRun.step(DT, 1, []); assert.equal(pileRun.source(preset.brushes), preset.brushes);
  pileRun.step(DT, pile.hold + pile.fade / 2, []); close(pileRun.source(preset.brushes)[0].fuelRate, preset.brushes[0].fuelRate / 2, 1e-9, 'le tas faiblit');
  pileRun.step(DT, pile.hold + pile.fade + 1, []); assert.equal(pileRun.source(preset.brushes)[0].enabled, false);
  // Held with nothing left to pour: the player is told.
  pileRun.step(DT, 60, [], true); assert.equal(pileRun.view.empty, true); pileRun.step(DT, 60, jet, true); assert.equal(pileRun.view.empty, false);
  assert.equal(whereIsFire([0, 0.3, -0.4], [2, 1, 2.4], 0.62), 'derrière'); assert.equal(whereIsFire([0.2, 0.3, 0.3], [2, 1, 2.4], 0.62), 'devant');
  assert.equal(whereIsFire([-0.4, 0.8, 0.3], [0, 1, 3], 0.62), 'sur le toit, à gauche'); assert.equal(whereIsFire([0.4, 0.3, 0.1], [0, 1, 3], 0.62), 'à droite');
  checks.push('sauvetage');
}

// 4. The drawn logs: closed, facing out, inside what the solver knows.
{
  for (const solid of preset.solids.filter((s) => s.combustible)) {
    const g = logGeometry(solid, 7), p = g.getAttribute('position'), n = g.getAttribute('normal'), index = g.index, frame = logFrame(solid); let volume = 0;
    for (let i = 0; i < p.count; i += 1) { const d = [p.getX(i), p.getY(i), p.getZ(i)].map((v, k) => v - frame.mid[k]), x = d[0] * frame.axis[0] + d[1] * frame.axis[1] + d[2] * frame.axis[2];
      assert.ok(Math.abs(x) <= frame.half + 1e-6 && Math.hypot(...d.map((v, k) => v - x * frame.axis[k])) <= solid.radius * 1.08 && Number.isFinite(n.getX(i))); }
    const v = (i) => { const k = index.getX(i); return [p.getX(k) - frame.mid[0], p.getY(k) - frame.mid[1], p.getZ(k) - frame.mid[2]]; };
    for (let i = 0; i < index.count; i += 3) { const [a, b, c] = [v(i), v(i + 1), v(i + 2)]; volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }
    close(volume / (Math.PI * solid.radius ** 2 * 2 * frame.half), 1, 0.08, 'volume positif du rondin'); g.dispose();
  }
  checks.push('rondins');
}
console.log(`core rescue PASS : ${checks.join(', ')}`);
