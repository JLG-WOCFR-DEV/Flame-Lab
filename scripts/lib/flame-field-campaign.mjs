import assert from 'node:assert/strict';

export const FLAME_FIELD_CAMPAIGN_METHOD = 'flame-field-local-browser-campaign-v1';
export const FLAME_FIELD_CAMPAIGN_PHASES = Object.freeze([
  { name: 'field-small', query: '?small=1', grid: [16, 16, 32], action: 'field' },
  { name: 'bounds-edge', query: '?edge=1', grid: [17, 19, 33], action: 'bounds' },
  { name: 'bounds-safe', query: '', grid: [64, 64, 128], action: 'bounds' },
  { name: 'shapes-safe', query: '', grid: [64, 64, 128], action: 'shapes' },
  { name: 'cost-safe', query: '', grid: [64, 64, 128], action: 'cost' },
]);

/** Missing evidence, software adapters and incomplete timings never grant a GO. */
export function evaluateFlameFieldCampaign(campaign) {
  try {
    assert.equal(campaign.method, FLAME_FIELD_CAMPAIGN_METHOD);
    assert.equal(campaign.sourceBefore.value, campaign.sourceAfter.value, 'Sources changed during campaign');
    assert.match(campaign.sourceBefore.value, /^[a-f0-9]{64}$/);
    assert.deepEqual(campaign.errors, [], 'Browser or cleanup error');
    assert.equal(campaign.phases.length, FLAME_FIELD_CAMPAIGN_PHASES.length, 'Incomplete campaign');
    for (const expected of FLAME_FIELD_CAMPAIGN_PHASES) {
      const matches = campaign.phases.filter(phase => phase.name === expected.name);
      assert.equal(matches.length, 1, 'Missing or duplicate phase: ' + expected.name);
      const phase = matches[0];
      assert.deepEqual(phase.report.grid, expected.grid, 'Wrong grid: ' + expected.name);
      assert.equal(phase.environment.capabilities.adapterIsFallback, false, 'Hardware adapter unconfirmed');
      assert.deepEqual(phase.errors, []);
      assert.equal(phase.cleanup?.rollback, true, 'Rollback not confirmed');
      assert.equal(phase.cleanup?.disposed, true, 'Disposal not confirmed');
      if (expected.action !== 'cost') assert.equal(phase.report.result, 'PASS');
      if (expected.action === 'field') {
        assert.equal(phase.report.method, 'flame-field-gpu-explicit-phases-v1');
        assert.deepEqual(phase.report.results.map(item => item.phase), [
          'lifetime-120-zero-gains', 'zero-lifespan', 'half-cell-transport',
          'pre-depletion-soot-no-cooling', 'heat-ceiling', 'shredding',
          'expansion', 'actual-resolve-source',
        ]);
      }
      if (expected.action === 'bounds') {
        assert.equal(phase.report.method, 'flame-domain-explicit-phases-v1');
        assert.deepEqual(phase.report.reductionCases.map(item => item.name), [
          'lane-0', 'lane-63', 'edge', 'density-only', 'signed-motion', 'zero-dt', 'nonfinite-edge',
        ]);
        assert.deepEqual(phase.report.parity.map(item => item.phase), ['still', 'transport']);
        assert(phase.report.parity.every(item => item.bitEqual === true));
      }
      if (expected.action === 'shapes') {
        assert.equal(phase.report.method, 'flame-domain-shape-parity-v1');
        assert.deepEqual(phase.report.cases.map(item => item.kind), ['torch', 'jet']);
        for (const item of phase.report.cases) {
          assert.equal(item.flameError, 0);
          assert.equal(item.dyeError, 0);
          assert.equal(item.dense.stats.invalid, 0);
          assert.equal(item.boxed.stats.invalid, 0);
          assert.equal(item.readbackHashes.method, 'sha256-decoded-float32-readback-values-v1');
          for (const field of ['Flame', 'Dye']) {
            assert.match(item.readbackHashes['dense' + field], /^[a-f0-9]{64}$/);
            assert.equal(item.readbackHashes['dense' + field], item.readbackHashes['boxed' + field]);
          }
        }
      }
    }
    const matrix = campaign.phases.find(phase => phase.name === 'cost-safe').report;
    assert.equal(matrix.method, 'flame-domain-cost-matrix-v1');
    assert.deepEqual(matrix.errors, []);
    assert.deepEqual(matrix.cases.map(item => item.scenario), ['sparse-still', 'sparse-moving', 'full']);
    const costs = matrix.cases.map(item => {
      assert.deepEqual(item.grid, [64, 64, 128]);
      assert.equal(item.iterations, 80);
      assert.equal(item.rounds, 9);
      assert.equal(item.samples.length, 18, 'Incomplete timing series');
      const median = values => {
        const sorted = values.sort((a, b) => a - b);
        return sorted[Math.floor(sorted.length / 2)];
      };
      for (let round = 0; round < 9; round++) {
        const pair = item.samples.slice(round * 2, round * 2 + 2);
        assert.deepEqual(pair.map(sample => sample.boxed), round % 2 ? [true, false] : [false, true]);
        for (const sample of pair) assert(Number.isFinite(sample.msPerStep) && sample.msPerStep > 0);
      }
      const denseMs = median(item.samples.filter(sample => !sample.boxed).map(sample => sample.msPerStep));
      const boxedMs = median(item.samples.filter(sample => sample.boxed).map(sample => sample.msPerStep));
      // Derive the verdict from raw samples, rather than trusting an accepted flag.
      assert.equal(item.denseMs, denseMs);
      assert.equal(item.boxedMs, boxedMs);
      return { scenario: item.scenario, denseMs, boxedMs, ratio: boxedMs / denseMs };
    });
    const accepted = costs.every(item => item.boxedMs < item.denseMs);
    return { status: accepted ? 'pass' : 'no-go', parity: 'pass', cost: accepted ? 'pass' : 'no-go', costs };
  } catch (error) {
    return { status: 'fail', parity: 'unconfirmed', cost: 'unconfirmed', reason: error.message };
  }
}
