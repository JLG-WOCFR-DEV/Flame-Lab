// C212: the whirl, the blast and the crate, CPU side (no GPU, no DOM).
import assert from 'node:assert/strict';
import test from 'node:test';
import { FlameCore } from '../src/core/FlameCore.ts';
import { entryCamera, projectFractions } from '../src/app/entryFraming.ts';
import { StagedSources } from '../src/core/fx/jet.ts';
import { PyroSession } from '../src/core/fx/pyro.ts';
import { aftermath, blastBrushes, spinBrushes, turned } from '../src/core/fx/stage.ts';
import { getPreset, PRESETS } from '../src/core/presets.ts';
import { boardPose, crateBoards } from '../src/core/render/crateLook.ts';
import { MAX_BRUSHES } from '../src/core/sim/emitters.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';

const whirl = getPreset('tornade'), bomb = getPreset('explosion');
const inside = (preset, brush, margin = 0) => { const [w, h, d] = createGridSpec('M', preset.worldHeight, preset.aspect).worldSize; return Math.hypot(brush.a[0], brush.a[2]) + brush.radius + margin < Math.min(w, d) / 2 && brush.a[1] < h; };

test('tornade : les foyers tournent, le reste non, sans jamais sortir de la boîte', () => {
  const { spin, brushes } = whirl;
  assert.ok(brushes.length <= MAX_BRUSHES - 2, 'deux places pour les outils');
  for (let k = 0; k <= 60; k += 1) {
    const now = spinBrushes(brushes, spin, k / 37);
    now.forEach((b, i) => {
      assert.ok(inside(whirl, b)); assert.ok(Math.abs(Math.hypot(b.a[0], b.a[2]) - Math.hypot(brushes[i].a[0], brushes[i].a[2])) < 1e-9);
      if (!spin.ids.includes(b.id)) assert.equal(b, brushes[i]);
    });
  }
  const one = spinBrushes(brushes, spin, 1 / spin.turns)[0];
  one.a.forEach((v, i) => assert.ok(Math.abs(v - brushes[0].a[i]) < 1e-9, 'un tour ramène au départ'));
  // Hearths and winds turn the same way: the push along the circle is positive for all of them.
  for (const b of brushes.filter((b) => b.id !== 'aspiration')) { const t = turned([b.a[0], 0, b.a[2]], Math.PI / 2); assert.ok(t[0] * b.direction[0] + t[2] * b.direction[2] > 0, b.id); assert.ok(b.a[0] * b.direction[0] + b.a[2] * b.direction[2] < 0, `${b.id} pousse vers l’axe`); }
});

test('explosion : bornée, jamais symétrique, la même à chaque relance', () => {
  const { blast } = bomb, point = [0, 0.8, 0];
  let seen = 0;
  for (let k = 0; k < 60; k += 1) {
    const out = blastBrushes(blast, point, k / 60, 0, MAX_BRUSHES);
    assert.ok(out.length <= MAX_BRUSHES); seen = Math.max(seen, out.length);
    for (const b of out) { assert.ok(inside(bomb, b), `${b.id} à ${k / 60}`); assert.ok([...b.a, b.radius, b.fuelRate, b.strength].every(Number.isFinite)); }
    assert.ok(blastBrushes(blast, point, k / 60, 0, 3).length <= 3);
  }
  assert.ok(seen >= 7); assert.equal(blastBrushes(blast, point, blast.seconds, 0, 8).length, 0);
  const side = (seed) => blastBrushes(blast, point, 0.2, seed, 8).filter((b) => b.id.startsWith('pyro-souffle-') && b.id !== 'pyro-souffle-haut').reduce((s, b) => [s[0] + b.direction[0] * b.strength, s[1] + b.direction[2] * b.strength], [0, 0]);
  assert.ok(Math.hypot(...side(0)) > 5); assert.deepEqual(side(0), side(0)); assert.notDeepEqual(side(0), side(1));
  // The other recipes keep the detonation of before.
  const plain = new PyroSession(), own = new PyroSession(); plain.detonate(point, 1); own.detonate(point, 1, blast, 0);
  assert.equal(plain.update(1 / 60, 8)[0].id, 'pyro-noyau'); plain.update(1 / 60, 8);
  assert.equal(plain.update(1 / 60, 8).filter((b) => b.kind === 'force').length, 6); own.update(1 / 60, 8); assert.equal(own.update(1 / 60, 8).filter((b) => b.kind === 'force').length, 4);
});

test('explosion : la mèche, puis le feu au sol qui grandit ; la relance remet la mèche', () => {
  const core = Object.assign(Object.create(FlameCore.prototype), { preset: bomb, blownAt: null, staged: new StagedSources(), solver: { simulationTime: 5 } });
  assert.equal(core.recipeBrushes, bomb.brushes);
  core.blownAt = 5; const at = (t) => { core.solver.simulationTime = 5 + t; return core.recipeBrushes[0]; };
  assert.equal(at(0).id, 'reste'); assert.equal(at(0).enabled, false); assert.ok(at(0.5).fuelRate < at(0.7).fuelRate); assert.equal(at(3).fuelRate, bomb.blast.after[0].fuelRate);
  assert.equal(core.recipeBrushes, core.recipeBrushes, 'une seule fois par instant');
  core.blownAt = null; assert.equal(core.recipeBrushes, bomb.brushes);
  assert.equal(aftermath(bomb.blast, 0)[0].enabled, false);
});

test('caisse : fermée au départ, chaque planche retombe à plat sur le sol et y reste', () => {
  const { side } = bomb.crate, boards = crateBoards(bomb.crate);
  assert.equal(boards.length, 32);
  for (const [k, board] of boards.entries()) {
    assert.ok(board.centre.every((v, i) => Math.abs(i === 1 ? v - side / 2 : v) + board.size[i] / 2 <= side * 0.57), `planche ${k}`);
    assert.deepEqual(boardPose(board, k, side, 0, -1).at, board.centre);
    let y = 0, flew = 0;
    for (let i = 1; i <= 240; i += 1) { const p = boardPose(board, k, side, 0, i / 60); assert.ok(p.at.every(Number.isFinite) && p.at[1] >= Math.min(...board.size) / 2 - 1e-9); y = p.at[1]; flew = Math.max(flew, y); }
    const end = boardPose(board, k, side, 0, 4), later = boardPose(board, k, side, 0, 60);
    assert.ok(end.landed && flew > board.centre[1]); assert.ok(Math.hypot(end.at[0] - later.at[0], end.at[2] - later.at[2]) < 1e-3);
    const turns = Math.abs(end.angle) / Math.PI; assert.ok(Math.abs(turns - Math.round(turns)) < 1e-9, 'à plat');
    assert.ok(Math.hypot(...[end.at[0], end.at[2]]) < 13);
  }
});

test('cadrage : le tourbillon et la boule tiennent entre les boutons, au téléphone aussi', () => {
  for (const [id, tall] of [['tornade', 3.75], ['explosion', 4]]) for (const area of [{ width: 390, height: 844, top: 110, bottom: 700, offset: 0 }, { width: 1280, height: 800, top: 60, bottom: 690, offset: 0 }]) {
    const { camera } = getPreset(id), pose = entryCamera(id, camera, area);
    const [top, foot] = projectFractions(pose.position, pose.target, pose.fov, area.width / area.height, area.offset, [[0, tall, 0], [0, 0, 0]]);
    assert.ok(top[1] * area.height >= area.top && foot[1] * area.height <= area.bottom, `${id} ${area.width} : ${top[1]} ${foot[1]}`);
  }
});

test('rien ne change pour les autres recettes', () => {
  for (const preset of PRESETS) if (!['tornade', 'explosion'].includes(preset.id)) for (const key of ['spin', 'blast', 'crate', ...(preset.id === 'jet' ? [] : ['emberSource', 'stream'])]) assert.equal(preset[key], undefined, `${preset.id} ${key}`);
});
