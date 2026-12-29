#!/usr/bin/env node
// C218: the grid that draws the fire of the approximate engine. Shapes, colours and bounded cost; no canvas, no beauty.
import assert from 'node:assert/strict';
import { FIELD_BUDGETS, FlameField, SPLAT_BUDGET, flameNoise, flameRamp } from '../src/core/approx/flameField.ts';
import { WoodBurnState } from '../src/core/approx/woodBurn.ts';
import { getPreset } from '../src/core/presets.ts';
import { createBrush } from '../src/core/sim/emitters.ts';

const LOOK = { grain: 60, fold: 0, gaps: 0, dirX: 0, dirY: -1, drift: 0, originX: 200, originY: 150, smoke: 60, warmth: 60 };
const WARM = { kelvinBase: 700, kelvinPerHeat: 1000 }, BLUE = [0.18, 0.38, 1];
const alpha = (f, x, y) => f.pixels[(Math.floor(y / f.cell) * f.width + Math.floor(x / f.cell)) * 4 + 3];
const box = (f, level = 40) => {
  let x0 = Infinity, x1 = -1, y0 = Infinity, y1 = -1;
  for (let y = f.y0; y < f.y1; y += 1) for (let x = f.x0; x < f.x1; x += 1) if (f.pixels[(y * f.width + x) * 4 + 3] > level) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1, x0, x1, y0, y1 };
};

// A tongue is long along its course, and thinner at its tip than at its foot.
{
  const f = new FlameField(400, 300); f.begin(0);
  f.tongue(200, 150, 0, -1, 90, 30, 0, 1, 0); f.shade(WARM, BLUE, LOOK);
  const up = box(f); assert.ok(up.h > up.w * 2, `debout : ${JSON.stringify(up)}`);
  const row = (share) => { const y = Math.round(up.y0 + up.h * share); let n = 0; for (let x = up.x0; x <= up.x1; x += 1) if (f.pixels[(y * f.width + x) * 4 + 3] > 40) n += 1; return n; };
  assert.ok(row(0.12) < row(0.7) * 0.75, `pointe ${row(0.12)}, pied ${row(0.7)}`);
  f.begin(0); f.tongue(200, 150, 1, 0, 90, 30, 0, 1, 0); f.shade(WARM, BLUE, LOOK);
  const flat = box(f); assert.ok(flat.w > flat.h * 2, 'une langue couchée suit sa vitesse');
  // Two neighbours that curl apart leave two tips.
  f.begin(0); f.tongue(200, 150, 0, -1, 90, 24, 0.9, 1, 0); f.tongue(200, 150, 0, -1, 90, 24, -0.9, 1, 0); f.shade(WARM, BLUE, LOOK);
  const pair = box(f), y = Math.round(pair.y0 + pair.h * 0.12) * f.cell + 1;
  const spots = []; for (let x = 100; x < 300; x += f.cell) spots.push(alpha(f, x, y) > 40);
  assert.equal(spots.filter((on, i) => on && !spots[i - 1]).length, 2, 'deux pointes');
}

// The box of a tongue never cuts it, whatever its course and its curl.
for (let turn = 0; turn < 24; turn += 1) for (const bend of [-0.75, -0.3, 0, 0.4, 0.75]) {
  const f = new FlameField(400, 300), a = turn * Math.PI / 12; f.begin(0); f.tongue(200, 150, Math.cos(a), Math.sin(a), 80, 26, bend, 1, 0);
  for (let y = f.y0; y < f.y1; y += 1) for (let x = f.x0; x < f.x1; x += 1) if (x === f.x0 || x === f.x1 - 1 || y === f.y0 || y === f.y1 - 1) assert.ok(f.fire[y * f.width + x] < 0.02, `coupée : ${turn} ${bend}`);
}

// The noise folds the picture and opens gaps; it moves with the gas and stands still without it.
{
  const shot = (look) => { const f = new FlameField(400, 300); f.begin(0); f.tongue(200, 160, 0, -1, 140, 110, 0, 0.6, 0); f.shade(WARM, BLUE, { ...LOOK, ...look }); return f.pixels.slice(); };
  const smooth = shot({}), folded = shot({ gaps: 0.8, fold: 25 }), later = shot({ gaps: 0.8, fold: 25, drift: 30 });
  const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 1) if (Math.abs(a[i] - b[i]) > 12) n += 1; return n / a.length; };
  assert.ok(differ(smooth, folded) > 0.05); assert.ok(differ(folded, later) > 0.02);
  assert.deepEqual(folded, shot({ gaps: 0.8, fold: 25 }), 'même entrée, même image');
}

// Dark red rim, pale core, never brighter then darker.
{
  const ramp = flameRamp(WARM), at = (i) => [...ramp.slice(i * 3, i * 3 + 3)], last = ramp.length / 3 - 1;
  assert.deepEqual(at(0), [0, 0, 0]);
  for (let i = 1; i <= last; i += 1) assert.ok(at(i)[0] >= at(i - 1)[0] && at(i)[1] >= at(i - 1)[1], `rampe ${i}`);
  const rim = at(12), core = at(last);
  assert.ok(rim[0] > rim[1] * 1.6 && rim[2] < 40, `bord ${rim}`); assert.ok(core[0] > 240 && core[1] > 200 && core[2] < core[1], `cœur ${core}`);
  assert.notDeepEqual([...flameRamp({ kelvinBase: 1500, kelvinPerHeat: 350 })], [...ramp], 'la palette change la rampe');
  for (const channel of Object.values(flameNoise())) assert.ok(channel.every(Number.isFinite));
}

// Bounded whatever the zoom, nothing outside the grid, and off-screen or broken input is ignored.
{
  for (const budget of FIELD_BUDGETS) { const f = new FlameField(1920, 1080, budget); assert.ok(f.width * f.height <= budget * 1.03, `${budget} : ${f.width * f.height}`); }
  const f = new FlameField(1280, 800), area = 280 * 4 * 380 * 380; f.begin(area);
  assert.ok(area / (f.cell * f.cell) <= SPLAT_BUDGET * 1.01, 'gros plan : grille plus grosse'); const coarse = f.cell; f.begin(0); assert.ok(f.cell < coarse / 4, 'puis fine à nouveau');
  f.tongue(-900, 50, 1, 0, 40, 20, 0.3, 1, 0); f.tongue(1270, 790, 0.6, 0.8, 300, 200, -0.4, 1, 0.3); f.puff(0, 0, 200, 0.5); f.puff(5000, 5000, 100, 0.5);
  f.shade(WARM, BLUE, { ...LOOK, gaps: 0.8, fold: 60, drift: 1e5, dirX: 0.6, dirY: -0.8 });
  assert.ok(f.x0 >= 0 && f.y0 >= 0 && f.x1 <= f.width && f.y1 <= f.height);
  for (const at of [0, 1, 2]) assert.ok([f.fire, f.smoke, f.blue][at].every(Number.isFinite));
  const empty = new FlameField(300, 200); empty.begin(0); empty.shade(WARM, BLUE, LOOK); assert.ok(empty.pixels.every((v) => v === 0), 'rien à montrer, rien de montré');
}

// C222: depth occlusion by capsules and convex polygons, zero fold leak, and O(1) ember test.
{
  const f = new FlameField(400, 300);
  const maxAlphaRow = (y, x0, x1) => {
    let best = 0;
    for (let x = x0; x <= x1; x += f.cell) best = Math.max(best, alpha(f, x, y));
    return best;
  };
  // Tongue behind a capsule (depth 3.0 vs capsule depth 2.0): masked even with strong fold.
  f.begin(0);
  f.occludeCapsule(100, 150, 2.0, 28, 300, 150, 2.0, 28, 0.08);
  f.tongue(200, 150, 0, -1, 110, 40, 0, 1.0, 0, 3.0, 0.03);
  f.shade(WARM, BLUE, { ...LOOK, gaps: 0.8, fold: 22, depthFeather: 0.03 });
  assert.equal(maxAlphaRow(150, 150, 250), 0, 'langue derrière une capsule masquée même avec pliage');
  assert.ok(maxAlphaRow(85, 160, 240) > 40, 'langue visible au-dessus de la capsule');
  assert.equal(f.isOccluded(200, 150, 3.0, 0.01), true);
  assert.equal(f.isOccluded(200, 150, 1.2, 0.01), false);
  assert.equal(f.isOccluded(10, 10, 5.0, 0.01), false);

  // Tongue in front of the same capsule (depth 1.2 vs capsule depth 2.0): fully visible.
  f.begin(0);
  f.occludeCapsule(100, 150, 2.0, 28, 300, 150, 2.0, 28, 0.08);
  f.tongue(200, 150, 0, -1, 110, 40, 0, 1.0, 0, 1.2, 0.03);
  f.shade(WARM, BLUE, { ...LOOK, gaps: 0.8, fold: 22, depthFeather: 0.03 });
  assert.ok(maxAlphaRow(150, 160, 240) > 120, 'langue devant la capsule pleinement visible');

  // Convex polygon occlusion (box face / wall / pillar).
  f.begin(0);
  f.occludePolygon([150, 110, 1.5, 250, 110, 1.5, 250, 190, 1.5, 150, 190, 1.5], 4);
  f.tongue(200, 150, 0, -1, 120, 40, 0, 1.0, 0, 2.6, 0.03);
  f.shade(WARM, BLUE, { ...LOOK, gaps: 0.5, fold: 18, depthFeather: 0.03 });
  assert.equal(maxAlphaRow(150, 160, 240), 0, 'langue derrière un polygone masquée');
  assert.ok(maxAlphaRow(70, 160, 240) > 40, 'haut de la langue visible au-dessus du polygone');
  assert.equal(f.isOccluded(200, 150, 2.6, 0.01), true);
  assert.equal(f.isOccluded(200, 150, 1.0, 0.01), false);
}

// C222: RCAS 5-taps edge-adaptive sharpening stays halo-free, preserves transparent cells, and boosts contrast between tongues.
{
  const run = (sharpen) => {
    const f = new FlameField(400, 300);
    f.begin(0);
    f.tongue(178, 160, 0, -1, 90, 28, 0, 1.1, 0);
    f.tongue(222, 160, 0, -1, 90, 28, 0, 1.1, 0);
    f.shade(WARM, BLUE, { ...LOOK, sharpen });
    return { f, px: f.pixels.slice() };
  };
  const soft = run(0), crisp = run(0.8);
  assert.ok(crisp.px.every(Number.isFinite));
  for (let i = 3; i < soft.px.length; i += 4) if (soft.px[i] === 0) assert.equal(crisp.px[i], 0, 'alpha nul préservé');
  let white = 0, diffCount = 0;
  for (let i = 0; i < soft.px.length; i += 4) {
    if (crisp.px[i] === 255 && crisp.px[i + 1] === 255 && crisp.px[i + 2] === 255) white += 1;
    if (Math.abs(crisp.px[i] - soft.px[i]) > 0 || Math.abs(crisp.px[i + 1] - soft.px[i + 1]) > 0) diffCount += 1;
  }
  assert.equal(white, 0, 'aucun bloc blanc introduit par RCAS');
  assert.ok(diffCount > 0, 'RCAS modifie réellement les bords internes');
}

// C222: deterministic CPU wood consumption, water quench, neighbour propagation, and exact reset.
{
  const bois = getPreset('bois');
  const burn = new WoodBurnState(bois);
  assert.equal(burn.woodCount, 3);
  const start = burn.summary();
  assert.equal(start.meanFuel, 1); assert.equal(start.meanChar, 0);
  const dt = 1 / 60;
  for (let i = 0; i < 120; i += 1) burn.step(dt, bois.brushes, bois.worldHeight, undefined, i * dt);
  const t2 = burn.summary();
  assert.ok(t2.meanFuel > 0.94 && t2.meanChar < 0.15, `t=2s : ${JSON.stringify(t2)}`);
  for (let i = 120; i < 1800; i += 1) burn.step(dt, bois.brushes, bois.worldHeight, undefined, i * dt);
  const t30 = burn.summary();
  assert.ok(t30.meanChar > 0.35 && t30.meanFuel < 0.88 && t30.meanEmber > 0.4, `t=30s : ${JSON.stringify(t30)}`);
  assert.ok(burn.fireScale(0) <= 1 && burn.fireScale(0) >= 0.5);
  const water = createBrush('outil-eau', { kind: 'quench', shape: 'sphere', a: [0, 0.08, 0], radius: 0.45, softness: 0.15 });
  for (let i = 0; i < 120; i += 1) burn.step(dt, [...bois.brushes, water], bois.worldHeight, undefined, 30 + i * dt);
  const wet = burn.summary();
  assert.ok(wet.meanWet > 0.5 && wet.meanEmber < t30.meanEmber * 0.4, `eau : ${JSON.stringify(wet)}`);
  burn.reset();
  assert.deepEqual(burn.summary(), start, 'reset exact de la combustion');

  // Cabane: stone base stays non-combustible (-1), heat spreads to adjacent wall logs.
  const cabane = getPreset('cabane');
  const cb = new WoodBurnState(cabane);
  assert.equal(cb.fuel[0], -1, 'socle en pierre non combustible');
  for (let i = 0; i < 1800; i += 1) cb.step(dt, cabane.brushes, cabane.worldHeight, undefined, i * dt);
  let charredLogs = 0;
  for (let i = 1; i < cabane.props.length; i += 1) if (cb.char[i] > 0.15) charredLogs += 1;
  assert.ok(charredLogs >= 4, `propagation cabane : ${charredLogs} rondins carbonisés`);
}
console.log('core-approx-field: PASS — stretched/pointed tongues, occlusion, RCAS, wood burn, folds, blackbody rim to core, bounded grid. No picture judged.');
