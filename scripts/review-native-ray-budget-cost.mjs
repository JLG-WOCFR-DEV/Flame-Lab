import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { sha256 } from './build-provenance/identity.mjs';
const arg = key => { const i = process.argv.indexOf('--' + key); assert(i >= 0 && process.argv[i + 1]); return process.argv[i + 1]; };
const folder = resolve(arg('folder')), expected = { buildId: arg('expected-build'), sourceSha256: arg('expected-source'), outputsSha256: arg('expected-outputs') };
for (const value of Object.values(expected)) assert.match(value, /^[a-f0-9]{64}$/);
const receipts = [], bytes = async path => { const b = await readFile(path); receipts.push({ path: relative(process.cwd(), path), bytes: b.length, sha256: sha256(b) }); return b; };
const json = async path => JSON.parse(await bytes(path));
const initial = await json(join(folder, 'report.json'));
const report = initial;
const caseFolders = new Map(report.cases.map(c=>[c.quality+'-'+c.recipe,join(folder,c.quality+'-'+c.recipe)]));
const protocolFiles = report.protocol;
assert(['current','emission-linear','lifetime'].includes(report.renderingMode));
assert.equal(report.rounds,3); assert.equal(report.seconds,8);
assert.equal(report.method, 'native-ray-budget-whole-frame-raf-cost-v1'); assert.equal(report.status, 'pass-receipts'); assert.deepEqual(report.errors, []);
for (const [key, value] of Object.entries(expected)) assert.equal(report[key], value);
for (const p of report.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
assert.deepEqual(report.cases.map(c => c.quality + '-' + c.recipe), ['safe-animated-jet', 'balanced-animated-jet']);
assert.equal(report.scope.recorderDrawerClosed, true); assert.equal(report.scope.exclusiveMachineWorkload, false);
assert.equal(report.scope.hiddenExistingRecorderButtonCallbacks, true); assert.equal(report.scope.emissionCacheStatusReadbackAvailable, false);
assert.equal(report.scope.sameFrozenFields, false); assert.equal(report.scope.perFrameVolumeReadback, false);
const close = (a, b) => assert(Math.abs(a - b) <= 1e-7 * Math.max(1, Math.abs(b)));
const quantile = (v, p) => { const a = [...v].sort((a, b) => a - b), i = (a.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
const metrics = v => ({ mean: v.reduce((a, b) => a + b, 0) / v.length, p50: quantile(v, .5), p95: quantile(v, .95), p99: quantile(v, .99), max: Math.max(...v) });
let intervalCount = 0, windowCount = 0;
const cells = [];
for (const c of report.cases) {
  const caseFolder = caseFolders.get(c.quality + '-' + c.recipe);
  assert.deepEqual(await json(join(caseFolder, 'report.json')), c); assert.equal(c.status, 'pass-receipts');
  assert.equal(c.windows.length, report.rounds * 5);
  assert.equal(c.attestation.identity.buildId, expected.buildId); assert.equal(c.attestation.identity.sourceSha256, expected.sourceSha256);
  assert.equal(c.attestation.outputsSha256, expected.outputsSha256); assert.deepEqual(c.attestation.renderer, c.attestation.identity);
  const modes = new Map(['current-open', 'current-middle', 'current-close', 'rays-80', 'rays-128'].map(mode => [mode, []]));
  const checks = [], brackets = [];
  const sessions = new Set();
  const expectedControls = { ...c.source.controls, paused: false, emissionEnabled: true };
  for (let round = 0; round < report.rounds; round++) for (const mode of modes.keys()) {
    const rows = c.windows.filter(w => w.round === round && w.mode === mode); assert.equal(rows.length, 1); const w = rows[0];
    assert.deepEqual(await json(join(caseFolder, `${round}-${mode}.json`)), w);
    assert(!sessions.has(w.session.startedAt));sessions.add(w.session.startedAt);
    const f = w.session.frameIntervals, v = f.intervalsMs, m = metrics(v);
    assert.equal(f.method, 'exact-raf-intervals-v1'); assert.equal(f.completeness, 'complete'); assert.equal(f.exactGateEligible, true);
    assert.equal(f.overflowCount, 0); assert.equal(f.recordedCount, v.length); assert(v.length >= 80); assert.deepEqual(f.backends, ['volume3d']);
    assert(f.gaps.every(g => ['first-sample-skipped', 'session-stop'].includes(g.reason)));
    assert(w.session.durationMs >= report.seconds * 1000 * .95); assert.equal(w.session.droppedSampleCount, 0);
    for (const k of ['intervalsMs', 'frameCpuMs', 'simulationCpuMs', 'renderCpuMs']) {
      assert.equal(f[k].length, v.length); assert(f[k].every(n => Number.isFinite(n) && n >= 0));
    }
    assert(v.every(n => n > 0)); assert.equal(w.independent.intervals, v.length);
    for (const k of ['mean', 'p50', 'p95', 'p99', 'max']) { close(w.independent[k], m[k]); close(f.statistics.intervalMs[k], m[k]); }
    close(w.independent.fpsMean, 1000 / m.mean); const enabled = report.renderingMode === 'lifetime';
    const raySteps = mode === 'rays-80' ? 80 : mode === 'rays-128' ? 128 : expectedControls.raySteps;
    const budget = { raySteps, renderScale: expectedControls.renderScale };
    assert.deepEqual(w.variant.budget,budget); assert.equal(w.variant.emissionReconstruction, report.renderingMode === 'emission-linear');
    assert.deepEqual(w.variant.model, { enabled: enabled, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 0,
      heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
    assert.deepEqual(w.variant.optics, { enabled: enabled, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
    for (const endpoint of [w.before, w.after]) {
      assert.deepEqual(endpoint.document.controls, { ...expectedControls, ...budget, emissionReconstruction: report.renderingMode === 'emission-linear' });
      assert.deepEqual(endpoint.document.emitters,c.source.emitters);
      assert.equal(endpoint.optics.active, enabled); assert.deepEqual(endpoint.optics.options, w.variant.optics);
      assert.equal(endpoint.health.adapter.isFallback, false); assert.equal(endpoint.health.deviceLost, false); assert.equal(endpoint.health.quality, c.quality);
      assert.equal(endpoint.health.backend, 'volume3d'); assert(endpoint.health.simulatedSeconds >= 3);
    }
    assert.deepEqual(w.before.shape, c.shape); assert.deepEqual(w.after.shape, c.shape);
    assert.deepEqual(c.shape.canvas.slice(0, 2), [879, 779]); assert.equal(c.shape.dpr, 1);
    assert.equal(c.shape.drawerHidden, true); assert.equal(c.shape.drawerOpen, 'false');
    assert.deepEqual(w.viewportWatch.changes, []); assert.deepEqual(w.viewportWatch.final, c.shape);
    for (const sample of w.session.samples) {
      assert.equal(sample.backend, 'volume3d'); assert.equal(sample.quality, c.quality);
      assert.equal(sample.raySteps, raySteps); assert.equal(sample.effectiveRaySteps, raySteps);
      close(sample.renderScale, expectedControls.renderScale); close(sample.effectiveRenderScale, expectedControls.renderScale);
    }
    close(w.independent.sampledSimulationAdvance, w.after.health.simulatedSeconds - w.before.health.simulatedSeconds);
    close(w.independent.sampledSimulationPerWallSecond, w.independent.sampledSimulationAdvance / (w.session.durationMs / 1000));
    checks.push({ round, mode, safeP50Fps: 1000 / m.p50, p95Ms: m.p95,
      safeBudgetPass: c.quality === 'safe' ? 1000 / m.p50 >= 55 && m.p95 <= 20 : null });
    modes.get(mode).push(...v); intervalCount += v.length; windowCount++;
  }
  for (let round = 0; round < report.rounds; round++) {
    const order = round % 2 ? ['current-open', 'rays-128', 'current-middle', 'rays-80', 'current-close']
      : ['current-open', 'rays-80', 'current-middle', 'rays-128', 'current-close'];
    const rows = c.windows.filter(w => w.round === round); assert.deepEqual(rows.map(w => w.mode), order);
    for (const mode of ['rays-80', 'rays-128']) {
      const i = order.indexOf(mode), a = rows[i - 1].independent, b = rows[i].independent, z = rows[i + 1].independent;
      brackets.push({ round, mode, references: [order[i - 1], order[i + 1]],
        meanIntervalRatio: b.mean / ((a.mean + z.mean) / 2), p95Ratio: b.p95 / ((a.p95 + z.p95) / 2),
        sampledSimulationRateRatio: b.sampledSimulationPerWallSecond / ((a.sampledSimulationPerWallSecond + z.sampledSimulationPerWallSecond) / 2) });
    }
  }
  cells.push({ quality: c.quality, recipe: c.recipe, windows: c.windows.length, shape: c.shape,
    summaries: Object.fromEntries([...modes].map(([mode, v]) => [mode, { intervals: v.length, ...metrics(v) }])), brackets, checks,
    safeBudgetPass: c.quality === 'safe' ? checks.every(x => x.safeBudgetPass) : null });
}
const review = { method: 'received-native-ray-budget-whole-frame-cost-review-v1', status: 'pass-measured-no-promotion', ...expected,
  readerSha256: sha256(await readFile('scripts/review-native-ray-budget-cost.mjs')), rounds: report.rounds, seconds: report.seconds, renderingMode: report.renderingMode,
  windowCount, intervalCount, cells, receipts, protocolFiles,
  defaultPromotion: false, generalPerformanceBaseline: false,
  limits: ['Exact native rAF callback intervals with the existing recorder and its drawer closed; no display presentation or pure GPU active-time claim.',
    'Same cold recipe and fixed budgets with evolving fields; warm-up at least 3 seconds, no identical held fields.',
    'Simulation rates use 500 ms HUD endpoints and include endpoint timing uncertainty.',
    'Only requested/effective ray steps vary at profile render scale; secondary lighting may share the ray budget. Current rendering mode only, no other recipes/profiles or Windows qualification.',
    'Machine not exclusive; unrelated workloads may influence these bracketed observations. No general baseline or causal isolated option-cost claim.'] };
assert.equal(windowCount,30);
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, windowCount, intervalCount, cells: cells.map(c => ({ quality: c.quality, recipe: c.recipe, brackets: c.brackets, safeBudgetPass: c.safeBudgetPass })) }));
