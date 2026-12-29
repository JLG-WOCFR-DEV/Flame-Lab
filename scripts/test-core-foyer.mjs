// C171.1: « Foyer » development variants of Bois (src/core/foyer.ts), CPU only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNoiseVolumeData } from '../src/core/noise.ts';
import { FOYER_PREHEAT, FOYER_PRIMING, FOYER_WATER, LOGS_BURN_CURVE, RESERVE_LOGS, burnLevel, foyerPreset, primingLevel } from '../src/core/foyer.ts';
import { FlameCore } from '../src/core/FlameCore.ts';
import { FoyerSession } from '../src/core/foyerSession.ts';
import { ADDED_LOG_CURVE, LOG_DROP, LogFeed } from '../src/core/logFeed.ts';
import { WATER_BRUSH, createToolBrushes } from '../src/core/tools.ts';
import { requestedFoyer } from '../src/core/engine/select.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { DEFAULT_FLOW } from '../src/core/sim/FlameSolver.ts';
import { plumeFreedomActive } from '../src/core/sim/plumeFreedom.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { rasterizeCombustible, rasterizeSolids } from '../src/core/sim/solids.ts';
import { DEFAULT_SOLID_FUEL, MAX_RESERVE_LOGS, VAPOUR_REACH, VENTS, addReserveLog, charHold, chokedJet, heatWood, pyrolyseWood, resetWood, spreadVapourCpu, stepWoodCpu, vapourBox, vapourWeights, ventShare, woodBoxOf } from '../src/core/sim/solidFuel.ts';
import { WET, WET_WIDTH, WoodWetness, logFrame, texelSurface, wetCoord } from '../src/core/sim/woodWetness.ts';

const checks = [];
const bois = getPreset('bois');

// 1. The query: known modes, anything else is ignored.
assert.equal(requestedFoyer('?foyer=temoin'), 'temoin');
assert.equal(requestedFoyer('?foyer=temoin-chaud'), 'temoin-chaud');
assert.equal(requestedFoyer('?foyer=temoin-froid'), 'temoin-froid');
for (const search of ['', '?foyer=', '?foyer=on', '?foyer=TEMOIN']) assert.equal(requestedFoyer(search), null);
checks.push('?foyer= : temoin, temoin-chaud et temoin-froid seulement');

// 2. Only Bois changes; the historical recipe object is untouched and the variant is stable.
const before = JSON.stringify(bois);
const temoin = foyerPreset(bois, 'temoin');
assert.equal(JSON.stringify(bois), before, 'Bois historique inchangé');
for (const preset of PRESETS) if (preset.id !== 'bois') assert.equal(foyerPreset(preset, 'temoin'), preset);
assert.equal(foyerPreset(temoin, 'temoin'), temoin, 'variante déjà appliquée : même objet');
assert.equal(temoin.id, 'bois');
checks.push('seul Bois change ; Bois historique intact ; variante idempotente');

// 3. One combustible log, drawn with the C55 model, on two stones; the old log brushes are gone.
const wood = temoin.solids.filter((solid) => solid.combustible);
assert.equal(wood.length, 1);
assert.ok(temoin.props.some((prop) => prop.model === 'buche' && prop.solid.combustible));
assert.equal(temoin.solids.filter((solid) => solid.shape === 'box' && !solid.combustible).length, 2);
assert.ok(temoin.brushes.every((brush) => !brush.id.startsWith('buche-')), 'pas de double alimentation');
assert.deepEqual(temoin.brushes.map((brush) => brush.id), [FOYER_PRIMING.id]);
assert.deepEqual(foyerPreset(bois, 'temoin-froid').brushes, []);
assert.equal(foyerPreset(bois, 'temoin-froid').priming, undefined);
// C171.4: the preheated variant is the witness plus a preheat; the others have none.
const chaud = foyerPreset(bois, 'temoin-chaud');
assert.equal(chaud.preheat, FOYER_PREHEAT);
assert.equal(temoin.preheat, undefined);
assert.equal(foyerPreset(bois, 'temoin-froid').preheat, undefined);
const { preheat: _preheat, ...chaudRest } = chaud;
assert.equal(JSON.stringify(chaudRest), JSON.stringify(temoin), 'temoin-chaud = temoin + préchauffage');
checks.push(`une bûche combustible au modèle C55 sur deux pierres ; plus de brosses de bûche ; amorce seule (aucune à froid) ; temoin-chaud = temoin préchauffé ${FOYER_PREHEAT} s`);

// 4. The priming envelope: full, linear fade, then nothing.
const { hold, fade } = FOYER_PRIMING;
assert.equal(primingLevel(FOYER_PRIMING, 0), 1);
assert.equal(primingLevel(FOYER_PRIMING, hold), 1);
assert.ok(Math.abs(primingLevel(FOYER_PRIMING, hold + fade / 2) - 0.5) < 1e-12);
assert.equal(primingLevel(FOYER_PRIMING, hold + fade), 0);
assert.equal(primingLevel(FOYER_PRIMING, 1e6), 0);
assert.equal(primingLevel({ hold: 1, fade: 0 }, 1.0001), 0);
checks.push(`amorce : pleine ${hold} s, éteinte après ${hold + fade} s`);

// 5. Cold log, no heat (CPU mirror): nothing heats, nothing is released.
const grid = createGridSpec('S', temoin.worldHeight);
const box = woodBoxOf(grid.dims, rasterizeCombustible(grid, [0, 0, 0], temoin.solids));
assert.ok(box);
const params = { ...DEFAULT_SOLID_FUEL, ...temoin.solidFuel };
const solid = new Uint8Array(grid.cellCount);
const occupancy = rasterizeCombustible(grid, [0, 0, 0], temoin.solids);
for (let i = 0; i < solid.length; i += 1) solid[i] = occupancy[i] > 127 ? 1 : 0;
const domain = { dims: grid.dims, h: grid.cellSize, solid, heat: new Float32Array(grid.cellCount), fuel: new Float32Array(grid.cellCount), box, wood: resetWood(box, params) };
const initial = domain.wood.slice();
for (let step = 0; step < 120; step += 1) stepWoodCpu(domain, params, 1 / 60);
for (let i = 0; i < initial.length; i += 4) {
  assert.equal(domain.wood[i], initial[i]);
  assert.equal(domain.wood[i + 1], 0);
  assert.equal(domain.wood[i + 2], 0);
}
checks.push('bûche froide sans chaleur (miroir CPU) : rien ne chauffe ni ne se libère en 2 s');

// 6. C171.3 wetness: texel ↔ surface round trip (bark and both sawn ends, angle wrapping).
const frames = bois.solids.map((solid) => logFrame(solid));
for (const frame of frames) for (let j = 0; j < WET.sectors; j += 1) for (let i = 0; i < WET_WIDTH; i += 1) {
  const { point } = texelSurface(frame, i, j);
  const [u, v] = wetCoord(frame, point);
  assert.ok(Math.abs(u - (i + 0.5)) < 1e-6 && Math.abs(v - (j + 0.5)) < 1e-6, `texel ${i},${j} → ${u},${v}`);
}
checks.push(`humidité : ${WET_WIDTH} × ${WET.sectors} texels par bûche, aller-retour exact écorce et coupes`);

// 7. Deposit on the top of log 0 of Bois: the exposed side only, bounded per step, the other logs dry.
const wet = new WoodWetness(frames.map((frame, piece) => ({ piece, frame })));
// Away from the middle, where the three logs of Bois cross.
const along = (frame, s, dy) => frame.mid.map((c, k) => c + frame.axis[k] * s + (k === 1 ? dy : 0));
const top = along(frames[0], -0.2, frames[0].radius);
assert.equal(wet.logOf('piece-0'), 0);
assert.equal(wet.logOf('sol'), -1);
assert.ok(wet.deposit(0, top, [0, 1, 0], 14, 0.157, 1 / 60));
const valueOf = (log, i, j) => wet.values[j * wet.width + log * WET_WIDTH + i];
let topMax = 0, bottomMax = 0;
for (let j = 0; j < WET.sectors; j += 1) for (let i = 0; i < WET_WIDTH; i += 1) {
  const { normal } = texelSurface(frames[0], i, j);
  if (normal[1] > 0.5) topMax = Math.max(topMax, valueOf(0, i, j));
  if (normal[1] < WET.exposure) bottomMax = Math.max(bottomMax, valueOf(0, i, j));
  for (const log of [1, 2]) assert.equal(valueOf(log, i, j), 0, 'autre bûche : aucun dépôt direct');
}
assert.ok(topMax > 0 && topMax <= WET.perStep + 1e-9, `dessus mouillé et borné par pas : ${topMax}`);
assert.equal(bottomMax, 0, 'dessous et face opposée secs');
assert.equal(wet.deposit(-1, top, [0, 1, 0], 14, 0.157, 1 / 60), false, 'impact hors bûche : rien');
checks.push(`dépôt : côté exposé seulement, ${WET.perStep} au plus par pas, autres bûches sèches`);

// 8. A second of water soaks the centre; the GPU copy changes only with the bytes; drying is uniform and stops at 0.
for (let step = 1; step < 60; step += 1) wet.deposit(0, top, [0, 1, 0], 14, 0.157, 1 / 60);
assert.ok(wet.sync());
const revision = wet.revision;
assert.equal(wet.sync(), false);
assert.equal(wet.revision, revision);
const soaked = wet.sample(0, top);
assert.ok(soaked > 0.9, `centre trempé après 1 s : ${soaked}`);
assert.equal(wet.nearest(top), 0);
assert.equal(wet.nearest(along(frames[1], 0.2, -frames[1].radius)), 1);
const before8 = wet.values.slice();
wet.dry(1);
for (let i = 0; i < before8.length; i += 1) assert.equal(wet.values[i], Math.fround(Math.max(0, before8[i] - WET.dryRate)));
for (let k = 0; k < 200; k += 1) wet.dry(1);
assert.ok(wet.values.every((v) => v === 0));
wet.clear();
assert.ok(wet.bytes.every((v) => v === 0));
checks.push(`1 s d'eau : centre à ${soaked.toFixed(2)} ; copie GPU mise à jour au seul changement ; séchage uniforme ${WET.dryRate}/s jusqu'à 0`);

// 9. Wood formulas: dry (m = 0) unchanged; wet wood heats less, cools, releases less; char never goes back.
const p = { ...DEFAULT_SOLID_FUEL, ...temoin.solidFuel };
assert.equal(heatWood(0.5, 1, 0, 1, p, 1 / 60, 0.014), heatWood(0.5, 1, 0, 1, p, 1 / 60, 0.014, 0));
assert.ok(heatWood(0.5, 1, 0, 1, p, 1 / 60, 0.014, 1) < heatWood(0.5, 1, 0, 1, p, 1 / 60, 0.014, 0.5));
assert.ok(heatWood(0.5, 1, 0, 1, p, 1 / 60, 0.014, 0.5) < heatWood(0.5, 1, 0, 1, p, 1 / 60, 0.014, 0));
const dryCell = pyrolyseWood(0.5, 0.9, 0.4, 2, p, 1 / 60), wetCell = pyrolyseWood(0.5, 0.9, 0.4, 2, p, 1 / 60, 1);
assert.ok(dryCell.emission > 0 && wetCell.emission === 0 && wetCell.wood === 0.5 && wetCell.char >= 0.4);
checks.push('bois : sec inchangé ; mouillé, il chauffe moins, refroidit et ne libère plus (m = 1) ; charbon jamais repris');

// 10. CPU mirror: a hot log, wet on one side: the wet cells release nothing where m = 1, the dry ones do.
const hot = { ...domain, wood: resetWood(box, params), heat: new Float32Array(grid.cellCount).fill(1) };
for (let i = 0; i < hot.wood.length; i += 4) if (hot.wood[i] > 0) hot.wood[i + 1] = 0.9;
const half = (x) => x < grid.dims[0] / 2 ? 1 : 0;
stepWoodCpu(hot, params, 1 / 60, () => 1, undefined, (x) => half(x));
let wetReleased = 0, dryReleased = 0;
for (let z = 0; z < box.dims[2]; z += 1) for (let y = 0; y < box.dims[1]; y += 1) for (let x = 0; x < box.dims[0]; x += 1) {
  const e = hot.wood[(x + box.dims[0] * (y + box.dims[1] * z)) * 4 + 2];
  if (half(x + box.offset[0])) wetReleased += e; else dryReleased += e;
}
assert.equal(wetReleased, 0);
assert.ok(dryReleased > 0);
checks.push('miroir CPU : moitié mouillée d’une bûche chaude, aucune libération ; moitié sèche, libération');

// 11. C171.3b: on a log with a trace, the water cools a smaller capsule; the user scale still applies; bounds hold.
const aim = { point: [0, 0.2, 0], cameraForward: [0, -0.3, -1], domainHeight: 1.8 };
const full = createToolBrushes('eau', aim)[0];
const small = createToolBrushes('eau', { ...aim, waterQuench: FOYER_WATER.quenchScale })[0];
const scaled = createToolBrushes('eau', { ...aim, waterQuench: FOYER_WATER.quenchScale, radiusScale: 2 })[0];
assert.ok(Math.abs(full.radius - 1.8 * WATER_BRUSH.radius) < 1e-12);
assert.ok(Math.abs(small.radius - full.radius * FOYER_WATER.quenchScale) < 1e-12 && Math.abs(small.softness - full.softness * FOYER_WATER.quenchScale) < 1e-12);
assert.ok(Math.abs(scaled.radius - small.radius * 2) < 1e-12);
assert.equal(small.strength, full.strength);
for (const waterQuench of [0, -1, 1.5, Number.NaN]) assert.throws(() => createToolBrushes('eau', { ...aim, waterQuench }), RangeError);
assert.ok(FOYER_WATER.quenchScale * WATER_BRUSH.radius * bois.worldHeight < 0.065, 'refroidissement plus étroit que la bûche témoin');
checks.push(`eau sur une bûche à trace : refroidissement à ${FOYER_WATER.quenchScale} du rayon, échelle utilisateur conservée, bornes tenues`);

// 12. C171.4: charred wood keeps its heat; charCooling 1 (default) changes nothing.
const fresh = { ...DEFAULT_SOLID_FUEL };
for (const char of [0, 0.4, 1]) assert.equal(heatWood(0.9, 0, 0, 1, fresh, 1 / 60, 0.014, 0, char), heatWood(0.9, 0, 0, 1, fresh, 1 / 60, 0.014));
const witness = { ...DEFAULT_SOLID_FUEL, ...temoin.solidFuel };
assert.equal(heatWood(0.9, 0, 0, 1, witness, 1 / 60, 0.014, 0, 0), heatWood(0.9, 0, 0, 1, fresh, 1 / 60, 0.014));
const coolFor = (char, seconds) => { let t = 0.9; for (let k = 0; k < seconds * 60; k += 1) t = heatWood(t, 0, 0, 1, witness, 1 / 60, 0.014, 0, char); return t; };
const freshAfter = coolFor(0, 30), charAfter = coolFor(1, 30);
assert.ok(charAfter > 0.5 && freshAfter < 0.05, `30 s sans flamme : charbon ${charAfter.toFixed(2)}, bois frais ${freshAfter.toFixed(3)}`);
assert.ok(coolFor(1, 300) < 0.35, 'la réserve passe sous le seuil de lueur en 5 min');
// Conduction is unchanged by the char (symmetric: the sum of θ is kept).
assert.equal(charHold(fresh, 1), 1);
assert.ok(Math.abs(charHold(witness, 1) - witness.charCooling) < 1e-12);
{
  const g = createGridSpec('S', temoin.worldHeight);
  const occ = rasterizeCombustible(g, [0, 0, 0], temoin.solids);
  const b = woodBoxOf(g.dims, occ);
  const sol = new Uint8Array(g.cellCount).fill(1);
  const insulated = { ...witness, coolDownRate: 0, heatUpRate: 0 };
  const run = (charOf) => {
    const d = { dims: g.dims, h: g.cellSize, solid: sol, heat: new Float32Array(g.cellCount), fuel: new Float32Array(g.cellCount), box: b, wood: resetWood(b, insulated) };
    let k = 0;
    for (let i = 0; i < d.wood.length; i += 4) if (d.wood[i] > 0) { d.wood[i + 1] = (k++ % 7) / 10; d.wood[i + 3] = charOf(k); }
    const sum = () => { let t = 0; for (let i = 0; i < d.wood.length; i += 4) t += d.wood[i + 1]; return t; };
    const before = sum();
    for (let step = 0; step < 30; step += 1) stepWoodCpu(d, insulated, 1 / 60);
    return { before, after: sum() };
  };
  // Every cell closed (no fluid face): no pyrolysis, no heating; only conduction moves θ.
  const mixed = run((k) => (k % 3 === 0 ? 1 : 0));
  assert.ok(Math.abs(mixed.after - mixed.before) < 1e-6 * mixed.before, `conduction conservative : ${mixed.before} → ${mixed.after}`);
}
checks.push(`réserve : sans flamme, le charbon garde θ = ${charAfter.toFixed(2)} après 30 s (bois frais ${freshAfter.toFixed(3)}) ; conduction inchangée et conservative ; défaut inchangé`);

// 13. C171.5: the three logs of Bois on their own wood, same places; the log brushes are gone.
const buches = foyerPreset(bois, 'buches');
// C201: only the logs that burn out open in the clearing; a décor picked by hand wins, null gives the hand back to the recipe.
assert.equal(buches.ambience, 'clairiere'); assert.deepEqual(PRESETS.filter((preset) => preset.ambience).map((preset) => `${preset.id} ${preset.ambience}`), ['cabane clairiere', 'tornade plaine', 'explosion carriere', 'jet carriere'], 'C217 : un lieu par grande scène'); assert.equal(foyerPreset(bois, 'temoin').ambience, undefined);
{
  const seen = [], core = Object.assign(Object.create(FlameCore.prototype), { disposed: false, paused: false, preset: buches, ambienceChoice: null, ambience: { id: 'studio', apply(id) { this.id = id; seen.push(id); } } });
  core.setAmbience(null); core.setAmbience(null); core.setAmbience('studio'); core.setAmbience('forge'); core.preset = bois; core.setAmbience('forge'); core.setAmbience(null);
  assert.deepEqual(seen, ['clairiere', 'studio', 'forge', 'studio'], 'un décor déjà là n’est pas reconstruit');
}
assert.equal(requestedFoyer('?foyer=buches'), 'buches'); assert.equal(requestedFoyer('?foyer=buches-chaud'), 'buches-chaud');
assert.deepEqual(buches.solids.map(({ combustible, ...solid }) => { assert.equal(combustible, true); return solid; }), bois.solids, 'places et tailles des bûches inchangées');
assert.ok(buches.props.length === 3 && buches.props.every((prop) => prop.model === 'buche' && prop.solid.combustible && !prop.emissiveHeat));
assert.deepEqual(buches.brushes.map((brush) => brush.id), [FOYER_PRIMING.id], 'pas de double alimentation');
assert.equal(buches.preheat, undefined); assert.equal(foyerPreset(bois, 'buches-chaud').preheat, FOYER_PREHEAT);
assert.equal(JSON.stringify(bois), before, 'Bois historique inchangé');
// Water at the crossing, where logs 0 and 1 share cells: only the aimed log keeps the trace.
const three = new WoodWetness(buches.solids.map((solid, piece) => ({ piece, frame: logFrame(solid) })));
for (const log of [0, 1, 2]) {
  three.clear();
  const { point, normal } = texelSurface(three.frames[log], WET.rings + (WET.segments >> 1), 4);
  three.deposit(three.logOf(`piece-${log}`), point, normal, 1, 0.157, 1 / 60);
  const wetted = [0, 1, 2].map((k) => { let sum = 0; for (let i = 0; i < three.values.length; i += 1) if (Math.floor(i % three.width / WET_WIDTH) === k) sum += three.values[i]; return sum; });
  assert.ok(wetted.every((sum, k) => (k === log ? sum > 0 : sum === 0)), `eau sur la bûche ${log} : ${wetted}`);
}
// The estimated strength (sound, gauges): continuous, held at both ends, 0 once burnt out.
assert.equal(buches.burnCurve, LOGS_BURN_CURVE); assert.equal(temoin.burnCurve, undefined); assert.equal(bois.burnCurve, undefined);
for (const [time, level] of LOGS_BURN_CURVE) assert.ok(Math.abs(burnLevel(LOGS_BURN_CURVE, time) - level) < 1e-12);
assert.equal(burnLevel(LOGS_BURN_CURVE, -1), LOGS_BURN_CURVE[0][1]); assert.equal(burnLevel(LOGS_BURN_CURVE, 1e6), 0);
assert.ok(Math.abs(burnLevel(LOGS_BURN_CURVE, 165) - (LOGS_BURN_CURVE.find(([t]) => t === 150)[1] + LOGS_BURN_CURVE.find(([t]) => t === 180)[1]) / 2) < 1e-12);
// C210: without a light field (phones, Fluide), the logs keep lighting the scene once their priming is gone, as strong as Bois at their peak.
{
  const session = new FoyerSession('buches', 1 / 60, () => ({ needsUpdate: false, dispose() {} }));
  const shine = (preset, simulationTime, foyerSession = session) => {
    const core = Object.assign(Object.create(FlameCore.prototype), { preset, foyerSession, toolBrushes: [], fireModel: 'point', solver: { simulationTime }, fireLight: { intensity: -1, position: { set(...at) { core.at = at; } } } });
    core.updateFireLight(); return core;
  };
  for (const time of [1, 12, 60, 180, 240]) {
    const logs = shine(buches, time), wood = shine(bois, time);
    assert.ok(Math.abs(logs.fireLight.intensity / wood.fireLight.intensity - burnLevel(LOGS_BURN_CURVE, time)) < 1e-3, `lumière à ${time} s`);
    assert.ok(Math.hypot(...logs.at.map((v, i) => v - wood.at[i])) < 0.05, 'au même endroit que celle du Bois');
  }
  assert.equal(shine(buches, 400).fireLight.intensity, 0, 'foyer éteint : plus de lumière');
}
checks.push('trois bûches : mêmes places, aucune brosse de bûche, eau gardée par la seule bûche visée, même au croisement');

// 14. C185a characterization: FoyerSession lifecycle, priming timeline, crossing water isolation, reset, scene switch & idempotent dispose.
{
  let disposed = 0;
  let created = 0;
  const fakeMap = () => {
    created += 1;
    let alive = true;
    return {
      needsUpdate: false,
      dispose() {
        if (!alive) return;
        alive = false;
        disposed += 1;
      },
    };
  };
  const session = new FoyerSession('buches-chaud', 1 / 60, fakeMap);
  const preset = session.resolvePreset(bois, false, false);
  assert.equal(session.activeMode(preset), 'buches-chaud');
  assert.equal(session.activeMode(bois), null);
  assert.equal(session.resolvePreset(getPreset('torche'), false, false).id, 'torche');
  assert.equal(session.resolvePreset(bois, true, false), bois);
  assert.equal(session.resolvePreset(bois, false, true), bois);

  const wetState = session.configureForBuild(preset, true);
  assert.ok(wetState && created === 1);
  assert.equal(session.preheatSteps, Math.round(FOYER_PREHEAT * 60));
  assert.equal(session.takePreheatBatch(60), 60);
  assert.equal(session.preheatSteps, Math.round(FOYER_PREHEAT * 60) - 60);
  // C211: with several logs, the pour puts out its whole place; on the single witness log it stays narrow.
  assert.equal(session.waterQuenchScale, FOYER_WATER.hearthScale);
  const witness = new FoyerSession('temoin', 1 / 60, fakeMap); witness.configureForBuild(witness.resolvePreset(bois, false, false), true);
  assert.equal(witness.waterQuenchScale, FOYER_WATER.quenchScale); witness.dispose(); created -= 1; disposed -= 1;
  assert.ok(session.wetLogForPiece(0)?.log === 0);
  assert.equal(session.wetLogForPiece(99), undefined);

  // Timeline at 8, 60, 180, 240, 420 s.
  const expected = [
    [8, true, burnLevel(LOGS_BURN_CURVE, 8)],
    [60, false, burnLevel(LOGS_BURN_CURVE, 60)],
    [180, false, burnLevel(LOGS_BURN_CURVE, 180)],
    [240, false, burnLevel(LOGS_BURN_CURVE, 240)],
    [420, false, 0],
  ];
  for (const [time, primingActive, activity] of expected) {
    session.updatePriming(preset, time);
    const active = session.recipeBrushes(preset).some((b) => b.enabled && b.fuelRate > 0);
    assert.equal(active, primingActive, `amorce à ${time} s`);
    assert.ok(Math.abs(session.estimateFireActivity(preset, time, 0, 0, 0) - activity) < 1e-12, `activité à ${time} s`);
  }

  // Water lands on log 0; C211: a little of the rain also falls on the logs beside it, never more than on the one aimed at.
  const { point, normal } = texelSurface(wetState.wetness.frames[0], WET.rings + (WET.segments >> 1), 4);
  const waterBrush = createToolBrushes('eau', { point, cameraForward: [0, 0, -1], domainHeight: bois.worldHeight, waterQuench: FOYER_WATER.hearthScale })[0];
  session.depositWater([waterBrush], 1 / 60, () => ({ id: 'piece-0', point, normal }));
  assert.equal(wetState.map.needsUpdate, true);
  assert.ok(wetState.wetness.sample(0, point) > 0);
  const wettest = [0, 1, 2].map((log) => { let top = 0; for (let j = 0; j < WET.sectors; j += 1) for (let i = 0; i < WET_WIDTH; i += 1) top = Math.max(top, wetState.wetness.values[j * wetState.wetness.width + log * WET_WIDTH + i]); return top; });
  assert.ok(Math.max(wettest[1], wettest[2]) > 0 && wettest[0] >= Math.max(wettest[1], wettest[2]), String(wettest));
  const wetBefore = Float32Array.from(wetState.wetness.values);
  session.depositWater([waterBrush], 1 / 60, () => ({ id: 'sol', point, normal }));
  assert.deepEqual(wetState.wetness.values, wetBefore, 'eau hors des bûches : rien');

  // Reset dries logs and re-arms preheat.
  wetState.map.needsUpdate = false;
  session.reset(preset);
  assert.equal(wetState.map.needsUpdate, true);
  assert.ok(wetState.wetness.values.every((v) => v === 0));
  assert.equal(session.preheatSteps, Math.round(FOYER_PREHEAT * 60));

  // Scene switch to torche disposes previous texture and allocates none.
  const torche = session.resolvePreset(getPreset('torche'), false, false);
  assert.equal(session.configureForBuild(torche, false), undefined);
  assert.equal(disposed, 1);
  assert.equal(session.wetness, undefined);
  assert.equal(session.waterQuenchScale, undefined);
  assert.equal(session.activeMode(torche), null);

  // Idempotent dispose.
  session.dispose();
  session.dispose();
  assert.equal(disposed, 1);

  // C176.3: bellows params enabled on foyer variants only, never on historical Bois; activity envelope decays.
  assert.equal(bois.solidFuel, undefined);
  assert.equal(temoin.solidFuel.bellowsBoost, 1.4);
  assert.equal(buches.solidFuel.bellowsBoost, 1.4);
  assert.equal(buches.solidFuel.bellowsMinTheta, 0.28);
  assert.equal(buches.solidFuel.bellowsPyrolysisGain, 0.8);
  session.noteBellows(1, 1 / 60);
  const peak = session.bellowsBoostActivity;
  assert.ok(peak > 0 && session.estimateFireActivity(preset, 180, 0, 0, 0) > burnLevel(LOGS_BURN_CURVE, 180));
  for (let i = 0; i < 180; i += 1) session.noteBellows(0, 1 / 60);
  assert.ok(session.bellowsBoostActivity < peak);
  session.noteBellows(1, 0.1);
  session.reset(preset);
  assert.equal(session.bellowsBoostActivity, 0);
  checks.push('FoyerSession (C185a) : instants 8/60/180/240/420 s, isolation eau au croisement, reset, bascule torche et dispose idempotent ; enveloppe souffle C176.3');
}

// 15. C176.2: adding a log. The places touch the hearth without sharing its wood; only the cells of the new log change.
{
  assert.equal(bois.reserveLogs, undefined); assert.equal(temoin.reserveLogs, undefined);
  assert.equal(buches.reserveLogs, RESERVE_LOGS);
  assert.ok(RESERVE_LOGS.length <= MAX_RESERVE_LOGS);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const gap = (m, n) => {
    let best = Infinity;
    for (let i = 0; i <= 200; i += 1) for (let j = 0; j <= 200; j += 1) best = Math.min(best, Math.hypot(...mix(m.a, m.b, i / 200).map((v, k) => v - mix(n.a, n.b, j / 200)[k])));
    return best - m.radius - n.radius;
  };
  const half = createGridSpec('M', buches.worldHeight, buches.aspect);
  RESERVE_LOGS.forEach((log, slot) => {
    const gaps = [...buches.solids, ...RESERVE_LOGS.slice(0, slot)].map((other) => gap(log, other));
    assert.ok(Math.min(...gaps) > -0.004, `place ${slot} : écorces au plus en contact (${gaps.map((g) => g.toFixed(3))})`);
    assert.ok(Math.min(...gaps) < 0.02, `place ${slot} : posée contre une autre bûche`);
    for (const end of [log.a, log.b]) assert.ok(end[1] - log.radius >= 0 && Math.abs(end[0]) + log.radius < 0.45 && Math.abs(end[2]) + log.radius < 0.45, `place ${slot} dans le domaine`);
  });

  const occupied = rasterizeCombustible(half, [0, 0, 0], buches.solids);
  const places = RESERVE_LOGS.map((log) => rasterizeSolids(half, [0, 0, 0], [log]));
  const box = woodBoxOf(half.dims, occupied, places);
  const plain = woodBoxOf(half.dims, occupied);
  assert.equal(plain.reserve, undefined, 'sans réserve : aucune texture de plus');
  assert.equal(box.reserve.length, box.occupancy.length * 4);
  assert.equal(box.occupancy.reduce((n, v) => n + (v > 127), 0), plain.occupancy.reduce((n, v) => n + (v > 127), 0), 'même bois de départ');
  assert.throws(() => woodBoxOf(half.dims, occupied, Array(5).fill(places[0])), RangeError);
  assert.throws(() => woodBoxOf(half.dims, occupied, [new Uint8Array(3)]), RangeError);
  const params = { ...DEFAULT_SOLID_FUEL, ...buches.solidFuel };
  const cells = box.occupancy.length;
  const wood = Float32Array.from({ length: cells * 4 }, (_, i) => (i * 7919 % 101) / 101);
  const kept = wood.slice(), occupancy = box.occupancy.slice();
  const added = addReserveLog(box, 0, params, wood, occupancy);
  let changed = 0;
  for (let i = 0; i < cells; i += 1) {
    const mine = box.reserve[i * 4] > 127;
    if (mine) {
      changed += 1;
      assert.ok(box.occupancy[i] <= 127, 'aucune cellule prise à une autre bûche');
      assert.deepEqual([...wood.subarray(i * 4, i * 4 + 4)], [Math.fround(box.reserve[i * 4] / 255 * params.woodLoad), 0, 0, 0], 'bois neuf et froid');
    } else for (let k = 0; k < 4; k += 1) assert.equal(wood[i * 4 + k], kept[i * 4 + k], 'bois, chaleur et charbon des autres intacts');
  }
  assert.ok(added > 0 && added === changed);
  assert.equal(addReserveLog(plain, 0, params, wood, occupancy), 0);

  // The feed: one log in the air at a time, simulated time only, oldest place first once full.
  const dt = 1 / 60, feed = new LogFeed(2);
  const drop = (time) => { assert.equal(feed.request(), true); assert.equal(feed.request(), false, 'une seule bûche en l’air'); assert.equal(feed.height, LOG_DROP.height); let slot = -1, steps = 0; while (slot < 0) { slot = feed.step(dt, time); steps += 1; assert.ok(steps < 60); } assert.equal(steps, Math.ceil(LOG_DROP.seconds / dt - 1e-9)); return slot; };
  assert.equal(feed.step(dt, 0), -1);
  assert.deepEqual([drop(10), feed.count, drop(20), feed.count, drop(30), feed.count], [0, 1, 1, 2, 0, 2]);
  assert.deepEqual([...feed.landings()], [30, 20]);
  assert.deepEqual([feed.falling, feed.height], [-1, 0]);
  feed.request(); feed.reset();
  assert.deepEqual([feed.count, feed.falling, feed.landings().length], [0, -1, 0]);
  assert.equal(new LogFeed(0).request(), false);
  assert.throws(() => new LogFeed(-1), RangeError);

  // A fresh log takes a dry place; the trace of the others stays; a place still empty never takes a trace.
  const logs = [...buches.solids, ...RESERVE_LOGS];
  const wet = new WoodWetness(logs.map((solid, piece) => ({ piece, frame: logFrame(solid) })));
  for (const log of [0, 3]) { const { point, normal } = texelSurface(wet.frames[log], WET.rings + 3, 4); wet.deposit(log, point, normal, 1, 0.1, 0.5); }
  const sums = () => logs.map((_, k) => { let sum = 0; wet.values.forEach((v, i) => { if (Math.floor(i % wet.width / WET_WIDTH) === k) sum += v; }); return sum; });
  const wetBefore = sums(); assert.ok(wetBefore[0] > 0 && wetBefore[3] > 0);
  wet.clearLog(3);
  assert.deepEqual(sums(), wetBefore.map((sum, k) => (k === 3 ? 0 : sum)));
  const inside = mix(RESERVE_LOGS[0].a, RESERVE_LOGS[0].b, 0.5);
  assert.equal(wet.nearest(inside), 3); assert.ok(wet.nearest(inside, 3) < 3);

  // Estimated strength: nothing before the landing, back to nothing at the end.
  assert.equal(ADDED_LOG_CURVE[0][1], 0); assert.equal(ADDED_LOG_CURVE.at(-1)[1], 0);
  const session = new FoyerSession('buches', dt, () => ({ needsUpdate: false, dispose() {} }));
  assert.equal(session.configureForBuild(buches, true).wetness.pieces.length, 5, 'une trace d’eau par bûche, réserve comprise');
  const level = (time) => session.estimateFireActivity(buches, time, 0, 0, 0);
  const land = (time) => { session.feed.request(); while (session.feed.step(dt, time, session.canLight(buches, time)) < 0); };
  assert.deepEqual([240, 270].map((time) => session.canLight(buches, time)), [true, false], 'prend à 240 s, plus à 270 s (mesuré)');
  land(270); assert.equal(level(315), burnLevel(LOGS_BURN_CURVE, 315), 'une bûche froide ne compte pas');
  session.reset(buches); assert.equal(session.feed.count, 0);
  land(180); assert.ok(Math.abs(level(225) - burnLevel(LOGS_BURN_CURVE, 225) - 0.23) < 1e-12);
  assert.equal(session.canLight(buches, 260), true, 'la bûche ajoutée entretient le foyer');
  assert.equal(session.canLight(bois, 0), false);
  checks.push(`ajout d’une bûche : ${RESERVE_LOGS.length} places au contact, ${added} cellules neuves et froides, toutes les autres intactes ; une en l’air à la fois, la plus ancienne remplacée`);
}

// C188: the released gas is spread over a few cells of fluid, without losing any.
{
  assert.deepEqual([DEFAULT_SOLID_FUEL.vapourSpread, DEFAULT_SOLID_FUEL.vapourFlicker], [0, 0], 'éteint par défaut');
  assert.deepEqual([temoin.solidFuel.vapourSpread, temoin.solidFuel.vapourFlicker], [undefined, undefined], 'témoin inchangé');
  assert.ok(buches.solidFuel.vapourSpread > 0 && buches.solidFuel.vapourFlicker > 0);
  for (const [spread, h] of [[0.022, 0.014], [0.022, 0.028], [0.022, 0.007], [1e-9, 0.014]]) {
    const w = vapourWeights(spread, h);
    assert.equal(w.length, VAPOUR_REACH + 1); assert.ok(Math.abs(w[0] + 2 * (w[1] + w[2] + w[3]) - 1) < 1e-12);
    for (let k = 1; k < w.length; k += 1) assert.ok(w[k] > 0 && w[k] < w[k - 1]);
  }
  assert.deepEqual(vapourBox({ offset: [2, 0, 10], dims: [5, 6, 7] }, [32, 9, 32]), { offset: [0, 0, 6], dims: [11, 9, 15] });
  // A slab of wood in a corner, gas in the layer that touches it, one hole without gas (the pattern a single layer keeps).
  const dims = [14, 12, 10], n = dims[0] * dims[1] * dims[2], at = (x, y, z) => x + dims[0] * (y + dims[1] * z);
  const fluid = new Float64Array(n).fill(1), source = new Float64Array(n);
  for (let z = 0; z < 10; z += 1) for (let x = 0; x < 14; x += 1) for (let y = 0; y < 4; y += 1) fluid[at(x, y, z)] = 0;
  for (let z = 0; z < 10; z += 1) for (let x = 0; x < 14; x += 1) source[at(x, 4, z)] = (x + z) % 2 ? 1 : 0;
  const { gas, share } = spreadVapourCpu(source, fluid, dims, vapourWeights(0.022, 0.0138));
  const total = (field) => field.reduce((sum, v) => sum + v, 0);
  assert.ok(Math.abs(total(gas) - total(source)) < 1e-9, 'aucun gaz perdu ni créé, même contre le bois et le bord');
  assert.ok(gas.every((v, i) => v >= 0 && (fluid[i] || v === 0)), 'jamais de gaz dans le bois');
  assert.ok(gas[at(6, 5, 5)] > 0 && gas[at(6, 6, 5)] > 0 && gas[at(6, 4 + VAPOUR_REACH + 1, 5)] === 0);
  const [even, odd] = [gas[at(6, 4, 4)], gas[at(7, 4, 4)]];
  assert.ok(Math.abs(even - odd) / (even + odd) < 0.02, 'le damier d’une cellule sur deux disparaît');
  const again = spreadVapourCpu(source, fluid, dims, vapourWeights(0.022, 0.0138), share);
  assert.deepEqual(again.gas, gas, 'parts du pas précédent : même résultat tant que le bois ne bouge pas');
  checks.push('gaz du bois étalé (C188) : rien de perdu, rien dans le bois, damier effacé ; défaut et témoin inchangés');
}

// C243: the gas leaves by vents, each held to what a crack can blow; the wood as a whole gives what it gave.
{
  assert.deepEqual([DEFAULT_SOLID_FUEL.vapourVents, DEFAULT_SOLID_FUEL.vapourChoke], [0, 0], 'éteint par défaut');
  assert.deepEqual([temoin.solidFuel.vapourVents, temoin.solidFuel.vapourChoke], [undefined, undefined], 'témoin inchangé');
  assert.equal(buches.solidFuel.vapourVents, 1); assert.ok(buches.solidFuel.vapourChoke > 0 && buches.solidFuel.vapourChoke < 0.1);
  for (const noise of [0, 0.3, 0.53, 0.8, 1]) assert.equal(ventShare(noise, 0), 1, 'sans évents, le gaz d’avant');
  const volume = createNoiseVolumeData(); let sum = 0, open = 0, count = 0;
  for (let i = 1; i < volume.length; i += 4) { const share = ventShare(volume[i] / 255, 1); assert.ok(share >= 0 && share <= VENTS.gain + 1e-9); sum += share; open += share > VENTS.gain / 2 ? 1 : 0; count += 1; }
  assert.ok(Math.abs(sum / count - 1) < 2e-3, `moyenne ${sum / count}`); assert.ok(open / count > 0.3 && open / count < 0.55, `ouvert ${open / count}`);
  assert.equal(chokedJet(12, 0), 12); assert.equal(chokedJet(0, 0.03), 0);
  let last = -1; for (let rate = 0; rate <= 400; rate += 5) { const jet = chokedJet(rate, 0.03); assert.ok(jet > last && jet <= rate && jet < 1 / 0.03); last = jet; }
  const kernel = readFileSync(new URL('../src/core/sim/FlameSolver.ts', import.meta.url), 'utf8');
  assert.ok(kernel.includes('smoothstep(VENTS.band[0], VENTS.band[1], noise).mul(VENTS.gain).sub(1).mul(amount)') && kernel.includes('this.ventNode(p, s.vapourVentScale, s.vapourVents)'), 'le noyau lit les mêmes évents');
  assert.ok(kernel.includes('jet.div(float(1).add(jet.mul(s.vapourChoke)))'), 'et le même plafond');
  // Bois: its brush plays the wood and blows by the same vents; the scenes whose wood burns have none on their priming.
  assert.deepEqual([DEFAULT_FLOW.sourceVents, DEFAULT_FLOW.ventScale, DEFAULT_SOLID_FUEL.vapourVentScale], [0, VENTS.scale, VENTS.scale]);
  assert.equal(plumeFreedomActive({ sourceVents: 0.5 }), true); assert.equal(plumeFreedomActive({ ventScale: 9 }), false);
  assert.deepEqual([bois.flow.sourceVents, buches.flow.sourceVents, temoin.flow.sourceVents], [1, 0, 0]);
  assert.ok(kernel.includes('select(dir.w.lessThan(1e-3), sourceVents, float(1))'), 'un jet lancé reste entier');
  checks.push(`évents (C243) : moyenne ${(sum / count).toFixed(3)}, ${Math.round(open / count * 100)} % du bois souffle, jet plafonné ; défaut et témoin inchangés`);
}

for (const check of checks) console.log(`✓ ${check}`);
console.log(`[core:foyer] ${checks.length} vérifications`);
