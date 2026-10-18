import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';

const arg = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const root = process.cwd(), build = await verifyCurrentDesktopBuild(root);
const out = resolve(arg('out', 'artifacts/scene-dye-transport-2026-10-13/native-cost-pilot-r1'));
const qualities = arg('qualities', 'safe').split(',');
assert(qualities.length > 0 && new Set(qualities).size === qualities.length && qualities.every(q => ['safe', 'balanced'].includes(q)));
const recipes = arg('recipes', 'animated-jet').split(',');
assert(recipes.length && new Set(recipes).size === recipes.length && recipes.every(r => ['torche','animated-jet'].includes(r)));
const rounds = Number(arg('rounds', '3')), seconds = Number(arg('seconds', '10'));
assert(Number.isInteger(rounds) && rounds >= 2 && rounds <= 4 && seconds >= 8 && seconds <= 20);
await mkdir(resolve(out, '..'), { recursive: true }); await mkdir(out);
const protocol = await Promise.all(['scripts/run-native-dye-cost.mjs', 'scripts/lib/native-source-session.mjs']
  .map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const layoutPath = 'artifacts/native-option-motion-2026-10-13/transport-layout-r2/report.json';
const layoutBytes = await readFile(layoutPath), layout = JSON.parse(layoutBytes);
assert.equal(layout.status, 'pass-scoped'); assert.equal(layout.buildId, build.identity.buildId);
const expectedCanvas = quality => layout.cases.find(c => c.quality === quality).widths.find(w => w.width === 1280).states[0].canvas;
const exec = promisify(execFile);
const workload = async () => {
  const { stdout } = await exec('/Applications/Portly.app/Contents/Resources/portly-cli', ['status', '--json'], { maxBuffer: 8 * 1024 * 1024 });
  const state = JSON.parse(stdout);
  return { capturedAt: new Date().toISOString(), portlyOnlyNotAllSystemProcesses: true,
    running: [...(state.projects ?? []).flatMap(p => (p.servers ?? []).map(s => ({ ...s, directory: p.root }))),
      ...(state.temporaryServers ?? state.temporaryJobs ?? [])].filter(s => s.state === 'running').map(s => ({
        id: s.id, directory: s.directory, temporary: s.temporary ?? false, healthy: s.healthy, cpuPercent: s.cpuPercent ?? null })),
  };
};
const model = enabled => ({ enabled, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 0,
  heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
const optics = enabled => ({ enabled, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
const order = round => round % 2
  ? ['sl-open', 'mc-life', 'sl-middle-1', 'sl-life', 'sl-middle-2', 'mc-off', 'sl-close']
  : ['sl-open', 'mc-off', 'sl-middle-1', 'sl-life', 'sl-middle-2', 'mc-life', 'sl-close'];
const report = { method: 'native-existing-dye-paths-whole-frame-raf-cost-v1', startedAt: new Date().toISOString(),
  buildId: build.identity.buildId, sourceSha256: build.source.value, outputsSha256: build.outputs.value,
  protocol, rounds, seconds, qualities, recipes, layoutEvidence: { path: layoutPath, sha256: sha256(layoutBytes) }, cases: [], errors: [], warnings: [], scope: {
    exactRafNotDisplayPresentation: true, pureGpuKernelCost: false, sameFrozenFields: false,
    nativeWholeAppIncludesRecorder: true, recorderDrawerClosed: true,
    hiddenExistingRecorderButtonCallbacks: true, ordinaryKeyboardRecorderFlowQualification: false,
    lifetimeOptionsTransient: true, emissionCacheStatusReadbackAvailable: false,
    sampledHudSimulationRate: true, coldResetSameRecipeAndFixedBudgets: true,
    warmedAllocationsNotColdMemoryCost: true, exclusiveMachineWorkload: false,
    perFrameVolumeReadback: false, existingDyePathsOnly: true, windowsNvidia: false, defaultPromotion: false } };
matrix: for (const quality of qualities) for (const recipe of recipes) {
  const folder = join(out, quality + '-' + recipe); await mkdir(folder);
  const userData = await mkdtemp(join(tmpdir(), 'flame-full-cost-'));
  let app; const record = { quality, recipe, windows: [], workloadBefore: await workload() }; report.cases.push(record);
  try {
    app = await electron.launch({ args: ['.', '--entry=legacy.html', '--force-device-scale-factor=1'], cwd: root,
      env: { ...process.env, FLAME_LAB_VALIDATION_USER_DATA_DIR: userData } });
    const page = await app.firstWindow();
    page.on('pageerror', e => report.errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); if (m.type() === 'warning') report.warnings.push(m.text()); });
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setSize(1280, 900); w.show(); w.focus(); });
    await page.bringToFront();
    const session = await prepareNativeSourceSession(page, quality, recipe);
    await verifyRendererForCampaign(page, build); record.source = session.source;
    assert.equal(record.source.controls.compositeMode, 'transmittance');
    const setVariant = async mode => {
      const enabled = mode.endsWith('-life'), scheme = mode.startsWith('mc-') ? 'maccormack' : 'semi-lagrangian';
      const applied = await page.evaluate(({ model, optics }) => ({
        model: window.__FLAME_LAB_TEST_API__.setFlameOptions(model),
        optics: window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(optics),
      }), { model: model(enabled), optics: optics(enabled) });
      assert.deepEqual(applied, { model: model(enabled), optics: optics(enabled) });
      const emissionReconstruction = false;
      await session.patch({ emissionReconstruction, advectionScheme: scheme }); return { ...applied, emissionReconstruction, scheme };
    };
    // All three branches compile and allocate in the same engine before measurement.
    for (const mode of ['mc-life', 'sl-life', 'mc-off', 'sl-open']) {
      await setVariant(mode); await session.patch({ emissionEnabled: true, paused: false });
      await page.waitForTimeout(1500);
    }
    const drawer = page.locator('.workbench-drawer'), profiler = drawer.locator('.perf-session');
    await profiler.waitFor({ state: 'attached' });
    const clickRecorder = label => profiler.evaluate((p, label) => {
      const buttons = [...p.querySelectorAll('button')].filter(b => b.textContent.trim() === label);
      if (buttons.length !== 1 || buttons[0].disabled) throw new Error('Recorder command unavailable: ' + label);
      buttons[0].click();
    }, label);
    const shape = () => page.evaluate(() => {
      const c = document.querySelector('canvas.flame-canvas'), d = document.querySelector('.workbench-drawer');
      return { canvas: [c.width, c.height, c.clientWidth, c.clientHeight], dpr: devicePixelRatio,
        drawerHidden: d.hidden, drawerOpen: d.dataset.open };
    });
    record.shape = await shape();
    assert.deepEqual(record.shape.canvas, expectedCanvas(quality));
    assert.equal(record.shape.dpr, 1); assert.equal(record.shape.drawerHidden, true); assert.equal(record.shape.drawerOpen, 'false');
    const endpoint = async emissionReconstruction => ({
      document: await session.save({ paused: false, emissionEnabled: true, emissionReconstruction }),
      health: await session.health(), optics: await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getFlameRenderState()),
      shape: await shape(),
    });
    for (let round = 0; round < rounds; round++) for (const mode of order(round)) {
      await session.patch({ paused: true }); const variant = await setVariant(mode);
      await session.reset(); await session.patch({ paused: false, emissionEnabled: true });
      await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= 3,
        null, { timeout: 120000, polling: 'raf' });
      const before = await endpoint(variant.emissionReconstruction); assert.deepEqual(before.shape, record.shape);
      // Bounded DOM observers only; no volume reads, images, saves or resize during the interval.
      await page.evaluate(async () => {
        const canvas = document.querySelector('canvas.flame-canvas'), drawer = document.querySelector('.workbench-drawer');
        const snapshot = () => ({ canvas: [canvas.width, canvas.height, canvas.clientWidth, canvas.clientHeight],
          drawerHidden: drawer.hidden, drawerOpen: drawer.dataset.open, dpr: devicePixelRatio });
        const base = JSON.stringify(snapshot()), changes = [];
        const observe = () => { const s = snapshot(); if (JSON.stringify(s) !== base && changes.length < 100) changes.push(s); };
        const mutation = new MutationObserver(observe), resize = new ResizeObserver(observe);
        mutation.observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
        mutation.observe(drawer, { attributes: true, attributeFilter: ['hidden', 'data-open'] }); resize.observe(canvas);
        window.__FLAME_FULL_COST_WATCH__ = { changes, snapshot, mutation, resize };
        for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve));
      });
      const previousSession = await page.evaluate(() => window.__FLAME_LAB_PERFORMANCE_SESSION__?.startedAt ?? null);
      await clickRecorder(record.windows.length ? 'Nouvelle' : 'Démarrer');
      await page.waitForFunction(() => document.querySelector('.workbench-drawer .perf-session [data-state]')?.dataset.state === 'recording');
      await page.waitForTimeout(seconds * 1000); await clickRecorder('Arrêter');
      const viewportWatch = await page.evaluate(() => {
        const w = window.__FLAME_FULL_COST_WATCH__, result = { changes: w.changes, final: w.snapshot() };
        w.mutation.disconnect(); w.resize.disconnect(); delete window.__FLAME_FULL_COST_WATCH__; return result;
      });
      await page.waitForFunction(previous => { const s = window.__FLAME_LAB_PERFORMANCE_SESSION__; return s && s.startedAt !== previous; }, previousSession);
      const sessionData = await page.evaluate(() => window.__FLAME_LAB_PERFORMANCE_SESSION__);
      const after = await endpoint(variant.emissionReconstruction);
      const f = sessionData.frameIntervals, values = f.intervalsMs;
      assert.equal(f.method, 'exact-raf-intervals-v1'); assert.equal(f.completeness, 'complete');
      assert.equal(f.exactGateEligible, true); assert.equal(f.overflowCount, 0);
      assert(values.length >= 80 && values.every(v => Number.isFinite(v) && v > 0));
      assert(sessionData.durationMs >= seconds * 1000 * .95);
      assert.equal(before.optics.active, mode.endsWith('-life')); assert.equal(after.optics.active, mode.endsWith('-life'));
      assert.deepEqual(after.shape, record.shape); assert.deepEqual(viewportWatch.final, record.shape);
      assert.deepEqual(viewportWatch.changes, []); assert.equal(after.health.deviceLost, false);
      const sorted = [...values].sort((a, b) => a - b), quantile = p => {
        const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
      };
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const row = { round, mode, variant, before, after, viewportWatch, session: sessionData,
        independent: { intervals: values.length, mean, fpsMean: 1000 / mean,
          p50: quantile(.5), p95: quantile(.95), p99: quantile(.99), max: sorted.at(-1),
          sampledSimulationAdvance: after.health.simulatedSeconds - before.health.simulatedSeconds,
          sampledSimulationPerWallSecond: (after.health.simulatedSeconds - before.health.simulatedSeconds) / (sessionData.durationMs / 1000) } };
      record.windows.push(row); await writeFile(join(folder, `${round}-${mode}.json`), JSON.stringify(row, null, 2) + '\n');
      console.log('[native-dye-cost]', quality, recipe, round, mode, JSON.stringify(row.independent));
    }
    await setVariant('sl-close'); await session.patch({ paused: true, emissionEnabled: false });
    record.attestation = await finishCampaignBuildVerification(root, page, build); record.workloadAfter = await workload(); record.status = 'pass-receipts';
  } catch (error) { record.status = 'fail'; record.failure = error.stack || error.message; report.errors.push(record.failure); }
  finally { await app?.close(); await rm(userData, { recursive: true, force: true }); await writeFile(join(folder, 'report.json'), JSON.stringify(record, null, 2) + '\n'); }
  if (report.errors.length) break matrix;
}
for (const file of protocol) assert.equal(sha256(await readFile(file.path)), file.sha256);
report.completedAt = new Date().toISOString(); report.status = report.errors.length ? 'fail' : 'pass-receipts';
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('[native-dye-cost]', report.status, report.errors); if (report.errors.length) process.exitCode = 1;
