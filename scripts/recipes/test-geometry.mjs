import assert from 'node:assert/strict';
import test from 'node:test';
import { IDS, FRAMING_OFFSET, RECIPES, VIEWPORT } from './config.mjs';
import { checkReferenceGeometry, currentGrid, readGeometryReference } from './check-geometry.mjs';
import { installClock, prepareRecipeCapture } from './clock.mjs';

for (const id of IDS) test(`C37 : domaine, grille et cadrage de la référence ${id}`, async () => {
  await checkReferenceGeometry(id, await readGeometryReference(id));
});

test('C37 : une hauteur, une grille ou un cadrage périmés demandent une nouvelle référence', async () => {
  const id = 'brasier', grid = currentGrid(id);
  const reference = { id, grid, protocol: {
    calibration: { [id]: RECIPES[id] }, viewport: VIEWPORT, dpr: 1, framingOffset: FRAMING_OFFSET,
  } };
  const hint = /npm run recipes:baseline -- --recipes brasier.*npm run recipes:check/;
  await checkReferenceGeometry(id, reference);
  await assert.rejects(checkReferenceGeometry(id, reference, { ...grid, worldSize: [1.6, 3.2, 1.6] }), hint);
  await assert.rejects(checkReferenceGeometry(id, reference, { ...grid, dims: [128, 224, 128] }), hint);
  const moved = structuredClone(reference);
  moved.protocol.calibration[id].camera.fov += 1;
  await assert.rejects(checkReferenceGeometry(id, moved), hint);
  const withoutGrid = { ...reference, grid: undefined };
  await assert.rejects(checkReferenceGeometry(id, withoutGrid), hint);
});

test('C37 : un décalage de +0,02 seulement à l’application échoue malgré la déclaration inchangée', async () => {
  const id = 'brasier', reference = await readGeometryReference(id);
  const offsetOnlyAtApply = (page, recipe) => prepareRecipeCapture({
    evaluate: (fn, input) => page.evaluate(fn, fn === installClock
      ? { ...input, framingOffset: input.framingOffset + 0.02 }
      : input),
  }, recipe);
  await assert.rejects(checkReferenceGeometry(id, reference, currentGrid(id), offsetOnlyAtApply),
    /décalage appliqué différent de la référence/);
});
