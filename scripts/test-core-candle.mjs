// C202, C207: the wick of the candle (breath, smoke, relight, water), its wax that melts and the drawn surfaces, CPU only.
import assert from 'node:assert/strict';
import { CANDLE_WICK, CandleWick, SMOULDER } from '../src/core/candle.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { CANDLE_MELT, CandleMelt, wickPoint } from '../src/core/candleMelt.ts';
import { CandleShape } from '../src/core/render/candleShape.ts';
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
// 6. C207: the wax. Whole life in calm air: it sinks steadily, spills on several sides, stays finite and bounded, and ends.
const calm = { burning: true, lean: [0, 0], heats: [] }, spec = preset.candle;
const burn = (melt, seconds, air = calm) => { for (let i = 0; i < Math.round(seconds / DT); i += 1) melt.step(DT, air); return melt; };
const low = (melt) => Math.min(...melt.rim), high = (melt) => Math.max(...melt.rim), amount = (field) => field.reduce((a, b) => a + b, 0);
{
  const melt = new CandleMelt(spec); assert.equal(melt.level, spec.pool); assert.ok(Math.abs(high(melt) - spec.rim) < 0.002 && low(melt) > spec.pool - 0.002);
  assert.ok(melt.born > 0 && amount(melt.coat) > 0, 'elle apparaît déjà coulée');
  const notches = new Set(); let life = 0, last = melt.level;
  while (!melt.spent && life < 600) {
    burn(melt, 1); life += 1; if (melt.spilling >= 0) notches.add(Math.floor(melt.spilling / CANDLE_MELT.sectors * 8));
    assert.ok(melt.level < last, 'le bassin descend'); last = melt.level;
    assert.ok(low(melt) > melt.level - 0.0012, 'le bord retient le bassin'); assert.ok(high(melt) < melt.level + 0.006);
  }
  assert.ok(life > 200 && life < 330, `une vie de ${life} s`); assert.ok(notches.size >= 3, `coule de ${notches.size} côtés`);
  assert.ok(melt.runs.length < 12 && [...melt.coat].every((v) => v >= 0 && v <= CANDLE_MELT.thick + 1e-9) && [...melt.fresh].every((v) => v >= 0 && v <= 1));
  assert.ok(amount(melt.foot) > 0, 'la cire atteint la coupelle'); assert.equal(melt.vigor, 0);
  const revision = melt.revision; burn(melt, 200, { ...calm, burning: false }); assert.equal(melt.liquid, 0); assert.ok([...melt.fresh].every((v) => v === 0)); assert.equal(melt.runs.length, 0);
  const still = melt.revision; assert.ok(still > revision); burn(melt, 1, { ...calm, burning: false }); assert.equal(melt.revision, still, 'froide, plus rien ne bouge ni ne se redessine');
  melt.reset(); const fresh = new CandleMelt(spec); burn(melt, 40); burn(fresh, 40);
  for (const field of ['rim', 'coat', 'fresh', 'foot']) assert.deepEqual(melt[field], fresh[field], `remise à neuf identique : ${field}`);
  assert.deepEqual(melt.runs, fresh.runs); assert.equal(melt.level, fresh.level);
  checks.push(`cire : ${life} s de vie, coule de ${notches.size} côtés sur 8, fige, repart à neuf à l’identique`);
}
// 7. The side the flame leans to, or a torch held near, melts first; elsewhere nothing changes much.
{
  const side = (melt, sign) => { let sum = 0, count = 0; for (let i = 0; i < CANDLE_MELT.sectors; i += 1) { const c = Math.cos(i / CANDLE_MELT.sectors * Math.PI * 2) * sign; if (c > 0.8) { sum += melt.rim[i] - melt.level; count += 1; } } return sum / count; };
  const still = burn(new CandleMelt(spec), 15), windy = burn(new CandleMelt(spec), 15, { ...calm, lean: [0.6, 0] });
  assert.ok(side(windy, 1) < side(still, 1) - 0.0002, 'le côté du vent fond');
  const torch = burn(new CandleMelt(spec), 1.5, { ...calm, heats: [{ at: [-spec.radius, spec.rim, 0], reach: 0.008 }] });
  assert.ok(side(torch, -1) < side(burn(new CandleMelt(spec), 1.5), -1) - 0.0004, 'la flamme de l’outil fond le bord');
  checks.push('le bord fond du côté du vent et sous la flamme d’un outil');
}
// 8. The wick carries the flame down, then starves it; blown, it stays where the wax left it.
{
  const c = candle(), melt = burn(new CandleMelt(spec), 60), first = c.wick.point, tip = melt.wickAt(0.85), start = melt.firstWickAt(0.85);
  const shift = [tip[0] - start[0], tip[1] - start[1], tip[2] - start[2]]; c.wick.carry(shift, 1); c.run(DT);
  assert.ok(Math.abs(c.wick.point[1] - first[1] - shift[1]) < 1e-12 && shift[1] < -0.008); assert.ok(Math.abs(c.wick.brushes[1].b[1] - preset.brushes[1].b[1] - shift[1]) < 1e-12);
  c.wick.carry(shift, 0.4); c.run(DT); const weak = c.wick.brushes[1].fuelRate; assert.ok(weak < preset.brushes[1].fuelRate * 0.7 && weak > 0, 'elle baisse');
  c.wick.carry(shift, 0); c.run(DT); assert.equal(c.wick.lit, false); assert.equal(c.wick.smoking(c.time), true, 'puis meurt en fumant');
  c.wick.reset(); assert.equal(c.wick.brushes, preset.brushes); assert.deepEqual(c.wick.point, first);
  const at = wickPoint(CANDLE_MELT.wickLength, CANDLE_MELT.curl, 1), [foot, body] = preset.brushes;
  assert.ok(at[1] > 0.008 && Math.hypot(at[0], at[2]) < body.radius + body.softness, 'le bout de la mèche est dans la flamme');
  assert.ok(foot.a[1] < spec.pool + at[1] * 0.5 && body.a[1] < spec.pool + at[1], 'la flamme prend sur la mèche, pas au-dessus');
  checks.push('la flamme descend avec la mèche, faiblit, puis s’éteint faute de cire');
}
// 9. Drawn surfaces: finite, closed around the solid, normals outwards, at every age.
{
  const melt = new CandleMelt(spec), shape = new CandleShape(melt);
  for (const age of [0, 80, 100, 100]) {
    burn(melt, age); shape.update(); shape.updateWick();
    for (const surface of [shape.wax, shape.pool, shape.wick]) assert.ok([...surface.position, ...surface.normal, ...surface.wet].every(Number.isFinite));
    const { position: p, normal: n, sides } = shape.wax; let outward = 0;
    for (let i = 0; i < sides; i += 1) { const o = (20 * sides + i) * 3; outward += Number(p[o] * n[o] + p[o + 2] * n[o + 2] > 0); }
    assert.ok(outward > sides * 0.98, `côté tourné vers l’extérieur ${outward}/${sides}`);
    const up = shape.pool.normal[(8 * sides + 3) * 3 + 1]; assert.ok(up > 0.9, 'le bassin regarde vers le haut');
    for (let i = 0; i < p.length; i += 3) assert.ok(Math.hypot(p[i], p[i + 2]) < 0.041 && p[i + 1] >= -1e-6, 'la cire reste dans la coupelle');
    assert.ok([...shape.entries].every(Number.isFinite));
  }
  const solid = preset.solids[0]; assert.ok(solid.b[1] + solid.radius < spec.pool, 'le bassin est au-dessus du solide');
  checks.push('surfaces finies et bien tournées à tout âge');
}
console.log(`core candle PASS\n- ${checks.join('\n- ')}`);
