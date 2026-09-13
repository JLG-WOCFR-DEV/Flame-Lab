import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { decodeVolumeFieldTexture, encodeVolumeFieldTexture } from '../src/volume/fieldMigration.ts';

const vite = await createServer({
  root: new URL('..', import.meta.url).pathname,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});
try {
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const grid = [2, 1, 1];
  const fields = {
    format: 'rgba16float',
    sourceGrid: grid,
    domainWorldSize: grid,
    capturedAtSimulationTime: 2,
    velocity: encodeVolumeFieldTexture(new Float32Array(8), grid),
    dye: encodeVolumeFieldTexture(new Float32Array([1, 2, 3, 1, 3, 4, 5, 1]), grid),
  };
  function makeHost() {
    const writes = new Map();
    return {
      gridX: 2, gridY: 1, gridZ: 1,
      volumeWorldSize: { x: 2, y: 1, z: 1 },
      velocityA: 'velocityA', velocityB: 'velocityB', dyeA: 'dyeA', dyeB: 'dyeB',
      fuelReactionActive: false,
      writePreparedFieldTexture(texture, field) { writes.set(texture, field); },
      renderer: { async computeAsync() {} },
      writes,
    };
  }
  const legacyHost = makeHost();
  await VolumeFireEngine.prototype.restoreFieldSnapshot.call(legacyHost, fields, 'stretch');
  assert.deepEqual(
    [...decodeVolumeFieldTexture(legacyHost.writes.get('dyeA'))],
    [1, 2, 3, 0, 3, 4, 5, 0],
    'legacy alpha was padding, never deposited fuel; preserve density, heat and age',
  );
  assert.equal(decodeVolumeFieldTexture(fields.dye)[3], 1, 'restore must not mutate its snapshot');
  assert.equal(legacyHost.fuelReactionActive, false);

  const fuelHost = makeHost();
  await VolumeFireEngine.prototype.restoreFieldSnapshot.call(fuelHost, {
    ...fields, dyeLayout: 'density-temperature-age-visual-fuel-v1',
  }, 'conservative');
  assert.deepEqual([...decodeVolumeFieldTexture(fuelHost.writes.get('dyeA'))], [1, 2, 3, 1, 3, 4, 5, 1]);
  assert.equal(fuelHost.fuelReactionActive, true, 'restored fuel must react even without active emitters');

  const invalidHost = makeHost();
  await assert.rejects(() => VolumeFireEngine.prototype.restoreFieldSnapshot.call(invalidHost, {
    ...fields, dyeLayout: 'unknown-v2',
  }, 'stretch'), /canaux dye/i);
  assert.equal(invalidHost.writes.size, 0, 'unknown semantics must fail before the first GPU upload');

  const captureHost = {
    ...makeHost(),
    assertAlive() {},
    simulationTime: 2,
    dyeReadNode: { value: 'dyeA' },
    device: { queue: { async onSubmittedWorkDone() {} } },
    async readNativeTexture3D(_texture, label) { return fields[label]; },
  };
  const captured = await VolumeFireEngine.prototype.captureFieldSnapshot.call(captureHost);
  assert.equal(captured.dyeLayout, 'density-temperature-age-visual-fuel-v1', 'new GPU snapshots identify alpha semantics');

  console.log('[fuel-field-snapshot:behavior] legacy alpha cleared, RGB preserved, current fuel restored and reaction resumed.');
} finally {
  await vite.close();
}
