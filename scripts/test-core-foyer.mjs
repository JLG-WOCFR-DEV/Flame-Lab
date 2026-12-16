// C171.1: « Foyer » development variants of Bois (src/core/foyer.ts), CPU only.
import assert from 'node:assert/strict';
import { FOYER_PRIMING, foyerPreset, primingLevel } from '../src/core/foyer.ts';
import { requestedFoyer } from '../src/core/engine/select.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { rasterizeCombustible } from '../src/core/sim/solids.ts';
import { DEFAULT_SOLID_FUEL, resetWood, stepWoodCpu, woodBoxOf } from '../src/core/sim/solidFuel.ts';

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

for (const check of checks) console.log(`✓ ${check}`);
console.log(`[core:foyer] ${checks.length} vérifications`);
