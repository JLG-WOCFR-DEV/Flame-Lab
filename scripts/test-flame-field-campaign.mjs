import assert from 'node:assert/strict';
import { FLAME_FIELD_CAMPAIGN_METHOD, FLAME_FIELD_CAMPAIGN_PHASES, evaluateFlameFieldCampaign } from './lib/flame-field-campaign.mjs';

function fixture() {
  const phases = FLAME_FIELD_CAMPAIGN_PHASES.map(phase => ({
    name: phase.name, environment: { capabilities: { adapterIsFallback: false } }, errors: [],
    cleanup: { rollback: true, disposed: true }, report: { grid: phase.grid, result: 'PASS' },
  }));
  phases[0].report.method = 'flame-field-gpu-explicit-phases-v1';
  phases[0].report.results = ['lifetime-120-zero-gains', 'zero-lifespan', 'half-cell-transport',
    'pre-depletion-soot-no-cooling', 'heat-ceiling', 'shredding', 'expansion', 'actual-resolve-source'].map(phase => ({ phase }));
  for (const phase of phases.slice(1, 3)) {
    phase.report.method = 'flame-domain-explicit-phases-v1';
    phase.report.reductionCases = ['lane-0', 'lane-63', 'edge', 'density-only', 'signed-motion', 'zero-dt', 'nonfinite-edge'].map(name => ({ name }));
    phase.report.parity = ['still', 'transport'].map(phase => ({ phase, bitEqual: true }));
  }
  phases[3].report.method = 'flame-domain-shape-parity-v1';
  phases[3].report.cases = ['torch', 'jet'].map(kind => ({
    kind, flameError: 0, dyeError: 0, dense: { stats: { invalid: 0 } }, boxed: { stats: { invalid: 0 } },
    readbackHashes: { method: 'sha256-decoded-float32-readback-values-v1',
      denseFlame: 'a'.repeat(64), boxedFlame: 'a'.repeat(64), denseDye: 'b'.repeat(64), boxedDye: 'b'.repeat(64) },
  }));
  phases[4].report = { grid: [64, 64, 128], method: 'flame-domain-cost-matrix-v1', errors: [],
    cases: ['sparse-still', 'sparse-moving', 'full'].map(scenario => ({
      scenario, grid: [64, 64, 128], iterations: 80, rounds: 9, denseMs: 1, boxedMs: 0.8,
      samples: Array.from({ length: 9 }, (_, round) => (round % 2 ? [true, false] : [false, true])
        .map(boxed => ({ boxed, msPerStep: boxed ? 0.8 : 1 }))).flat(),
    })),
  };
  return { method: FLAME_FIELD_CAMPAIGN_METHOD, sourceBefore: { value: 'a'.repeat(64) }, sourceAfter: { value: 'a'.repeat(64) }, errors: [], phases };
}
assert.equal(evaluateFlameFieldCampaign(fixture()).status, 'pass');
// A claimed acceptance cannot hide a measured regression on the full support.
const slower = fixture(), full = slower.phases[4].report.cases[2];
full.accepted = true; full.boxedMs = 1.2;
for (const sample of full.samples) if (sample.boxed) sample.msPerStep = 1.2;
assert.equal(evaluateFlameFieldCampaign(slower).status, 'no-go');
for (const corrupt of [
  c => { c.sourceAfter.value = 'b'.repeat(64); },
  c => { c.phases.pop(); },
  c => { c.phases[1] = structuredClone(c.phases[0]); },
  c => { c.phases[0].environment.capabilities.adapterIsFallback = true; },
  c => { c.phases[0].environment.capabilities.adapterIsFallback = null; },
  c => { c.phases[0].report.results.pop(); },
  c => { c.phases[1].report.reductionCases.pop(); },
  c => { c.phases[2].report.grid = [16, 16, 32]; },
  c => { c.phases[3].report.cases[1].flameError = 1e-8; },
  c => { c.phases[3].report.cases[0].boxed.stats.invalid = 1; },
  c => { c.phases[3].report.cases[0].readbackHashes.boxedDye = 'c'.repeat(64); },
  c => { c.phases[4].report.cases[0].samples.pop(); },
  c => { c.phases[4].report.cases[0].samples[0].msPerStep = NaN; },
  c => { c.phases[4].report.cases[0].denseMs = 0.1; },
  c => { c.phases[0].cleanup.rollback = false; },
  c => { c.phases[0].cleanup.disposed = false; },
  c => { c.phases[0].errors.push('GPU lost'); },
  c => { c.errors.push('Cleanup failed'); },
]) {
  const campaign = fixture(); corrupt(campaign);
  assert.equal(evaluateFlameFieldCampaign(campaign).status, 'fail');
}
console.log('[flame-field-campaign] PASS: raw timing verdict, incomplete/corrupt evidence, hardware, source drift, parity and cleanup guards; CPU only.');
