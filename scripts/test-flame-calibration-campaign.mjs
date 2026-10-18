import assert from 'node:assert/strict';
import { FLAME_CALIBRATION_METHOD, FLAME_CALIBRATION_KINDS, FLAME_CALIBRATION_VARIANTS,
  FLAME_CALIBRATION_CHECKPOINTS, evaluateFlameCalibration } from './lib/flame-calibration-campaign.mjs';

function fixture() {
  return { method: FLAME_CALIBRATION_METHOD, sourceBefore: { value: 'a'.repeat(64) },
    sourceAfter: { value: 'a'.repeat(64) }, errors: [],
    cases: FLAME_CALIBRATION_KINDS.map(kind => ({ kind, grid: [64, 64, 128],
      environment: { capabilities: { adapterIsFallback: false } }, errors: [], cleanup: { rollback: true, disposed: true },
      records: FLAME_CALIBRATION_VARIANTS.flatMap((variant, index) => FLAME_CALIBRATION_CHECKPOINTS.map(step => ({
        variant, step, simulationTime: step / 120, emitting: step < 360,
        elapsedMs: step, dispatches: step * 12, camera: { position: [0, 1, 4], target: [0, 1, 0] },
        domain: { center: [0, 4, 0], size: [8, 8, 8] },
        stats: { invalid: 0, densityMin: 0, temperatureMin: 0, flameMin: 0, flameMax: variant === 'off' ? 0 : 1 },
        renderControls: { raySteps: 40, renderScale: 0.42, pressureIterations: 2 },
        fields: { dye: { file: 'dye.f32.gz', bytes: 64 * 64 * 128 * 16,
          sha256: (index < 3 ? 'a' : index.toString()).repeat(64) },
          flame: { file: 'flame.f32.gz', bytes: 64 * 64 * 128 * 4, sha256: index.toString().repeat(64) } },
        image: { file: 'image.png', sha256: 'a'.repeat(64) },
      }))) })) };
}
assert.equal(evaluateFlameCalibration(fixture()).status, 'pass');
for (const corrupt of [
  c => { c.sourceAfter.value = 'b'.repeat(64); },
  c => { c.cases.pop(); },
  c => { c.cases[1].kind = 'torch'; },
  c => { c.cases[0].environment.capabilities.adapterIsFallback = true; },
  c => { c.cases[0].cleanup.disposed = false; },
  c => { c.cases[0].cleanup.rollback = false; },
  c => { c.cases[0].records.pop(); },
  c => { c.cases[0].records[1].simulationTime += 0.01; },
  c => { c.cases[0].records[2].emitting = true; },
  c => { c.cases[0].records[1].camera.position[0] = 1; },
  c => { c.cases[0].records[1].domain.size[0] = 1; },
  c => { c.cases[0].records[1].stats.invalid = 1; },
  c => { c.cases[0].records[1].stats.flameMax = Infinity; },
  c => { c.cases[0].records[1].fields.dye.bytes--; },
  c => { c.cases[0].records[1].image.sha256 = 'missing'; },
  c => { c.cases[0].records.find(r => r.variant === 'lifetime' && r.step === 120).fields.dye.sha256 = 'f'.repeat(64); },
  c => { c.cases[0].records.find(r => r.variant === 'long-life' && r.step === 360).fields.flame.sha256 = '1'.repeat(64); },
  c => { c.cases[0].records.find(r => r.variant === 'outputs' && r.step === 360).fields.dye.sha256 = 'a'.repeat(64); },
  c => { c.errors.push('Device lost'); },
]) {
  const report = fixture(); corrupt(report);
  assert.equal(evaluateFlameCalibration(report).status, 'fail');
}
console.log('[flame-calibration] PASS: clock, ablation, source/hardware, finite fields, evidence and cleanup guards; CPU only.');
