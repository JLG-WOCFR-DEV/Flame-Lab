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
assert(!process.argv.includes('--continuation'));
const report = initial, protocolFiles = [], caseFolders = new Map();
for (const c of report.cases) caseFolders.set(c.quality + '-' + c.recipe, join(folder, c.quality + '-' + c.recipe));
const qualities = (process.argv.includes('--qualities') ? arg('qualities') : 'safe').split(',');
const recipes = (process.argv.includes('--recipes') ? arg('recipes') : 'animated-jet').split(',');
assert(qualities.length && qualities.every(q => ['safe','balanced'].includes(q)) && new Set(qualities).size === qualities.length);
assert(recipes.length && recipes.every(v => ['torche','animated-jet'].includes(v)) && new Set(recipes).size === recipes.length);
assert.deepEqual(report.qualities, qualities); assert.deepEqual(report.recipes, recipes);
assert.equal(sha256(await bytes(report.layoutEvidence.path)), report.layoutEvidence.sha256);
const layout = await json(report.layoutEvidence.path); assert.equal(layout.status, 'pass-scoped'); assert.equal(layout.buildId, expected.buildId);
const expectedCanvas = quality => layout.cases.find(c => c.quality === quality).widths.find(w => w.width === 1280).states[0].canvas;
protocolFiles.push(...report.protocol);
assert.equal(report.method, 'native-existing-dye-paths-whole-frame-raf-cost-v1'); assert.equal(report.status, 'pass-receipts'); assert.deepEqual(report.errors, []);
for (const [key, value] of Object.entries(expected)) assert.equal(report[key], value);
for (const p of report.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
assert.deepEqual(report.cases.map(c => c.quality + '-' + c.recipe), qualities.flatMap(q => recipes.map(v => q + '-' + v)));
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
  assert.equal(c.windows.length, report.rounds * 7);
  assert.equal(c.attestation.identity.buildId, expected.buildId); assert.equal(c.attestation.identity.sourceSha256, expected.sourceSha256);
  assert.equal(c.attestation.outputsSha256, expected.outputsSha256); assert.deepEqual(c.attestation.renderer, c.attestation.identity);
  const modes = new Map(['sl-open', 'mc-off', 'sl-middle-1', 'sl-life', 'sl-middle-2', 'mc-life', 'sl-close'].map(mode => [mode, []]));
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
    close(w.independent.fpsMean, 1000 / m.mean); const enabled = mode.endsWith('-life'), scheme = mode.startsWith('mc-') ? 'maccormack' : 'semi-lagrangian'; assert.equal(w.variant.scheme, scheme); assert.equal(w.variant.emissionReconstruction, false);
    assert.deepEqual(w.variant.model, { enabled: enabled, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 0,
      heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
    assert.deepEqual(w.variant.optics, { enabled: enabled, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
    for (const endpoint of [w.before, w.after]) {
      assert.deepEqual(endpoint.document.controls, { ...expectedControls, emissionReconstruction: false, advectionScheme: scheme });
      assert.equal(endpoint.optics.active, enabled); assert.deepEqual(endpoint.optics.options, w.variant.optics);
      assert.equal(endpoint.health.adapter.isFallback, false); assert.equal(endpoint.health.deviceLost, false); assert.equal(endpoint.health.quality, c.quality);
      assert.equal(endpoint.health.backend, 'volume3d'); assert(endpoint.health.simulatedSeconds >= 3);
    }
    assert.deepEqual(w.before.shape, c.shape); assert.deepEqual(w.after.shape, c.shape);
    assert.deepEqual(c.shape.canvas, expectedCanvas(c.quality)); assert.equal(c.shape.dpr, 1);
    assert.equal(c.shape.drawerHidden, true); assert.equal(c.shape.drawerOpen, 'false');
    assert.deepEqual(w.viewportWatch.changes, []); assert.deepEqual(w.viewportWatch.final, c.shape);
    for (const sample of w.session.samples) {
      assert.equal(sample.backend, 'volume3d'); assert.equal(sample.quality, c.quality);
      assert.equal(sample.raySteps, expectedControls.raySteps); assert.equal(sample.effectiveRaySteps, expectedControls.raySteps);
      close(sample.renderScale, expectedControls.renderScale); close(sample.effectiveRenderScale, expectedControls.renderScale);
    }
    close(w.independent.sampledSimulationAdvance, w.after.health.simulatedSeconds - w.before.health.simulatedSeconds);
    close(w.independent.sampledSimulationPerWallSecond, w.independent.sampledSimulationAdvance / (w.session.durationMs / 1000));
    checks.push({ round, mode, safeP50Fps: 1000 / m.p50, p95Ms: m.p95,
      safeBudgetPass: c.quality === 'safe' ? 1000 / m.p50 >= 55 && m.p95 <= 20 : null });
    modes.get(mode).push(...v); intervalCount += v.length; windowCount++;
  }
  for (let round = 0; round < report.rounds; round++) {
    const order = round % 2 ? ['sl-open', 'mc-life', 'sl-middle-1', 'sl-life', 'sl-middle-2', 'mc-off', 'sl-close']
      : ['sl-open', 'mc-off', 'sl-middle-1', 'sl-life', 'sl-middle-2', 'mc-life', 'sl-close'];
    const rows = c.windows.filter(w => w.round === round); assert.deepEqual(rows.map(w => w.mode), order);
    for (const mode of ['mc-off', 'sl-life', 'mc-life']) {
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
const review = { method: 'received-native-existing-dye-paths-cost-review-v1', status: 'pass-measured-no-promotion', ...expected,
  readerSha256: sha256(await readFile('scripts/review-native-dye-cost.mjs')), rounds: report.rounds, seconds: report.seconds,
  windowCount, intervalCount, cells, receipts, protocolFiles,
  partialPriorCampaignFailureRetained: report.partialPriorCampaignFailureRetained ?? false,
  initialCampaign: report.initialCampaign ?? null, continuationCampaign: report.continuationCampaign ?? null, defaultPromotion: false, generalPerformanceBaseline: false,
  limits: ['Exact native rAF callback intervals with the existing recorder and its drawer closed; no display presentation or pure GPU active-time claim.',
    'Same cold recipe and fixed budgets with evolving fields; warm-up at least 3 seconds, no identical held fields.',
    'Simulation rates use 500 ms HUD endpoints and include endpoint timing uncertainty.',
    'Existing dye schemes and transient lifetime/optical APIs; no emission-reconstruction cache. Scope limited to the requested recipes/profiles, without Windows qualification.',
    'Machine not exclusive; unrelated workloads may influence these bracketed observations. No general baseline or causal isolated option-cost claim.'] };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, windowCount, intervalCount, cells: cells.map(c => ({ quality: c.quality, recipe: c.recipe, brackets: c.brackets, safeBudgetPass: c.safeBudgetPass })) }));
