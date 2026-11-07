/**
 * C62 browser check: the festival opening plays in Chrome (visible tab, WebGPU).
 *
 * A live pass checks reset, pause, a held tool on a full score and dispose.
 * A clocked pass (scripts/recipes/capture.mjs installClock) takes screenshots at
 * fixed simulated times and reads heat and fuel with the animation stopped:
 * test-only readbacks, never from the product or its frame loop. Not a look or
 * performance qualification. All effects are visual.
 *
 * Usage: npm run festival:browser -- [--port 5383] [--out dir]
 * Requires the Portly server "Flame C62/recipes" (scripts/recipes/serve.mjs).
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installClock } from '../recipes/capture.mjs';
import { HIDE_UI, QUALITY, benchUrl } from '../recipes/config.mjs';
import { getPreset } from '../../src/core/presets.ts';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 ? process.argv[index + 1] : fallback;
};
const PORT = Number(arg('port', '5383'));
const OUT = arg('out', 'artifacts/refonte/C62/browser');
const QUALITY_2 = { ...QUALITY, maxSubsteps: 2 };
const preset = getPreset('festival');
const seconds = (beat) => beat * 60 / preset.show.bpm;
const TIMES = [0.5, 1, 2, 3, 4, 5, 6, 8, 10, 11, 12, 13, 14, 14.5, 15, 16, 17, 18].map(seconds);

await mkdir(OUT, { recursive: true });
let release;
while (!release) {
  try { release = await acquireCampaignLock('festival C62'); }
  catch (error) { console.log(error.message); await new Promise((r) => setTimeout(r, 15000)); }
}
const report = { startedAt: new Date().toISOString(), port: PORT, times: TIMES, quality: QUALITY_2, samples: [], errors: [] };
const save = () => writeFile(join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
let browser;

async function openPage(context) {
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(String(e.stack ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(m.text()); });
  await page.goto(benchUrl(PORT, 'festival', undefined, QUALITY_2));
  await page.bringToFront();
  await page.addStyleTag({ content: HIDE_UI });
  await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && window.__FLAME_TRACE__, null, { timeout: 120000 });
  return page;
}

const readShow = (page) => page.evaluate(() => new Promise((resolve) => {
  const off = window.__FLAME_CORE__.onMetrics((metrics) => { off(); resolve({ ...metrics.show, simulationTime: metrics.simulationTime }); });
}));

const readScalars = (page) => page.evaluate(async () => {
  const core = window.__FLAME_CORE__, solver = core.solverForTools;
  const [nx, ny, nz] = solver.grid.dims, stride = Math.ceil(nx * 8 / 256) * 256 / 2;
  const half = (n) => (n & 0x8000 ? -1 : 1) * ((n >> 10 & 31) === 0 ? (n & 1023) * 2 ** -24
    : (n >> 10 & 31) === 31 ? (n & 1023 ? NaN : Infinity) : (1 + (n & 1023) / 1024) * 2 ** ((n >> 10 & 31) - 15));
  let peakFuel = 0, peakHeat = 0, burning = 0, finite = true;
  for (let z = 0; z < nz; z++) {
    const raw = await core.renderer.backend.copyTextureToBuffer(solver.scalars, 0, 0, nx, ny, z);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const fuel = half(raw[y * stride + x * 4]), heat = half(raw[y * stride + x * 4 + 1]);
      if (!Number.isFinite(fuel) || !Number.isFinite(heat)) finite = false;
      peakFuel = Math.max(peakFuel, fuel); peakHeat = Math.max(peakHeat, heat);
      if (heat > 0.25) burning += 1;
    }
  }
  return { peakFuel, peakHeat, burning, finite };
});

try {
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900'] });
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });

  // Live pass: reset, pause, a tool held on top of the score, dispose.
  const live = await openPage(context);
  report.engine = await live.evaluate(() => window.__FLAME_CORE__.engineId);
  assert.equal(report.engine, 'tsl');
  report.dispatchesPerStep = await live.evaluate(() => window.__FLAME_CORE__.solverForTools.dispatchesPerStep);
  await live.evaluate(() => { window.__FLAME_CORE__.onMetrics((metrics) => { window.__C62_STEP__ = metrics.show.step; }); });
  await live.waitForFunction(() => window.__C62_STEP__ > 90, null, { timeout: 60000 });
  await live.evaluate(() => window.__FLAME_CORE__.resetSimulation());
  const replay = await readShow(live);
  assert.ok(replay.step < 30, `reset : pas ${replay.step}`);
  await live.evaluate(() => window.__FLAME_CORE__.setPaused(true));
  const held = await readShow(live);
  await live.waitForTimeout(500);
  const stillHeld = await readShow(live);
  assert.equal(stillHeld.step, held.step, 'la pause arrête la partition');
  await live.evaluate(() => window.__FLAME_CORE__.setPaused(false));
  await live.evaluate(() => window.__FLAME_CORE__.setToolInput({ tool: 'lance', active: true, point: [0, 1, 0], cameraForward: [0, 0, -1] }));
  await live.waitForFunction(() => window.__C62_STEP__ >= 720, null, { timeout: 90000 });
  await live.evaluate(() => window.__FLAME_CORE__.setToolInput(null));
  const ended = await readShow(live);
  report.live = { replayStep: replay.step, heldStep: held.step, ended };
  assert.equal(ended.ended, true, 'fin de partition');
  await live.evaluate(() => { const core = window.__FLAME_CORE__; core.dispose(); core.dispose(); });
  await live.close();
  console.log('[festival] passe vivante terminée');

  // Clocked pass: same steps as the score, screenshots and explicit readbacks.
  const page = await openPage(context);
  await page.evaluate(installClock, { camera: preset.camera, overrides: null, stepsPerFrame: 2 });
  for (const time of TIMES) {
    const metadata = await page.evaluate((t) => Promise.race([
      window.__RECIPES__.advance(t),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Avancement bloqué (180 s murales).')), 180000)),
    ]), time);
    const file = `${time.toFixed(2).replace('.', '_')}s.png`;
    await page.screenshot({ path: join(OUT, file), animations: 'allow' });
    const scalars = await readScalars(page);
    assert.ok(scalars.finite, `valeur non finie à ${time} s`);
    report.samples.push({ time, steps: metadata.steps, file, ...scalars });
    console.log(`[festival] ${time.toFixed(2)} s : chaleur ${scalars.peakHeat.toFixed(2)}, ${scalars.burning} cellules`);
    await save();
  }
  report.observer = await page.evaluate(() => ({ hidden: window.__RECIPES__.hidden, error: window.__RECIPES__.error }));
  assert.equal(report.observer.hidden, false);
  assert.equal(report.observer.error, null);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (error) {
  report.pass = false;
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await save();
  await browser?.close();
  release();
}
console.log(`[festival] ${report.pass ? 'PASS' : 'ÉCHEC'} ${report.failure ?? ''}`);
