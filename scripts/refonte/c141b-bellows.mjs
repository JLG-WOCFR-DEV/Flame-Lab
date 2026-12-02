import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { getPreset } from '../../src/core/presets.ts';
import { createToolSession } from '../../src/core/tools.ts';
import { WetFuel } from '../../src/core/sim/emitters.ts';
import { PaddleRunoff } from '../../src/core/paddleRunoff.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';

const recipe = getPreset('brasier');
const h = recipe.worldHeight;
const grid = createGridSpec('S', h, recipe.aspect);
const scale = Math.min(
  ...grid.worldSize.map((n, i) => n / [1.65, 2.4, 1.25][i]),
);
const pose = {
  center: [0, 0.9, 0],
  angle: 0.65,
  halfSize: [
    0.32 * scale,
    Math.max(grid.cellSize, 0.045 * scale),
    0.22 * scale,
  ],
};
const wet = new WetFuel(),
  runoff = new PaddleRunoff(),
  session = createToolSession();
const samples = [];
for (let tick = 1; tick <= 465; tick++) {
  const blow = tick > 285;
  const jets = session.update(1 / 60, {
    tool: blow ? 'souffle' : 'eau',
    active: blow
      ? !process.env.C141B_BELLOWS_OFF
      : tick > 120 && tick <= 240 && !process.env.C141B_WATER_OFF,
    point: blow ? [-0.45, 0.02, 0] : pose.center,
    cameraForward: [0, 0, -1],
    domainHeight: h,
    room: 7,
  });
  runoff.step(
    pose,
    jets.find((j) => j.kind === 'quench'),
    1 / 60,
    h,
  );
  wet.apply(
    recipe.brushes[0],
    [
      ...jets.filter((j) => j.kind !== 'quench' || !runoff.intercepted),
      ...runoff.impacts,
    ],
    h,
    1 / 60,
    (tick - 1) / 60,
  );
  if ([120, 180, 240, 285, 286, 300, 330, 360, 405, 465].includes(tick))
    samples.push({
      tick,
      bed: [...wet.bed],
      heat: Array.from(wet.bed, (_, i) =>
        Math.fround(wet.heatAt(i, tick / 60)),
      ),
    });
}
const resting = samples.find((s) => s.tick === 285).bed;
assert.equal(Math.min(...resting), 0, 'transition mouillée');
assert.equal(samples.at(-1).bed[resting.indexOf(0)], 255, 'retour au sec');
const path = new URL(
  '../../crates/flame-core/tests/fixtures/c141b-bellows.json',
  import.meta.url,
);
const json = JSON.stringify(samples) + '\n';
if (process.argv.includes('--write')) writeFileSync(path, json);
else assert.equal(readFileSync(path, 'utf8'), json);
