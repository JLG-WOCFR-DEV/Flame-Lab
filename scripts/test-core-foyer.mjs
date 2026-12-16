// C171.1: « Foyer » development variants of Bois (src/core/foyer.ts), CPU only.
import assert from 'node:assert/strict';
import { FOYER_PRIMING, FOYER_WATER, foyerPreset, primingLevel } from '../src/core/foyer.ts';
import { WATER_BRUSH, createToolBrushes } from '../src/core/tools.ts';
import { requestedFoyer } from '../src/core/engine/select.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { rasterizeCombustible } from '../src/core/sim/solids.ts';
import { DEFAULT_SOLID_FUEL, heatWood, pyrolyseWood, resetWood, stepWoodCpu, woodBoxOf } from '../src/core/sim/solidFuel.ts';
import { WET, WET_WIDTH, WoodWetness, logFrame, texelSurface, wetCoord } from '../src/core/sim/woodWetness.ts';

const checks = [];
const bois = getPreset('bois');

// 1. The query: two modes, anything else is ignored.
assert.equal(requestedFoyer('?foyer=temoin'), 'temoin');
assert.equal(requestedFoyer('?foyer=temoin-froid'), 'temoin-froid');
for (const search of ['', '?foyer=', '?foyer=on', '?foyer=TEMOIN']) assert.equal(requestedFoyer(search), null);
checks.push('?foyer= : temoin et temoin-froid seulement');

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
checks.push('une bûche combustible au modèle C55 sur deux pierres ; plus de brosses de bûche ; amorce seule (aucune à froid)');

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

for (const check of checks) console.log(`✓ ${check}`);
console.log(`[core:foyer] ${checks.length} vérifications`);
