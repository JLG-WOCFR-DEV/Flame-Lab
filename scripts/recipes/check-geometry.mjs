import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PRESETS } from '../../src/core/presets.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import { FRAMING_OFFSET, RECIPES, TIER, VIEWPORT } from './config.mjs';
import { assertGridCalibration, gridGeometry } from './geometry.mjs';

// C72/C82 and C125 references predate the observed grid field. Pin the grid
// from their capture commits to the original capture IDs, without editing the images.
const legacyCapture = '3483db0353fab7bc3814c6443e3c01a8d1ee33af7cf6e2a94a7e46ad7d22a565';
const c125Capture = '2e81bc26821e26d1b2e55d1e990c219931a850d97ff0bcc975e51c993d8338d2';
const legacyReferences = {
  bougie: [legacyCapture, [64, 128, 64], [0.08, 0.16, 0.08]],
  bois: [c125Capture, [64, 128, 64], [0.9, 1.8, 0.9]],
  torche: [c125Capture, [64, 128, 64], [0.5, 1, 0.5]],
  lance: [legacyCapture, [96, 80, 64], [3.5999999999999996, 3, 2.4]],
  fumee: [legacyCapture, [64, 128, 64], [1.4, 2.8, 1.4]],
};

export function currentGrid(id) {
  const preset = PRESETS.find((entry) => entry.id === id);
  assert.ok(preset, `${id} : preset C37 absent.`);
  return gridGeometry(createGridSpec(TIER, preset.worldHeight, preset.aspect));
}

export function checkReferenceGeometry(id, reference, grid = currentGrid(id)) {
  try {
    assert.equal(reference.id, id, 'identifiant de référence incohérent');
    assertGridCalibration(id, grid);
    assert.deepEqual(reference.protocol.calibration[id], RECIPES[id], 'cadrage ou zones de mesure modifiés');
    assert.deepEqual(reference.protocol.viewport, VIEWPORT, 'dimensions de capture modifiées');
    assert.equal(reference.protocol.dpr, 1, 'DPR de capture modifié');
    assert.equal(reference.protocol.framingOffset ?? 0, FRAMING_OFFSET, 'décalage de cadrage modifié');
    let capturedGrid = reference.grid;
    if (capturedGrid === undefined) {
      const legacy = legacyReferences[id];
      assert.ok(legacy && reference.provenance.captureSha256 === legacy[0], 'grille de référence absente');
      capturedGrid = { tier: 'M', dims: legacy[1], worldSize: legacy[2] };
    }
    assert.deepEqual(capturedGrid, grid, `grille de référence différente de la grille courante ${grid.dims.join(' × ')}`);
  } catch (error) {
    throw new Error(`${id} : ${error.message}. Vérifier scripts/recipes/config.mjs, puis relancer `
      + `npm run recipes:baseline -- --recipes ${id} et npm run recipes:check.`, { cause: error });
  }
}

export async function readGeometryReference(id) {
  return JSON.parse(await readFile(new URL(`../../baselines/recipes/${id}.json`, import.meta.url), 'utf8'));
}
