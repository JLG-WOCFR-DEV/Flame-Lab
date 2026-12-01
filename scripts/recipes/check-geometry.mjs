import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { getPreset } from '../../src/core/presets.ts';
import { createGridSpec } from '../../src/core/sim/gridSpec.ts';
import { brasierCalibration, TIER, VIEWPORT } from './config.mjs';
import { assertGridCalibration, gridGeometry } from './geometry.mjs';
import { prepareRecipeCapture } from './clock.mjs';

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
  const preset = getPreset(id);
  return gridGeometry(createGridSpec(TIER, preset.worldHeight, preset.aspect));
}

/** Only the bench façade and the RAF queue are needed to run the real capture setup on CPU. */
function captureProbe(grid) {
  let pose;
  const view = { enabled: false, offsetY: 0, fullHeight: VIEWPORT.height };
  const core = {
    camera: { view }, solverForTools: { grid }, renderProfile: 'balanced',
    getCameraPose: () => pose, setCameraPose: (camera) => { pose = camera; },
    setFramingOffset(fraction) {
      view.enabled = fraction !== 0;
      view.offsetY = fraction * view.fullHeight;
    },
    stop() {}, setPaused() {}, resetSimulation() {}, onMetrics() {}, setPreset() {}, setTier() {}, warmup() {},
  };
  const window = { __FLAME_CORE__: core, addEventListener() {},
    requestAnimationFrame: (fn) => queueMicrotask(() => fn(0)) };
  const document = { addEventListener() {} };
  return {
    async evaluate(fn, args) {
      return structuredClone(await runInNewContext(`(${fn})(args)`, { window, document, args }));
    },
  };
}

export async function checkReferenceGeometry(id, reference, grid = currentGrid(id), prepare = prepareRecipeCapture) {
  try {
    assert.equal(reference.id, id, 'identifiant de référence incohérent');
    assertGridCalibration(id, grid);
    const framing = await prepare(captureProbe(grid), id);
    if (id === 'brasier') assert.deepEqual(framing.calibration, brasierCalibration(getPreset(id), grid),
      'calibration de capture différente du preset et de la grille courants');
    assert.deepEqual(reference.protocol.calibration[id], framing.calibration, 'cadrage ou zones de mesure modifiés');
    assert.deepEqual(reference.protocol.calibration[id].camera, framing.camera, 'pose appliquée différente de la référence');
    assert.deepEqual(reference.protocol.viewport, VIEWPORT, 'dimensions de capture modifiées');
    assert.equal(reference.protocol.dpr, 1, 'DPR de capture modifié');
    assert.equal(reference.protocol.framingOffset ?? 0, framing.framingOffset, 'décalage appliqué différent de la référence');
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
