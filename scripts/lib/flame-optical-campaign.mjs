import assert from 'node:assert/strict';
export const FLAME_OPTICAL_CAMPAIGN_METHOD = 'held-fields-lifetime-optics-campaign-v1';
export function evaluateFlameOpticalCampaign(report) {
  try {
    assert.equal(report.method, FLAME_OPTICAL_CAMPAIGN_METHOD);
    assert.match(report.sourceBefore.value, /^[a-f0-9]{64}$/);
    assert.equal(report.sourceBefore.value, report.sourceAfter.value, 'Source drift');
    assert.equal(report.environment.capabilities.adapterIsFallback, false);
    assert.deepEqual(report.environment.grid, [64, 64, 128]);
    assert.deepEqual(report.errors, []);
    assert.equal(report.cleanup.rollback, true); assert.equal(report.cleanup.disposed, true);
    assert.equal(report.integrals.length, 24);
    assert.deepEqual(report.integrals.map(({ sigma, distance }) => ({ sigma, distance })),
      [0, 1e-12, 1e-6, 0.001, 0.1, 1, 4, 100].flatMap(sigma =>
        [0.0001, 0.75, 3].map(distance => ({ sigma, distance }))));
    for (const row of report.integrals) {
      const tau = row.sigma * row.distance;
      const expected = row.sigma === 0 ? row.distance : -Math.expm1(-tau) / row.sigma;
      assert(Number.isFinite(row.weight) && Number.isFinite(row.transmittance));
      assert(Math.abs(row.weight - expected) <= 2e-6 * Math.max(expected, 1e-8), 'GPU homogeneous interval weight');
      assert(Math.abs(row.transmittance - Math.exp(-tau)) <= 2e-6, 'GPU transmittance');
    }
    assert.deepEqual(report.shapes.map(item => item.kind), ['torch', 'jet']);
    for (const item of report.shapes) {
      for (const field of ['dye', 'flame']) assert.match(item.fieldsBefore[field], /^[a-f0-9]{64}$/);
      assert.deepEqual(item.fieldsBefore, item.fieldsAfter, 'Rendering changed fields');
      assert.deepEqual(item.records.map(r => r.phase), ['off-before', 'on', 'off-after', 'restored-on', 'restored-off']);
      const [off, on, rollback, restoredOn, restoredOff] = item.records;
      assert.equal(off.opticalActive, 0); assert.equal(on.opticalActive, 1);
      assert.equal(rollback.opticalActive, 0); assert.equal(restoredOn.opticalActive, 0);
      assert.equal(restoredOff.opticalActive, 0);
      assert.equal(off.rgbaSha256, rollback.rgbaSha256, 'Image rollback changed');
      assert.notEqual(off.rgbaSha256, on.rgbaSha256, 'Optical experiment has no visible effect');
      assert.equal(rollback.rgbaSha256, restoredOn.rgbaSha256, 'Missing life fails historical fallback');
      assert.equal(restoredOn.rgbaSha256, restoredOff.rgbaSha256);
      for (const r of item.records) {
        assert.match(r.rgbaSha256, /^[a-f0-9]{64}$/);
        assert(Number.isFinite(r.mean) && Number.isFinite(r.centerMean));
        assert.equal(r.simulationTime, off.simulationTime, 'Captured fields advanced');
        assert(Math.abs(r.simulationTime - 1) < 1e-9);
        assert.deepEqual(r.camera, off.camera); assert.equal(r.width, off.width); assert.equal(r.height, off.height);
        assert.match(r.image.sha256, /^[a-f0-9]{64}$/);
      }
    }
    const [transparent, low, high] = report.synthetic.absorption;
    assert.deepEqual(report.synthetic.absorption.map(r => r.opacity), [0, 0.2, 0.5]);
    assert.deepEqual(report.synthetic.emission.map(r => r.life), [0, 1]);
    assert(low.centerMean < transparent.centerMean - 1, 'Flame-only absorption skipped by smoke occupancy');
    assert(high.centerMean < low.centerMean - 1, 'Opacity is not monotone');
    const [dead, alive] = report.synthetic.emission;
    assert(alive.mean > dead.mean + 0.1, 'Lifetime emission mask inactive');
    assert.equal(report.synthetic.resetOpticalActive, 0);
    for (const r of [...report.synthetic.absorption, ...report.synthetic.emission]) {
      assert.equal(r.opticalActive, 1);
      assert.match(r.image.sha256, /^[a-f0-9]{64}$/);
      assert(Number.isFinite(r.mean) && Number.isFinite(r.centerMean));
    }
    return { status: 'pass', shaderAndFallback: 'pass', visualReview: 'required', fullFramePerformance: 'unmeasured' };
  } catch (error) { return { status: 'fail', reason: error.message.split('\n')[0] }; }
}
