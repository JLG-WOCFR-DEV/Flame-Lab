#!/usr/bin/env node
// C213 : allumer le foyer à la main — allumette, petit bois, eau, souffle, reprise de la courbe de feu.
import assert from 'node:assert/strict';
import { foyerPreset, FOYER_PRIMING, LOGS_BURN_CURVE } from '../src/core/foyer.ts';
import { FoyerSession } from '../src/core/foyerSession.ts';
import { HearthLighting, LIGHTING, NO_TOUCH, kindlingBrush, kindlingTouch, matchPose } from '../src/core/lighting.ts';
import { getPreset } from '../src/core/presets.ts';
import { kindlingTwigs } from '../src/core/render/kindlingLook.ts';
import { createToolBrushes } from '../src/core/tools.ts';

const DT = 1 / 60, tests = [];
const test = (name, run) => tests.push([name, run]);
/** Runs `seconds` steps from `clock.t`. */
const run = (fire, clock, seconds, touch = NO_TOUCH) => { for (let i = 0; i < Math.round(seconds * 60); i += 1) { clock.t += DT; fire.step(DT, clock.t, touch); } };
const arrives = LIGHTING.flare + LIGHTING.carry;

test('une allumette, le petit bois, puis la courbe des bûches', () => {
  const fire = new HearthLighting(), clock = { t: 0 };
  assert.equal(fire.phase, 'feu'); assert.equal(fire.laid, false); assert.equal(fire.early, null); assert.equal(fire.strike(), false, 'un feu qui brûle ne prend pas d’allumette');
  fire.reset(true); run(fire, clock, 20);
  assert.deepEqual([fire.phase, fire.early, fire.strikes, fire.match], ['froid', 0, 0, null], 'froid tant qu’on n’allume pas');
  assert.equal(fire.strike(), true); assert.equal(fire.strike(), false, 'une seule à la fois');
  run(fire, clock, arrives - 0.1); assert.equal(fire.phase, 'allumette'); assert.equal(fire.strikes, 1);
  run(fire, clock, 0.2); assert.equal(fire.phase, 'prend');
  let last = fire.early; for (let i = 0; i < 5; i += 1) { run(fire, clock, 1); assert.ok(fire.early > last && fire.early < LIGHTING.full); last = fire.early; }
  run(fire, clock, 2); assert.equal(fire.phase, 'feu'); assert.equal(fire.early, null); assert.equal(fire.laid, true);
  assert.ok(fire.fireTime(clock.t) < 0.8, `la courbe part à l’embrasement, pas à l’ouverture : ${fire.fireTime(clock.t)}`);
  assert.equal(fire.strikes, 1);
});
test('attente avant l’allumette : le bois neuf se voit d’abord, un seul craquement', () => {
  for (const wait of [0, 0.25, LIGHTING.look]) { const fire = new HearthLighting(), clock = { t: 0 }; fire.reset(true); fire.strike(wait); run(fire, clock, wait + 0.5); assert.equal(fire.strikes, 1, String(wait)); }
});
test('bois mouillé : l’allumette s’éteint, il sèche, une autre prend', () => {
  const fire = new HearthLighting(), clock = { t: 0 }, water = { breath: 0, water: 1, flame: 0 };
  fire.reset(true); run(fire, clock, 1, water); assert.ok(fire.damp > 0.9);
  fire.strike(); run(fire, clock, arrives + 0.1); assert.equal(fire.refused, true); run(fire, clock, 1); assert.equal(fire.phase, 'froid'); assert.equal(fire.growth, 0);
  run(fire, clock, LIGHTING.dries); assert.equal(fire.damp, 0); fire.strike(); run(fire, clock, arrives + 0.1); assert.equal(fire.phase, 'prend');
  run(fire, clock, 2); run(fire, clock, 1, water); assert.equal(fire.phase, 'froid', 'l’eau éteint le petit bois qui prend'); assert.ok(fire.damp > LIGHTING.refuses);
});
test('le souffle aide, une flamme d’outil allume sans allumette', () => {
  const time = (breath) => { const fire = new HearthLighting(), clock = { t: 0 }; fire.reset(true); fire.strike(); while (fire.phase !== 'feu' && clock.t < 30) run(fire, clock, DT, { breath, water: 0, flame: 0 }); return clock.t; };
  assert.ok(time(1) < time(0) - 2, `${time(1)} contre ${time(0)}`);
  const fire = new HearthLighting(), clock = { t: 0 }; fire.reset(true); run(fire, clock, DT, { breath: 0, water: 0, flame: 1 });
  assert.equal(fire.phase, 'prend'); assert.equal(fire.strikes, 0); assert.equal(matchPose(fire.match ?? 60).visible, false);
  const aim = (point) => ({ point, cameraForward: [0, -0.3, -1], domainHeight: 1.8 }), near = [0.1, 0.1, 0.15], far = [1.2, 0.1, 0];
  const touch = (tool, point) => kindlingTouch(createToolBrushes(tool, aim(point), 8));
  assert.ok(touch('souffle', near).breath > 0.8); assert.ok(touch('eau', near).water > 0.5); assert.ok(touch('lance', near).flame > 0.5); assert.ok(touch('etincelle', near).flame > 0.3);
  assert.equal(touch('gaz', near).flame, 0, 'le gaz froid n’allume rien');
  for (const tool of ['souffle', 'eau', 'lance']) assert.deepEqual(touch(tool, far), NO_TOUCH, tool);
});
test('dessin : allumette continue jusqu’au petit bois, brindilles hors du sol et sous les bûches', () => {
  let before = matchPose(0).at; for (let t = DT; t < 3; t += DT) { const { at } = matchPose(t); assert.ok(Math.hypot(...at.map((v, i) => v - before[i])) < 0.02, String(t)); before = at; }
  assert.ok(Math.hypot(...before.map((v, i) => v - LIGHTING.contact[i])) < 1e-6);
  assert.equal(matchPose(-1).visible, false); assert.equal(matchPose(60).visible, false); assert.ok(matchPose(arrives + LIGHTING.fizzle * 0.6, true).flame < 0.01);
  for (const { from, to, radius } of kindlingTwigs()) { assert.ok([...from, ...to, radius].every(Number.isFinite)); assert.ok(Math.min(from[1], to[1]) > radius && Math.max(from[1], to[1]) < 0.19); }
  assert.deepEqual(kindlingTwigs(), kindlingTwigs(), 'même tas à chaque fois');
});
test('session : froid sans combustible, puis l’amorce de la recette ; le départ allumé ne change pas', () => {
  const map = () => ({ needsUpdate: false, dispose() {} }), bois = getPreset('bois');
  const preset = foyerPreset(bois, 'buches-froid'), session = new FoyerSession('buches-froid', DT, map); session.configureForBuild(preset, true);
  assert.equal(session.lighting.phase, 'froid'); assert.equal(session.hearthLevel(preset, 40), 0); assert.equal(session.canLight(preset, 40), false);
  assert.equal(session.recipeBrushes(preset).find((b) => b.id === FOYER_PRIMING.id).enabled, false);
  const source = preset.brushes[0], small = kindlingBrush(source, 0), full = kindlingBrush(source, 1);
  assert.ok(small.radius < source.radius * 0.4 && small.enabled); assert.deepEqual([full.a, full.b, full.radius], [source.a, source.b, source.radius]);
  session.lighting.strike(); let t = 40; while (session.lighting.phase !== 'feu') { t += DT; session.stepLighting(preset, DT, t, []); session.updatePriming(preset, t); assert.ok(t < 60); }
  session.updatePriming(preset, t); assert.deepEqual(session.recipeBrushes(preset)[0], source, 'l’amorce entière, comme au départ');
  assert.ok(Math.abs(session.hearthLevel(preset, t) - LOGS_BURN_CURVE[0][1]) < 0.02); assert.ok(session.hearthLevel(preset, t + 11) < 0.45);
  session.updatePriming(preset, t + FOYER_PRIMING.hold + FOYER_PRIMING.fade); assert.equal(session.recipeBrushes(preset)[0].enabled, false, 'puis le bois seul');
  session.reset(preset); assert.equal(session.lighting.phase, 'froid', 'le mode froid le reste'); assert.equal(session.hearthLevel(preset, 0), 0);
  const lit = new FoyerSession('buches', DT, map), hot = foyerPreset(bois, 'buches'); lit.configureForBuild(hot, true);
  assert.equal(lit.lighting.phase, 'feu'); assert.equal(lit.recipeBrushes(hot), hot.brushes); assert.equal(lit.hearthLevel(hot, 120), 1);
  lit.reset(hot, true); assert.equal(lit.lighting.phase, 'froid'); lit.reset(hot); assert.equal(lit.lighting.phase, 'feu', 'relancer rend le feu d’accueil');
  const plain = new FoyerSession(null, DT, map); plain.configureForBuild(bois, false); plain.reset(bois, true); assert.equal(plain.lighting.phase, 'feu', 'les autres recettes ne se préparent pas à froid');
});
let failed = 0;
for (const [name, body] of tests) { try { body(); console.log('  ok ', name); } catch (error) { failed += 1; console.log('FAUX ', name, '\n', error.message); } }
console.log(`[core:lighting] ${tests.length - failed}/${tests.length}`);
if (failed) process.exit(1);
