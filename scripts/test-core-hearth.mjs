// C187: tile of the logs, heat of the coal bed and layout of the hearth, CPU only.
import assert from 'node:assert/strict';
import { FOYER_MODES, RESERVE_LOGS, foyerPreset } from '../src/core/foyer.ts';
import { requestedWoodLook } from '../src/core/engine/select.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { BARK_TILE_SIZE, createBarkData, createBarkTexture } from '../src/core/render/barkTexture.ts';
import { BED_LOOK, ashHeight, charcoalGeometry, coalPlaces, roughGeometry } from '../src/core/render/emberBed.ts';
import { LOG_LOOK, WoodSkin } from '../src/core/render/logSurface.ts';
import { hasHearthLook, hearthCenter } from '../src/core/render/hearthLook.ts';
import { EMBER_BED, EmberBedHeat } from '../src/core/sim/emberBed.ts';
import { createToolBrushes } from '../src/core/tools.ts';

const checks = [], DT = 1 / 60;
const bois = getPreset('bois'), buches = foyerPreset(bois, 'buches');

// 1. Where the new drawing applies.
assert.equal(requestedWoodLook('?bois=c171'), 'c171'); assert.equal(requestedWoodLook('?bois=c187'), 'c187');
for (const search of ['', '?bois=', '?bois=C171', '?bois=on']) assert.equal(requestedWoodLook(search), null);
for (const preset of PRESETS) assert.equal(hasHearthLook(preset, 'c187'), false, `${preset.id} : dessin historique`);
for (const mode of FOYER_MODES) assert.equal(hasHearthLook(foyerPreset(bois, mode), 'c187'), mode.startsWith('buches'), mode);
assert.equal(hasHearthLook(buches, 'c171'), false, 'retour arrière');
checks.push('le dessin C187 ne touche que les bûches qui se consument ; ?bois=c171 le retire');

// 2. The baked tile: deterministic, periodic, every channel used.
{
  const n = 256, data = createBarkData(n);
  assert.deepEqual(createBarkData(n), data, 'cuisson déterministe');
  const at = (x, y, c) => data[(y * n + x) * 4 + c];
  for (let c = 0; c < 4; c += 1) {
    let low = 255, high = 0, seamU = 0, insideU = 0, seamV = 0, insideV = 0;
    for (let i = 0; i < n; i += 1) {
      seamU += Math.abs(at(0, i, c) - at(n - 1, i, c)); seamV += Math.abs(at(i, 0, c) - at(i, n - 1, c));
      for (let k = 1; k < n; k += 1) { insideU += Math.abs(at(k, i, c) - at(k - 1, i, c)) / (n - 1); insideV += Math.abs(at(i, k, c) - at(i, k - 1, c)) / (n - 1); low = Math.min(low, at(k, i, c)); high = Math.max(high, at(k, i, c)); }
    }
    assert.ok(high - low > 100, `canal ${c} : ${low}…${high}`);
    assert.ok(seamU < insideU * 1.8 && seamV < insideV * 1.8, `canal ${c} sans couture : ${(seamU / insideU).toFixed(2)} ${(seamV / insideV).toFixed(2)}`);
  }
  // Most of the charcoal is plate, not crack: dark masses, thin lines.
  let cracks = 0;
  for (let i = 0; i < n * n; i += 1) if (data[i * 4 + 1] < 128) cracks += 1;
  const share = cracks / (n * n);
  assert.ok(share > 0.02 && share < 0.25, `part des fissures ouvertes ${share.toFixed(3)}`);
  const a = createBarkTexture(), b = createBarkTexture();
  assert.notEqual(a, b); assert.equal(a.image.data, b.image.data); assert.equal(a.image.width, BARK_TILE_SIZE);
  checks.push(`tuile d’écorce : déterministe, sans couture, cuite une fois ; ${(share * 100).toFixed(0)} % de fissures ouvertes`);
}

// 3. The heat of the bed.
const run = (bed, seconds, level, tools = []) => { for (let t = 0; t < seconds - 1e-9; t += DT) bed.step(DT, level, tools); return bed; };
const near = (bed, x, z) => { let best = 0, d = Infinity; for (let i = 0; i < bed.heat.length; i += 1) { const [px, pz] = bed.position(i), e = Math.hypot(px - x, pz - z); if (e < d) { d = e; best = i; } } return best; };
const mean = (values) => values.reduce((s, v) => s + v, 0) / values.length;
{
  const bed = new EmberBedHeat([0, 0]);
  assert.equal(Math.max(...run(bed, 1, 0).bytes), 0, 'froid sans foyer');
  const rising = [10, 30, 60].map((_, k, all) => mean(run(bed, k ? all[k] - all[k - 1] : all[0], 1).heat));
  assert.ok(rising[0] < rising[1] && rising[1] < rising[2]);
  const hot = mean(bed.heat), kept = mean(run(bed, 60, 0).heat);
  assert.ok(kept > hot * 0.6 && kept < hot * 0.9, `une minute sans flamme garde ${(kept / hot * 100).toFixed(0)} %`);
  assert.ok(mean(run(bed, 900, 0).heat) < hot * 0.02, 'finit par s’éteindre');
  const twin = run(new EmberBedHeat([0, 0]), 45, 0.7), other = run(new EmberBedHeat([0, 0]), 45, 0.7);
  assert.deepEqual(twin.bytes, other.bytes);
  for (let i = 0; i < twin.heat.length; i += 1) { const [x, z] = twin.position(i); if (Math.hypot(x, z) > EMBER_BED.radius) assert.equal(twin.bytes[i], 0, 'rien hors du lit'); }
  twin.reset(); assert.equal(Math.max(...twin.bytes, ...twin.heat), 0);
  assert.deepEqual(run(twin, 45, 0.7).bytes, other.bytes, 'même lit après un reset');
  for (const level of [Number.NaN, -3, Infinity]) run(twin, 1, level);
  assert.ok(twin.heat.every((v) => Number.isFinite(v) && v >= 0 && v <= 1.2));
  // The upload is asked only when a byte moved.
  const still = new EmberBedHeat([0, 0]); let uploads = 0;
  for (let k = 0; k < 600; k += 1) if (still.step(DT, 0, [])) uploads += 1;
  assert.equal(uploads, 0);
  checks.push(`lit : chauffe en ${EMBER_BED.rise} s, garde ${(kept / hot * 100).toFixed(0)} % après une minute sans flamme, déterministe, remis à zéro`);
}

// 4. Water puts out where it falls; the bellows wake what is still red, never a cold coal.
{
  const h = bois.worldHeight, aim = [0.12, 0.02, 0];
  const water = createToolBrushes('eau', { point: aim, domainHeight: h, cameraForward: [0, -0.5, -0.86] }), air = createToolBrushes('souffle', { point: aim, domainHeight: h, cameraForward: [0, -0.5, -0.86] });
  assert.ok(water.length > 0 && air.length > 0);
  const bed = run(new EmberBedHeat([0, 0]), 60, 1), here = near(bed, 0.12, 0), far = near(bed, -0.2, 0.05);
  const before = [bed.heat[here], bed.heat[far]], glow = bed.bytes[here];
  run(bed, 0.5, 1, air);
  assert.ok(bed.bytes[here] > glow, `le souffle ravive : ${glow} → ${bed.bytes[here]}`);
  run(bed, 6, 1); assert.ok(Math.abs(bed.bytes[here] - glow) < 25, 'puis retombe');
  run(bed, 2, 1, water);
  assert.ok(bed.heat[here] < before[0] * 0.25, `éteint sous le jet : ${before[0].toFixed(2)} → ${bed.heat[here].toFixed(2)}`);
  assert.ok(bed.heat[far] > before[1] * 0.9, 'intact plus loin');
  run(bed, 5, 1); assert.ok(bed.heat[here] < before[0] * 0.4, 'mouillé : ne reprend pas aussitôt');
  run(bed, 200, 1); assert.ok(bed.heat[here] > before[0] * 0.9, 'sec : reprend tant que le foyer brûle');
  const cold = run(new EmberBedHeat([0, 0]), 1, 0, air);
  assert.equal(Math.max(...cold.bytes), 0, 'le souffle n’allume rien');
  checks.push('eau : éteint sous le jet seulement, mouillé puis repris ; souffle : ravive le rouge, jamais le froid');
}

// 5. Layout: coals inside the ring, stones clear of every log, shapes finite.
{
  const center = hearthCenter(buches);
  assert.ok(Math.hypot(...center) < 0.05, `centre ${center}`);
  const inner = BED_LOOK.ring * 0.97 - 0.092;
  for (const log of [...buches.props.map((p) => p.solid), ...RESERVE_LOGS]) for (const end of [log.a, log.b]) {
    assert.ok(Math.hypot(end[0] - center[0], end[2] - center[1]) < inner + 0.03, 'une bûche touche les pierres');
  }
  const places = coalPlaces(center);
  assert.equal(places.length, BED_LOOK.coals); assert.deepEqual(coalPlaces(center), places);
  for (const p of places) {
    assert.ok(Math.hypot(p.x - center[0], p.z - center[1]) < inner + 0.02 && p.size > 0.0018 && p.size < 0.035 && p.y >= 0 && p.y < 0.07);
  }
  for (let i = 0; i < 50; i += 1) assert.ok(Math.abs(ashHeight(i / 100, 0)) < 0.05);
  for (const g of [charcoalGeometry(5), charcoalGeometry(8), charcoalGeometry(11), roughGeometry(11, 31, 0.3, 0.022, 8)]) {
    const p = g.getAttribute('position').array, n = g.getAttribute('normal').array;
    assert.ok(p.every(Number.isFinite) && n.every(Number.isFinite));
    g.computeBoundingSphere(); assert.ok(g.boundingSphere.radius > 0.6 && g.boundingSphere.radius < 1.5);
  }
  checks.push(`${BED_LOOK.coals} braises dans le cercle, ${BED_LOOK.stones} pierres hors des bûches`);
}

// 6. C242: the scans take the place of the drawn wood when they come, never after the scene is gone.
{
  const wood = { bark: { name: 'bark' }, end: { name: 'end' }, dispose() { throw new Error('la peau ne possède pas les scans'); } };
  const here = new WoodSkin(() => Promise.resolve(wood)), gone = new WoodSkin(() => Promise.resolve(wood)), lost = new WoodSkin(() => Promise.reject(new Error('404')));
  assert.notEqual(here.bark.value, here.end.value, 'une texture d’attente chacune'); assert.equal(here.here.value, 0);
  gone.dispose(); await new Promise((resolve) => { setTimeout(resolve, 5); });
  assert.equal(here.bark.value, wood.bark); assert.equal(here.end.value, wood.end); assert.equal(here.here.value, 1);
  assert.equal(gone.here.value, 0); assert.equal(lost.here.value, 0); here.dispose(); lost.dispose();
  assert.ok([...LOG_LOOK.scan, ...LOG_LOOK.sawn].every((v) => v > 0 && v <= 1));
  checks.push('écorce et coupes scannées : posées à leur arrivée, le bois dessiné reste sinon');
}

for (const check of checks) console.log(`✓ ${check}`);
