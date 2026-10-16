import assert from 'node:assert/strict';

export const FLAME_CALIBRATION_METHOD = 'fixed-clock-flame-ablation-campaign-v1';
export const FLAME_CALIBRATION_KINDS = Object.freeze(['torch', 'jet']);
export const FLAME_CALIBRATION_VARIANTS = Object.freeze([
  'off', 'lifetime', 'long-life', 'outputs', 'expansion', 'shredding', 'combined',
]);
export const FLAME_CALIBRATION_CHECKPOINTS = Object.freeze([0, 120, 360, 480]);

/** A numerical/evidence verdict. Image quality and whole-frame performance are separate. */
export function evaluateFlameCalibration(campaign) {
  try {
    assert.equal(campaign.method, FLAME_CALIBRATION_METHOD);
    assert.match(campaign.sourceBefore.value, /^[a-f0-9]{64}$/);
    assert.equal(campaign.sourceBefore.value, campaign.sourceAfter.value, 'Sources changed');
    assert.deepEqual(campaign.errors, []);
    assert.equal(campaign.cases.length, FLAME_CALIBRATION_KINDS.length);
    for (const kind of FLAME_CALIBRATION_KINDS) {
      const matches = campaign.cases.filter(item => item.kind === kind);
      assert.equal(matches.length, 1, 'Missing or duplicate fixture');
      const item = matches[0];
      assert.deepEqual(item.grid, [64, 64, 128]);
      assert.equal(item.environment.capabilities.adapterIsFallback, false, 'Hardware adapter unconfirmed');
      assert.equal(item.cleanup.rollback, true);
      assert.equal(item.cleanup.disposed, true);
      assert.deepEqual(item.errors, []);
      assert.equal(item.records.length, FLAME_CALIBRATION_VARIANTS.length * FLAME_CALIBRATION_CHECKPOINTS.length);
      for (const variant of FLAME_CALIBRATION_VARIANTS) {
        const records = item.records.filter(record => record.variant === variant);
        assert.deepEqual(records.map(record => record.step), FLAME_CALIBRATION_CHECKPOINTS);
        for (const record of records) {
          assert(Math.abs(record.simulationTime - record.step / 120) < 1e-9, 'Wrong simulated clock');
          assert.equal(record.emitting, record.step < 360, 'Wrong source phase');
          assert.equal(record.stats.invalid, 0, 'Non-finite field');
          assert(record.stats.densityMin >= 0 && record.stats.temperatureMin >= 0);
          assert(record.stats.flameMin >= 0 && record.stats.flameMax <= 1);
          assert(Number.isFinite(record.elapsedMs) && record.elapsedMs >= 0);
          assert(Number.isInteger(record.dispatches) && record.dispatches >= 0);
          assert.equal(record.renderControls.raySteps, 40);
          assert.equal(record.renderControls.renderScale, 0.42);
          assert.equal(record.renderControls.pressureIterations, 2);
          assert.deepEqual(record.camera, item.records[0].camera, 'Camera changed');
          assert.deepEqual(record.domain, item.records[0].domain, 'Domain changed');
          for (const field of ['dye', 'flame']) {
            assert.match(record.fields[field].sha256, /^[a-f0-9]{64}$/);
            assert.match(record.fields[field].file, /\.f32\.gz$/);
            assert.equal(record.fields[field].bytes, 64 * 64 * 128 * 4 * (field === 'dye' ? 4 : 1));
          }
          assert.match(record.image.file, /\.png$/);
          assert.match(record.image.sha256, /^[a-f0-9]{64}$/);
        }
      }
      for (const step of FLAME_CALIBRATION_CHECKPOINTS) {
        const at = variant => item.records.find(record => record.variant === variant && record.step === step);
        assert.equal(at('off').fields.dye.sha256, at('lifetime').fields.dye.sha256, 'Zero-output field changes dye');
        assert.equal(at('off').stats.flameMax, 0, 'Disabled flame not clear');
      }
      const at = variant => item.records.find(record => record.variant === variant && record.step === 360);
      assert.notEqual(at('lifetime').fields.flame.sha256, at('long-life').fields.flame.sha256, 'Lifetime experiment has no effect');
      for (const variant of ['outputs', 'expansion', 'shredding', 'combined']) {
        assert.notEqual(at('off').fields.dye.sha256, at(variant).fields.dye.sha256, variant + ' experiment has no effect');
      }
    }
    return { status: 'pass', numericalEvidence: 'pass', visualReview: 'required', fullFramePerformance: 'unmeasured' };
  } catch (error) {
    return { status: 'fail', numericalEvidence: 'unconfirmed', reason: error.message };
  }
}
