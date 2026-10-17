import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron } from 'playwright';
import { sha256 } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild, verifyRendererForCampaign, finishCampaignBuildVerification } from './build-provenance/preflight.mjs';
import { prepareNativeSourceSession } from './lib/native-source-session.mjs';

const arg = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const root = process.cwd(), build = await verifyCurrentDesktopBuild(root);
const out = resolve(arg('out', 'artifacts/native-lifetime-look-2026-10-13/cost-r1'));
const rounds = Number(arg('rounds', '2')), seconds = Number(arg('seconds', '8'));
assert(Number.isInteger(rounds) && rounds >= 2 && rounds <= 4 && seconds >= 8 && seconds <= 20);
await mkdir(resolve(out, '..'), { recursive: true }); await mkdir(out);
const protocol = await Promise.all(['scripts/run-native-lifetime-cost.mjs', 'scripts/lib/native-source-session.mjs']
  .map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const model = enabled => ({ enabled, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 0,
  heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
const optics = enabled => ({ enabled, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
const report = { method: 'native-lifetime-whole-frame-raf-cost-v1', startedAt: new Date().toISOString(),
  buildId: build.identity.buildId, sourceSha256: build.source.value, outputsSha256: build.outputs.value,
  protocol, rounds, seconds, cases: [], errors: [], warnings: [], scope: {
    exactRafNotDisplayPresentation: true, pureGpuKernelCost: false, sameFrozenFields: false,
    nativeWholeAppIncludesProfiler: true, transientOptionsNotPersisted: true,
    sampledHudSimulationRate: true, coldResetSameRecipeAndFixedBudgets: true,
    perFrameVolumeReadback: false, windowsNvidia: false, defaultPromotion: false } };
matrix: for (const quality of ['safe', 'balanced']) for (const recipe of ['torche', 'animated-jet']) {
  const folder = join(out, quality + '-' + recipe); await mkdir(folder);
  const userData = await mkdtemp(join(tmpdir(), 'flame-life-cost-'));
  let app; const record = { quality, recipe, windows: [] }; report.cases.push(record);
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
    const setVariant = async enabled => {
      const applied = await page.evaluate(({ model, optics }) => ({
        model: window.__FLAME_LAB_TEST_API__.setFlameOptions(model),
        optics: window.__FLAME_LAB_TEST_API__.setFlameRenderOptions(optics),
      }), { model: model(enabled), optics: optics(enabled) });
      assert.deepEqual(applied, { model: model(enabled), optics: optics(enabled) });
      return applied;
    };
    // Both branches compile outside the measured windows; field allocations
    // are present in the same engine for both modes.
    for (const enabled of [true, false]) {
      await setVariant(enabled); await session.patch({ emissionEnabled: true, paused: false });
      await page.waitForTimeout(1500);
    }
    await page.getByRole('button', { name: 'Ouvrir le profiler (P)', exact: true }).click();
    const profiler = page.locator('.workbench-drawer[data-open="true"] .perf-session'); await profiler.waitFor();
    const endpoint = async () => {
      const saved = await session.save({ paused: false, emissionEnabled: true });
      return { document: saved, health: await session.health(),
        optics: await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getFlameRenderState()),
        canvas: await page.evaluate(() => { const c = document.querySelector('canvas.flame-canvas'); return [c.width, c.height, c.clientWidth, c.clientHeight]; }) };
    };
    for (let round = 0; round < rounds; round++) for (const mode of ['current-open', 'lifetime', 'current-close']) {
      const enabled = mode === 'lifetime'; await session.patch({ paused: true });
      const variant = await setVariant(enabled); await session.reset();
      await session.patch({ paused: false, emissionEnabled: true });
      await page.waitForFunction(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth().simulatedSeconds >= 3, null, { timeout: 120000, polling: 'raf' });
      const before = await endpoint();
      const previousSession = await page.evaluate(() => window.__FLAME_LAB_PERFORMANCE_SESSION__?.startedAt ?? null);
      await profiler.getByRole('button', { name: record.windows.length ? 'Nouvelle' : 'Démarrer', exact: true }).click();
      await page.waitForTimeout(seconds * 1000);
      await profiler.getByRole('button', { name: 'Arrêter', exact: true }).click();
      await page.waitForFunction(previous => {const s=window.__FLAME_LAB_PERFORMANCE_SESSION__;return s&&s.startedAt!==previous;},previousSession);
      const sessionData = await page.evaluate(() => window.__FLAME_LAB_PERFORMANCE_SESSION__);
      const after = await endpoint();
      const f = sessionData.frameIntervals, values = f.intervalsMs;
      assert.equal(f.method, 'exact-raf-intervals-v1'); assert.equal(f.completeness, 'complete');
      assert.equal(f.exactGateEligible, true); assert.equal(f.overflowCount, 0);
      assert(values.length >= 80 && values.every(v => Number.isFinite(v) && v > 0));
      assert(sessionData.durationMs >= seconds * 1000 * .95);
      assert.equal(before.optics.active, enabled); assert.equal(after.optics.active, enabled);
      assert.deepEqual(after.canvas, before.canvas); assert.equal(after.health.deviceLost, false);
      const sorted = [...values].sort((a, b) => a - b), quantile = p => {
        const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
      };
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const row = { round, mode, enabled, variant, before, after, session: sessionData,
        independent: { intervals: values.length, mean, fpsMean: 1000 / mean,
          p50: quantile(.5), p95: quantile(.95), p99: quantile(.99), max: sorted.at(-1),
          sampledSimulationAdvance: after.health.simulatedSeconds - before.health.simulatedSeconds,
          sampledSimulationPerWallSecond: (after.health.simulatedSeconds - before.health.simulatedSeconds) / (sessionData.durationMs / 1000) } };
      record.windows.push(row); await writeFile(join(folder, `${round}-${mode}.json`), JSON.stringify(row, null, 2) + '\n');
      console.log('[native-lifetime-cost]', quality, recipe, round, mode, row.independent);
    }
    await setVariant(false); await session.patch({ paused: true, emissionEnabled: false });
    record.attestation = await finishCampaignBuildVerification(root, page, build); record.status = 'pass';
  } catch (error) { record.status = 'fail'; record.failure = error.stack || error.message; report.errors.push(record.failure); }
  finally { await app?.close(); await rm(userData, { recursive: true, force: true }); await writeFile(join(folder, 'report.json'), JSON.stringify(record, null, 2) + '\n'); }
  if (report.errors.length) break matrix;
}
for (const file of protocol) assert.equal(sha256(await readFile(file.path)), file.sha256);
report.completedAt = new Date().toISOString(); report.status = report.errors.length ? 'fail' : 'pass';
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log('[native-lifetime-cost]', report.status, report.errors); if (report.errors.length) process.exitCode = 1;
