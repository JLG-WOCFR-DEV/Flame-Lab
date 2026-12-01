import assert from 'node:assert/strict';
import { RECIPES, TIER } from './config.mjs';

export function gridGeometry({ tier, dims, worldSize }) {
  return { tier, dims, worldSize };
}

export function assertGridCalibration(id, grid) {
  assert.equal(grid?.tier, TIER, `${id} : grille ${TIER} attendue.`);
  assert.ok(grid.dims?.length === 3 && grid.dims.every((n) => Number.isInteger(n) && n > 0),
    `${id} : dimensions de grille invalides.`);
  assert.ok(grid.worldSize?.length === 3 && grid.worldSize.every((n) => Number.isFinite(n) && n > 0),
    `${id} : dimensions du domaine invalides.`);
  const [width, height, depth] = grid.worldSize;
  const expected = RECIPES[id].domain;
  assert.ok(Math.abs(height - expected.height) < 1e-9 &&
    Math.abs(width / (2 * height) - expected.halfWidth) < 1e-9 &&
    Math.abs(depth / (2 * height) - expected.halfDepth) < 1e-9,
  `${id} : domaine ${grid.worldSize.join(' × ')} m incompatible avec le cadrage C37. Adapter scripts/recipes/config.mjs.`);
}
