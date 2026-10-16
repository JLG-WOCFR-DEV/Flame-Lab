import assert from 'node:assert/strict';
import { FLAME_OPTICAL_CAMPAIGN_METHOD, evaluateFlameOpticalCampaign } from './lib/flame-optical-campaign.mjs';
function fixture() {
  const base = { simulationTime: 1, camera: { position: [1, 2, 3], target: [0, 1, 0] },
    width: 1280, height: 640, mean: 40, centerMean: 40, image: { sha256: 'b'.repeat(64) } };
  return { method: FLAME_OPTICAL_CAMPAIGN_METHOD,
    sourceBefore: { value: 'a'.repeat(64) }, sourceAfter: { value: 'a'.repeat(64) },
    environment: { grid: [64, 64, 128], capabilities: { adapterIsFallback: false } },
    errors: [], cleanup: { rollback: true, disposed: true },
    integrals: [0, 1e-12, 1e-6, .001, .1, 1, 4, 100].flatMap(sigma =>
      [.0001, .75, 3].map(distance => ({ sigma, distance, transmittance: Math.exp(-sigma * distance),
        weight: sigma === 0 ? distance : -Math.expm1(-sigma * distance) / sigma }))),
    shapes: ['torch', 'jet'].map(kind => ({ kind,
      fieldsBefore: { dye: 'a'.repeat(64), flame: 'b'.repeat(64) }, fieldsAfter: { dye: 'a'.repeat(64), flame: 'b'.repeat(64) },
      records: ['off-before', 'on', 'off-after', 'restored-on', 'restored-off'].map(phase => ({
        ...structuredClone(base), phase, opticalActive: phase === 'on' ? 1 : 0,
        rgbaSha256: (phase === 'on' ? 'a' : 'b').repeat(64),
      })) })), synthetic: {
      absorption: [0, .2, .5].map((opacity, i) => ({ ...base, opacity, opticalActive: 1, centerMean: 200 - i * 50 })),
      emission: [0, 1].map(life => ({ ...base, life, opticalActive: 1, mean: life * 20 })), resetOpticalActive: 0,
    } };
}
assert.equal(evaluateFlameOpticalCampaign(fixture()).status, 'pass');
for (const corrupt of [
  r => { r.sourceAfter.value = 'b'.repeat(64); }, r => { r.integrals.pop(); },
  r => { r.integrals[1].distance = .2; }, r => { r.integrals[3].weight += .01; },
  r => { r.integrals[6].weight = NaN; }, r => { r.cleanup.rollback = false; },
  r => { r.environment.capabilities.adapterIsFallback = true; },
  r => { r.shapes[0].fieldsAfter.dye = 'c'.repeat(64); },
  r => { r.shapes[0].records[2].rgbaSha256 = 'a'.repeat(64); },
  r => { r.shapes[0].records[3].opticalActive = 1; },
  r => { r.shapes[0].records[3].rgbaSha256 = 'a'.repeat(64); },
  r => { r.shapes[1].records[1].simulationTime += .01; },
  r => { r.synthetic.absorption[2].centerMean = 255; },
  r => { r.synthetic.resetOpticalActive = 1; }, r => { r.errors.push('Shader failed'); },
]) { const report = fixture(); corrupt(report); assert.equal(evaluateFlameOpticalCampaign(report).status, 'fail'); }
console.log('[flame-optical-campaign] PASS: source, quadrature, held fields, rollback, restoration, occupancy and reset evidence guards; CPU only.');
