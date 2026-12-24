// C169.4: entry framing of the hearth, CPU only (src/app/entryFraming.ts).
import assert from 'node:assert/strict';
import { ENTRY_WOOD_WIDTH, entryCamera, hasEntryFraming, projectFractions, woodPoints } from '../src/app/entryFraming.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';

const bois = getPreset('bois');
const extent = (pose, area, points) => {
  const f = projectFractions(pose.position, pose.target, pose.fov, area.width / area.height, area.offset, points);
  return { left: Math.min(...f.map((p) => p[0])), right: Math.max(...f.map((p) => p[0])),
    top: Math.min(...f.map((p) => p[1])), bottom: Math.max(...f.map((p) => p[1])) };
};
const direction = (pose) => {
  const d = pose.position.map((v, i) => v - pose.target[i]); const n = Math.hypot(...d); return d.map((v) => v / n);
};

// Bois and Cabane have an envelope; first-person and woodless recipes keep their camera.
for (const id of ['bois', 'cabane']) assert.equal(hasEntryFraming(id), true);
for (const preset of PRESETS) if (!hasEntryFraming(preset.id)) assert.equal(entryCamera(preset.id, preset.camera, { width: 1440, height: 900, top: 0, bottom: 784, offset: 0.064 }), null, preset.id);

const areas = {
  bureau: { width: 1440, height: 900, top: 0, bottom: 784, offset: 0.064 },
  portable: { width: 1280, height: 800, top: 70, bottom: 684, offset: 0.0725 },
  mobile: { width: 390, height: 844, top: 56, bottom: 705, offset: 0.0823 },
  paysage: { width: 844, height: 390, top: 78, bottom: 286, offset: 0.13 },
};
const wood = woodPoints('bois');
for (const [name, area] of Object.entries(areas)) for (const foyer of [false, true]) {
  const flameTop = foyer && area.width >= area.height ? 0.975 : 1.05;
  const pose = entryCamera('bois', bois.camera, area, foyer);
  assert.ok(pose, name);
  // Same direction and field of view as the recipe camera: only distance and height change.
  assert.equal(pose.fov, bois.camera.fov);
  direction(pose).forEach((v, i) => assert.ok(Math.abs(v - direction(bois.camera)[i]) < 1e-9, `${name} direction`));
  const w = extent(pose, area, wood);
  const aimed = area.width >= area.height ? ENTRY_WOOD_WIDTH.wide : ENTRY_WOOD_WIDTH.portrait;
  assert.ok(w.right - w.left <= aimed + 1e-6, `${name}: wood ${w.right - w.left} > ${aimed}`);
  // Wood and its flames (C210: 1.05 m, 0.975 m for the logs on a wide screen) stay in the free band, inside the sides.
  const tips = [[-0.19, flameTop, -0.18], [0.19, flameTop, -0.18], [-0.19, flameTop, 0.17], [0.19, flameTop, 0.17]];
  const all = extent(pose, area, [...wood, ...tips]);
  assert.ok(all.top >= area.top / area.height + 0.03 - 1e-3, `${name}: top ${all.top}`);
  assert.ok(all.bottom <= area.bottom / area.height - 0.02 + 1e-3, `${name}: bottom ${all.bottom}`);
  assert.ok(all.left >= 0.02 - 1e-3 && all.right <= 0.98 + 1e-3, `${name}: sides`);
  console.log(`[app:framing] ${name}${foyer ? ', bûches' : ''} : bois ${(100 * (w.right - w.left)).toFixed(1)} % de la largeur, flammes ${(100 * all.top).toFixed(1)}–${(100 * all.bottom).toFixed(1)} % de la hauteur`);
}
// The logs come closer on a wide screen, and keep the framing of Bois on a phone.
const distance = (area, foyer) => { const p = entryCamera('bois', bois.camera, area, foyer); return Math.hypot(...p.position.map((v, i) => v - p.target[i])); };
for (const name of ['bureau', 'portable']) { const ratio = distance(areas[name], true) / distance(areas[name], false); assert.ok(ratio > 0.9 && ratio < 0.97, `${name}: ${ratio}`); }
assert.deepEqual(entryCamera('bois', bois.camera, areas.mobile, true), entryCamera('bois', bois.camera, areas.mobile));
// A wide screen is bound by the flames, a portrait screen reaches the aimed width.
const portrait = extent(entryCamera('bois', bois.camera, areas.mobile), areas.mobile, wood);
assert.ok(Math.abs(portrait.right - portrait.left - ENTRY_WOOD_WIDTH.portrait) < 0.01);
// C203: the whole house stays on screen, chimney of flames included, on every screen.
{ const { camera } = PRESETS.find((p) => p.id === 'cabane'), house = woodPoints('cabane');
  for (const [name, area] of Object.entries(areas)) {
    const pose = entryCamera('cabane', camera, area); assert.ok(pose, `cabane ${name}`);
    const seen = extent(pose, area, [...house, [0, 1.35, 0]]);
    assert.ok(seen.left >= 0 && seen.right <= 1 && seen.top >= area.top / area.height && seen.bottom <= area.bottom / area.height, `cabane ${name} : ${JSON.stringify(seen)}`);
  } }
// The result does not depend on the starting distance, only on its direction.
const farther = { ...bois.camera, position: bois.camera.position.map((v, i) => bois.camera.target[i] + 2 * (v - bois.camera.target[i])) };
const a = entryCamera('bois', bois.camera, areas.bureau), b = entryCamera('bois', farther, areas.bureau);
a.position.forEach((v, i) => assert.ok(Math.abs(v - b.position[i]) < 1e-6));
// A band too thin to hold anything gives up instead of inventing a pose.
assert.equal(entryCamera('bois', bois.camera, { width: 800, height: 600, top: 400, bottom: 410, offset: 0 }), null);
console.log('[app:framing] cadrage d’entrée : 4 écrans, direction et champ conservés, recettes sans enveloppe intactes');
