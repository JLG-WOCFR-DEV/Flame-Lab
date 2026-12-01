import assert from 'node:assert/strict';
import test from 'node:test';
import { IDS, FRAMING_OFFSET, RECIPES, VIEWPORT } from './config.mjs';
import { checkReferenceGeometry, currentGrid, readGeometryReference } from './check-geometry.mjs';

for (const id of IDS) test(`C37 : domaine, grille et cadrage de la référence ${id}`, async () => {
  checkReferenceGeometry(id, await readGeometryReference(id));
});

test('C37 : une hauteur, une grille ou un cadrage périmés demandent une nouvelle référence', () => {
  const id = 'brasier', grid = currentGrid(id);
  const reference = { id, grid, protocol: {
    calibration: { [id]: RECIPES[id] }, viewport: VIEWPORT, dpr: 1, framingOffset: FRAMING_OFFSET,
  } };
  const hint = /npm run recipes:baseline -- --recipes brasier.*npm run recipes:check/;
  assert.doesNotThrow(() => checkReferenceGeometry(id, reference));
  assert.throws(() => checkReferenceGeometry(id, reference, { ...grid, worldSize: [1.6, 3.2, 1.6] }), hint);
  assert.throws(() => checkReferenceGeometry(id, reference, { ...grid, dims: [128, 224, 128] }), hint);
  const moved = structuredClone(reference);
  moved.protocol.calibration[id].camera.fov += 1;
  assert.throws(() => checkReferenceGeometry(id, moved), hint);
  const withoutGrid = { ...reference, grid: undefined };
  assert.throws(() => checkReferenceGeometry(id, withoutGrid), hint);
});
