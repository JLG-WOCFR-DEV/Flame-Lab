// C215: the small things one sees (twigs, can, boards, fine grids), CPU side (no GPU, no DOM).
import assert from 'node:assert/strict';
import test from 'node:test';
import { foyerPreset } from '../src/core/foyer.ts';
import { kindlingBrush } from '../src/core/lighting.ts';
import { PRESETS, getPreset } from '../src/core/presets.ts';
import { kindlingTwigs, twigLine } from '../src/core/render/kindlingLook.ts';
import { emptySweep, smoothLine, sweep } from '../src/core/render/sweep.ts';
import { wateringCan } from '../src/core/render/wateringCan.ts';
import { GRID_TIERS, createGridSpec } from '../src/core/sim/gridSpec.ts';
import { onFinerCells } from '../src/core/sim/solidFuel.ts';

const logs = foyerPreset(getPreset('bois'), 'buches');

test('grilles : S et M gardent les réglages des bûches, L et XL chauffent aussi vite, sans gaz de plus (C243)', () => {
  const cell = (tier) => createGridSpec(tier, logs.worldHeight, logs.aspect).cellSize;
  assert.equal(cell('M'), logs.woodCell, 'réglé en M');
  for (const tier of GRID_TIERS) {
    const own = onFinerCells(logs.solidFuel, cell(tier), logs.woodCell), ratio = Math.max(1, logs.woodCell / cell(tier));
    if (ratio === 1) { assert.equal(own, logs.solidFuel, tier); continue; }
    // One layer of cells: the gas of a square metre of wood is yield × thickness; the vented logs ask for none of it.
    assert.ok(Math.abs(own.fuelYield * cell(tier) / (logs.solidFuel.fuelYield * logs.woodCell) - 1) < 1e-9, tier);
    assert.deepEqual(onFinerCells(logs.solidFuel, cell(tier), logs.woodCell, logs.finerGas), { ...own, fuelYield: logs.solidFuel.fuelYield });
    assert.ok(own.heatUpRate > logs.solidFuel.heatUpRate && own.heatUpRate < 1); assert.equal(own.pyrolysisRate, logs.solidFuel.pyrolysisRate);
  }
  assert.equal(logs.finerGas, 0);
  assert.ok(onFinerCells(logs.solidFuel, 1e-4, logs.woodCell).fuelYield <= 2 * logs.solidFuel.fuelYield, 'borné');
  for (const preset of PRESETS) {
    if (preset.id === 'cabane') assert.equal(preset.woodCell, createGridSpec('M', preset.worldHeight, preset.aspect).cellSize, 'cabane réglée en M (C218b)');
    else assert.equal(preset.woodCell, undefined, preset.id);
  }
});

test('petit bois : pas deux brindilles pareilles, tordues, au-dessus du sol', () => {
  const twigs = kindlingTwigs(), long = twigs.map(({ from, to }) => Math.hypot(...to.map((v, i) => v - from[i])));
  assert.ok(new Set(twigs.map((t) => t.radius.toFixed(5))).size > twigs.length * 0.7); assert.ok(Math.max(...long) > 2.5 * Math.min(...long));
  assert.ok(twigs.filter((t) => t.pale === 0).length > twigs.filter((t) => t.pale === 1).length * 2, 'surtout des branches');
  let bent = 0;
  twigs.forEach((twig, k) => {
    const line = twigLine(twig, k * 41 + 700); assert.ok(line.flat().every(Number.isFinite)); assert.ok(line.every((p) => p[1] > 0.003 && p[1] < 0.2), String(k));
    const way = line.slice(1).reduce((sum, p, i) => sum + Math.hypot(...p.map((v, a) => v - line[i][a])), 0); if (twig.pale === 0 && way > long[k] * 1.01) bent += 1;
    assert.deepEqual(twigLine(twig, k * 41 + 700), line);
  });
  assert.ok(bent > 10, `${bent} tordues`);
});

test('tubes : faces tournées vers le dehors, bouts fermés', () => {
  for (const line of [smoothLine([[0, 0, 0], [0.02, 0.1, 0], [0.1, 0.12, 0.05]], 6), [[0, 0, 0], [0.3, 0, 0]], [[0, 0, 0], [0, 0.3, 0]]]) {
    const s = emptySweep(); sweep(s, line, () => 0.01, 9);
    const p = (i) => [0, 1, 2].map((a) => s.spine[i * 3 + a] + s.offset[i * 3 + a]);
    let volume = 0;
    for (let i = 0; i < s.index.length; i += 3) {
      const [a, b, c] = [p(s.index[i]), p(s.index[i + 1]), p(s.index[i + 2])], u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], own = [0, 1, 2].map((k) => s.normal[s.index[i] * 3 + k]);
      if (Math.hypot(...n) > 1e-9) assert.ok(n[0] * own[0] + n[1] * own[1] + n[2] * own[2] > 0, `face ${i / 3}`);
      volume += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
    }
    const length = line.slice(1).reduce((sum, q, i) => sum + Math.hypot(...q.map((v, k) => v - line[i][k])), 0), round = 9 / 2 * Math.sin(2 * Math.PI / 9) * 0.01 ** 2 * length;
    assert.ok(Math.abs(volume / round - 1) < 0.05, 'solide fermé');
  }
});

test('arrosoir : taille réelle, la pomme à l’origine, le corps en arrière', () => {
  const can = wateringCan(), low = [9, 9, 9], high = [-9, -9, -9]; let points = 0;
  for (const mesh of can.group.children) { const at = mesh.geometry.getAttribute('position'); points += at.count; for (let i = 0; i < at.count; i += 1) [at.getX(i), at.getY(i), at.getZ(i)].forEach((v, a) => { const w = v + mesh.position.getComponent(a); assert.ok(Number.isFinite(w)); low[a] = Math.min(low[a], w); high[a] = Math.max(high[a], w); }); }
  assert.ok(high[0] < 0.03 && low[0] > -0.37 && low[0] < -0.3, `${low[0]}…${high[0]}`); assert.ok(high[1] - low[1] < 0.25 && Math.abs(high[2] + low[2]) < 0.01); assert.ok(points < 6000, `${points} points`);
  can.dispose(); can.dispose();
});

test('prise : le gaz arrive peu à peu, puis en entier', () => {
  const source = logs.brushes[0], rate = (g) => kindlingBrush(source, g).fuelRate / source.fuelRate;
  assert.ok(rate(0.02) < 0.25 && rate(0.02) > 0); assert.ok(rate(0.2) > 1.5); for (let g = 0.02; g < 0.98; g += 0.02) assert.ok(rate(g + 0.02) >= rate(g));
  assert.equal(kindlingBrush(source, 1), source);
});
