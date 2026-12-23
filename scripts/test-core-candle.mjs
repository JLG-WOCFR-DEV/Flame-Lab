// C202: the wick of the candle (breath, smoke, relight, water) and the drawing's geometry, CPU only.
import assert from 'node:assert/strict';
import { CANDLE_WICK, CandleWick, SMOULDER } from '../src/core/candle.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { candleWall } from '../src/core/render/candleLook.ts';
import { DEFAULT_COMBUSTION, reactCell } from '../src/core/sim/combustion.ts';
import { WetFuel } from '../src/core/sim/emitters.ts';
import { createToolBrushes } from '../src/core/tools.ts';

const checks = [], DT = 1 / 60;
const preset = getPreset('bougie'), h = preset.worldHeight;
assert.deepEqual(PRESETS.filter((p) => p.candle).map((p) => p.id), ['bougie'], 'une seule recette a une mèche');

/** A wick and its clock; `run` holds the same tools for some seconds and returns when the state changed. */
function candle() {
  const wick = new CandleWick(preset.brushes, h);
  let time = 5;
  return {
    wick, get time() { return time; },
    tool: (id, at = wick.point) => createToolBrushes(id, { point: at, domainHeight: h, cameraForward: [0, 0, -1] }),
    run(seconds, tools = []) {
      const before = wick.lit; let at = null;
      for (let i = 0; i < Math.round(seconds / DT); i += 1) { time += DT; wick.step(DT, time, tools); if (at === null && wick.lit !== before) at = (i + 1) * DT; }
      return at;
    },
  };
}
const above = (wick, share, aside = 0) => [wick.point[0] + aside * h, wick.point[1] + share * h, wick.point[2]];

// 1. Untouched, the recipe is the recipe: the very same array, no brush changed.
{
  const c = candle(); c.run(4);
  assert.equal(c.wick.brushes, preset.brushes); assert.equal(c.wick.step(DT, 20, []), false); assert.equal(c.wick.ember(20), 1);
  for (const id of ['eau', 'gaz', 'etincelle', 'lance']) { c.run(1, c.tool(id)); assert.equal(c.wick.lit, true, id); }
  assert.equal(c.wick.brushes, preset.brushes);
  checks.push('sans souffle, les pinceaux de la recette sont rendus tels quels');
}
// 2. A short breath bends, a held one puts out; elsewhere it does nothing.
{
  const c = candle(), full = c.wick.brushes[1].fuelRate;
  c.run(CANDLE_WICK.blowOut * 0.6, c.tool('souffle')); assert.equal(c.wick.lit, true);
  assert.ok(c.wick.brushes[1].fuelRate < full * 0.75, 'la flamme faiblit sous le souffle');
  c.run(0.5); assert.equal(c.wick.brushes, preset.brushes, 'et se reprend');
  const out = c.run(2, c.tool('souffle')); assert.ok(out >= CANDLE_WICK.blowOut - 1e-9 && out < 0.5, `éteinte en ${out} s`);
  const far = candle(); assert.equal(far.run(3, far.tool('souffle', above(far.wick, 0, 0.3))), null, 'à côté : rien');
  checks.push(`souffle bref : la flamme plie ; tenu ${out.toFixed(2)} s : elle s’éteint`);
}
// 3. Smoke: one brush in the slot of the recipe, never a flame, then nothing.
{
  const c = candle(); c.run(0.5, c.tool('souffle')); c.run(0.5);
  const [smoke, rest] = c.wick.brushes;
  assert.equal(c.wick.brushes.length, preset.brushes.length); assert.equal(smoke.enabled, true); assert.equal(rest.enabled, false);
  assert.ok([...smoke.direction, smoke.fuelRate, smoke.radius].every(Number.isFinite) && smoke.fuelRate > 0);
  // The kernel's mirror: fed for a second, the gas of the smouldering wick makes soot and only cools.
  const own = { ...DEFAULT_COMBUSTION, ...preset.combustion, ...SMOULDER };
  let cell = { fuel: 0, heat: 0, soot: 0, reaction: 0 };
  for (let i = 0; i < 60; i += 1) { cell = reactCell({ ...cell, fuel: cell.fuel + smoke.fuelRate * DT, heat: Math.max(cell.heat, smoke.heat) }, own, DT); assert.ok(cell.heat <= smoke.heat + 1e-9, 'la fumée ne chauffe pas'); }
  assert.ok(cell.soot > 1 && cell.fuel < 2, `suie ${cell.soot}, gaz ${cell.fuel}`);
  assert.ok(c.wick.ember(c.time) > 0.3 && c.wick.ember(c.time) < 1);
  c.run(CANDLE_WICK.smoke); assert.equal(c.wick.smoking(c.time), false); assert.ok(c.wick.brushes.every((b) => !b.enabled)); assert.ok(c.wick.ember(c.time) < 0.05);
  checks.push('la mèche soufflée fume sans chauffer, sa braise pâlit, puis plus rien');
}
// 4. Relight: through the smoke while it rises, on the wick only afterwards; cold gas never lights.
{
  const blown = (wait) => { const c = candle(); c.run(0.5, c.tool('souffle')); c.run(wait); return c; };
  for (const [wait, share, aside, tool, expected] of [
    [1, 0.12, 0, 'etincelle', true], [1, 0.12, 0, 'lance', true], [1, 0, 0, 'etincelle', true], [1, 0.12, 0.12, 'etincelle', false],
    [1, 0.4, 0, 'etincelle', false], [1, 0, 0, 'gaz', false], [1, 0, 0, 'eau', false], [8, 0.12, 0, 'etincelle', false], [8, 0, 0, 'etincelle', true],
  ]) {
    const c = blown(wait); c.run(0.2, c.tool(tool, above(c.wick, share, aside)));
    assert.equal(c.wick.lit, expected, `${tool} à ${share} h, ${wait} s après`);
  }
  const c = blown(1); assert.equal(c.wick.light(c.time), true); assert.equal(c.wick.light(c.time), false);
  c.run(DT); assert.ok(c.wick.brushes[1].fuelRate < preset.brushes[1].fuelRate * 0.4, 'elle repart petite');
  c.run(CANDLE_WICK.growth); assert.equal(c.wick.brushes, preset.brushes, 'puis retrouve la recette');
  checks.push('une flamme dans la fumée rallume la mèche ; fumée finie, il faut la toucher');
}
// 5. Water, button, reset, replay.
{
  const c = candle(); c.wick.drown(); c.run(DT);
  assert.equal(c.wick.lit, false); assert.equal(c.wick.smoking(c.time), false); assert.equal(c.wick.ember(c.time), 0); assert.ok(c.wick.brushes.every((b) => !b.enabled));
  assert.equal(c.wick.blow(), false, 'rien à souffler'); c.wick.reset(); assert.equal(c.wick.lit, true); assert.equal(c.wick.brushes, preset.brushes);
  assert.equal(c.wick.blow(), true); assert.equal(c.wick.puffing, true);
  let steps = 0; while (c.wick.puffing && steps < 600) { c.run(DT, c.tool('souffle')); steps += 1; }
  assert.equal(c.wick.lit, false, 'le souffle du bouton suffit');
  const trace = () => { const w = candle(), out = []; for (const [s, id] of [[0.2, 'souffle'], [0.3], [0.6, 'souffle'], [1], [0.1, 'etincelle'], [1]]) { w.run(s, id ? w.tool(id) : []); out.push(JSON.stringify(w.wick.brushes)); } return out; };
  assert.deepEqual(trace(), trace(), 'même histoire, mêmes pinceaux');
  checks.push('noyée : ni fumée ni braise ; remise à zéro et rejeu identiques');
}
// 5b. The last drops wet a wick again; dried, the source is the recipe's own brush and the steam stays.
{
  const c = candle(), wet = new WetFuel(), body = preset.brushes[1], water = c.tool('eau');
  assert.equal(wet.effective(body), body); wet.dry(); assert.equal(wet.revision, 0, 'rien à sécher');
  for (let i = 0; i < 12; i += 1) wet.apply(body, water, h, DT, 5 + i * DT);
  assert.ok(wet.effective(body).fuelRate < body.fuelRate); const steam = wet.steam.length; assert.ok(steam > 0);
  wet.dry(); assert.equal(wet.effective(body), body); assert.equal(wet.steam.length, steam);
  assert.equal(wet.apply(body, [], h, DT, 6), body);
  checks.push('une mèche séchée retrouve toute sa flamme');
}
// 6. The wall is closed and finite, and stays above the solid that holds the light's reading point.
{
  const wall = candleWall(preset.candle);
  let crest = 0;
  for (let ring = 0; ring < wall.rings; ring += 1) for (let s = 0; s < 64; s += 1) {
    const at = wall.at(ring, s / 64 * Math.PI * 2); assert.ok(at.every(Number.isFinite));
    assert.ok(Math.hypot(at[0], at[2]) < preset.candle.radius * 1.2); crest = Math.max(crest, at[1]);
  }
  assert.ok(Math.abs(crest - preset.candle.rim) < 0.002);
  const solid = preset.solids[0]; assert.ok(solid.b[1] + solid.radius < preset.candle.pool, 'le bassin est au-dessus du solide');
  const tip = preset.candle.wick.at(-1), body = preset.brushes.at(-1);
  assert.ok(Math.hypot(tip[0] - body.a[0], tip[1] - body.a[1], tip[2] - body.a[2]) < 0.006, 'la mèche est dans la flamme');
  checks.push('cire fermée et finie, mèche dans la flamme');
}
console.log(`core candle PASS\n- ${checks.join('\n- ')}`);
