// C211: water, powders and the detonation, CPU side (no GPU, no DOM).
import assert from 'node:assert/strict';
import test from 'node:test';
import { BLAST_LOOK, POWDERS, POWDER_PEAK, PyroSession, blastLight, powderFlame, powderHold, powderLight } from '../src/core/fx/pyro.ts';
import { filmFire } from '../src/core/render/flameSheets.ts';
import { STEAM_VARIANTS, steamPose } from '../src/core/render/waterSpray.ts';
import { STEAM_LIFETIME, WetFuel } from '../src/core/sim/emitters.ts';
import { blackbodyChromaticityRec709 } from '../src/shared/blackbody.ts';
import { FOYER_WATER } from '../src/core/foyer.ts';

const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('poudres : la couleur survit au rendu filmé, sauf le blanc du magnésium', () => {
  for (const { id, color } of POWDERS) {
    const flame = powderFlame(color), film = filmFire(flame, { contrast: 1.4, pivot: 1, blue: 0.5 });
    assert.equal(Math.max(...flame), POWDER_PEAK * Math.max(...color));
    assert.ok(film.every(Number.isFinite));
    if (id === 'magnesium') continue;
    assert.ok(Math.min(...film) / Math.max(...film) < 0.1, `${id} : pas de gris, ${film}`);
  }
  // The tint of before, at its own strength, kept half as much grey as colour.
  const before = filmFire([0.15, 1, 0.45].map((c) => c * 0.4), { contrast: 1.4, pivot: 1, blue: 0.5 });
  assert.ok(Math.min(...before) / Math.max(...before) > 0.25, String(before));
});

test('poudres : la lumière du feu prend leur teinte sans éclairer plus', () => {
  const wood = blackbodyChromaticityRec709(1900);
  for (const { id, color } of POWDERS) {
    const lit = powderLight(color).map((f, k) => f * wood[k]), hue = color.indexOf(Math.max(...color));
    assert.ok(powderLight(color).every((f) => f >= 0 && f <= 8));
    assert.ok(luma(lit) <= luma(wood) * 1.6, `${id} : ${luma(lit) / luma(wood)}`);
    // The table of the 1900 K light has no blue at all: a filter cannot make the violet of potassium there, only dim and redden it.
    if (id !== 'magnesium' && id !== 'potassium') assert.ok(lit[hue] >= Math.max(...lit) - 1e-6, `${id} : ${lit}`);
  }
});

test('poudres : la teinte tient, puis s’en va sans saut', () => {
  assert.equal(powderHold(0), 0); assert.equal(powderHold(1), 0.92); assert.ok(powderHold(0.69) > 0.9 && powderHold(0.01) < 0.04);
  for (let k = 1; k <= 50; k += 1) assert.ok(powderHold(k / 50) >= powderHold((k - 1) / 50));
});

test('détonation : le sol est retenu quand la boule a grandi, jamais avant ni après', () => {
  assert.equal(blastLight(0), 1);
  assert.equal(blastLight(1, 0), 1);
  assert.ok(Math.abs(blastLight(1, 1) - 1 / (1 + BLAST_LOOK.light)) < 1e-12);
  for (let k = 1; k <= 20; k += 1) assert.ok(blastLight(1, k / 20) <= blastLight(1, (k - 1) / 20) && blastLight(k / 20) <= blastLight((k - 1) / 20));
  // In the narrow box of the wood fire (0.9 × 1.8 × 0.9 m) no lobe reaches the faces.
  const pyro = new PyroSession(), size = Math.min(1.8, BLAST_LOOK.fit * 0.9); pyro.detonate([0, 0.1, 0], size);
  let reach = 0, seen = 0;
  for (let i = 0; i < 40; i += 1) for (const b of pyro.update(1 / 60, 8)) { seen += 1; reach = Math.max(reach, Math.hypot(b.a[0], b.a[2]) + b.radius); }
  assert.ok(seen > 100 && reach < 0.45, `${reach}`);
  assert.equal(pyro.active, false);
});

test('vapeur : des lambeaux qui partent d’une tache, montent et s’effacent', () => {
  const wet = new WetFuel(); assert.equal(wet.lastSteam, Number.NEGATIVE_INFINITY);
  for (let i = 0; i < 300; i += 1) wet.steamAt('bois', [0, 0, 0], 1, i / 60);
  const now = 299 / 60, alive = wet.steam.filter((p) => now - p.born < STEAM_LIFETIME);
  assert.ok(wet.steam.length <= 24 && alive.length > 15 && now - wet.lastSteam < 0.08);
  const births = wet.steam.map((p) => steamPose(p, p.born));
  assert.ok(new Set(births.map((b) => b.x.toFixed(4))).size > 12 && births.every((b) => Math.hypot(b.x, b.z) < 0.04 && b.opacity === 0));
  for (const p of wet.steam) {
    let y = -1, peak = 0;
    for (let k = 0; k <= 40; k += 1) { const pose = steamPose(p, p.born + STEAM_LIFETIME * k / 40); assert.ok(pose.y > y && pose.opacity >= 0); y = pose.y; peak = Math.max(peak, pose.opacity); }
    assert.ok(peak > 0.2 && peak < 0.5 && steamPose(p, p.born + STEAM_LIFETIME).opacity < 1e-9, `opacité ${peak}`);
  }
  assert.ok(STEAM_VARIANTS >= 3);
});

test('eau : large sur trois bûches, étroite sur la bûche témoin', () => {
  assert.ok(FOYER_WATER.hearthScale > 2 * FOYER_WATER.quenchScale && FOYER_WATER.hearthScale <= 1);
});
