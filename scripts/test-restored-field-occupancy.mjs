import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const { encodeVolumeFieldTexture, decodeVolumeFieldTexture, VOLUME_DYE_FUEL_LAYOUT } =
    await vite.ssrLoadModule('/src/volume/fieldMigration.ts');
  const { maxPoolDensityField } = await vite.ssrLoadModule('/src/volume/coarseDensityOccupancy.ts');
  const grid = [4, 4, 4];
  const values = new Float32Array(4 * 64);
  values[4 * 21] = .75; values[4 * 21 + 1] = 3.5;
  const fields = { format: 'rgba16float', dyeLayout: VOLUME_DYE_FUEL_LAYOUT,
    sourceGrid: grid, domainWorldSize: grid, capturedAtSimulationTime: 1.83,
    velocity: encodeVolumeFieldTexture(new Float32Array(values.length), grid),
    dye: encodeVolumeFieldTexture(values, grid) };
  for (const mode of ['stretch', 'conservative']) {
    let uploaded = null;
    let occupancy = maxPoolDensityField({ density: new Float32Array(64), fine: grid });
    const events = [];
    const host = { gridX: 4, gridY: 4, gridZ: 4, volumeWorldSize: {x:4,y:4,z:4},
      velocityA:'velocityA', velocityB:'velocityB', dyeA:'dyeA', dyeB:'dyeB',
      clearFlamePass:'flame', clearPressurePass:'pressure', clearEmissionPass:'emission', downsampleCoarseDensityPass:'occupancy',
      writePreparedFieldTexture(texture, field) {
        events.push(`write:${texture}`);
        if(texture === 'dyeA') uploaded = decodeVolumeFieldTexture(field);
      }, renderer: { async computeAsync(pass) {
        events.push(pass);
        if(pass === 'occupancy') {
          assert.ok(uploaded, 'Occupancy cannot be rebuilt before dye upload');
          occupancy = maxPoolDensityField({ fine:grid,
            density: Array.from({length:64},(_,i)=>uploaded[4*i]),
            temperature: Array.from({length:64},(_,i)=>uploaded[4*i+1]) });
        }
      } } };
    const report = await VolumeFireEngine.prototype.restoreFieldSnapshot.call(host, fields, mode);
    assert.ok(occupancy.densityMax[0] > .7,
      'Restored nonempty dye must be visible to the empty-space reject before any simulation step');
    assert.equal(occupancy.temperatureMax[0], 3.5);
    assert.equal(report.relativeSmokeMassErrorAfter, 0);
    assert.deepEqual(events,['write:velocityA','write:velocityB','write:dyeA','write:dyeB',
      'flame','pressure','emission','occupancy']);
    assert.equal(host.timelineClearDispatchPending,false);
  }
  console.log('[restored-field-occupancy] PASS: actual restore publishes density/temperature majorants before paused rendering; CPU dispatch mirror, native GPU proof separate.');
} finally { await vite.close(); }
