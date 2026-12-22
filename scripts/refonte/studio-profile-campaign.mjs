// Headless Chrome by default (FLAME_HEADED=1 for a window), normal studio entry point, fixed grid and adaptive rendering (C21 sampler).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { RENDER_PROFILE_IDS } from '../../src/core/renderProfiles.ts';
import { GRID_TIERS, estimateSolverBytes } from '../../src/core/sim/gridSpec.ts';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installStudioSampler, summarizeStudio } from './studio-measurement.mjs';
import { waitForCampaignLock } from './render-budget-analysis.mjs';
import { tolerateLockProbes } from '../recipes/lock.mjs';

// C125: FLAME_STUDIO_CASES=bois,brasier,piece picks the cases (piece: Bois in the room decor);
// C181: extended cases + configurable tier/profiles/viewport/durations.
// FLAME_FIRE_LIGHT=point forces the CPU point light of before (A/B of the decor light field).
const CASES = {
  bois: '/?measure=1&tier=M&preset=bois',
  brasier: '/?measure=1&tier=M&preset=brasier',
  piece: '/?measure=1&scene=piece&preset=bois&tier=M',
  cabane: '/?measure=1&tier=M&preset=cabane',
  fumee: '/?measure=1&tier=M&preset=fumee',
  explosion: '/?measure=1&tier=M&preset=explosion',
  bougie: '/?measure=1&tier=M&preset=bougie',
  buches: '/?measure=1&tier=M&preset=bois&foyer=buches',
};
const cases = (process.env.FLAME_STUDIO_CASES ?? 'bois,brasier').split(',');
const tier = process.env.FLAME_STUDIO_TIER ?? 'M';
const profiles = (process.env.FLAME_STUDIO_PROFILES ?? RENDER_PROFILE_IDS.join(',')).split(',');
const [vw, vh] = (process.env.FLAME_STUDIO_VIEWPORT ?? '1280x900').split('x').map(Number);
const warmupMs = Number(process.env.FLAME_STUDIO_WARMUP_MS ?? 5000);
const measureMs = Number(process.env.FLAME_STUDIO_MEASURE_MS ?? 15000);
const fireLight = process.env.FLAME_FIRE_LIGHT ?? null;
// C126: FLAME_HEAT_HAZE=off draws no heat haze (A/B of the haze); `on` forces it in every WebGPU profile.
const heatHaze = process.env.FLAME_HEAT_HAZE ?? null;
assert.ok(cases.every((id) => id in CASES) && (fireLight === null || fireLight === 'point' || fireLight === 'field'));
assert.ok(GRID_TIERS.includes(tier) && profiles.every((p) => RENDER_PROFILE_IDS.includes(p)));
assert.ok(Number.isInteger(vw) && vw > 0 && Number.isInteger(vh) && vh > 0);
assert.ok(Number.isFinite(warmupMs) && warmupMs >= 0 && Number.isFinite(measureMs) && measureMs > 0);
assert.ok(heatHaze === null || heatHaze === 'off' || heatHaze === 'on');
const port = Number(process.argv[2]), out = process.argv[3];
assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535 && out, 'Usage: studio-profile-campaign.mjs <port Portly> <dossier>');
await mkdir(out, { recursive: true });
const report = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  host: os.cpus()[0].model, cores: os.cpus().length, memoryGiB: os.totalmem() / 2 ** 30,
  cases, tier, profiles, viewport: [vw, vh], warmupMs, measureMs, fireLight, heatHaze, runs: [], rejected: [] };
// C126: wait for the shared GPU lock within FLAME_LOCK_WAIT seconds (default: none, as before) instead of failing at once.
tolerateLockProbes();
const lockWaitS = Number(process.env.FLAME_LOCK_WAIT ?? 0);
assert.ok(Number.isFinite(lockWaitS) && lockWaitS >= 0);
const release = lockWaitS > 0
  ? await waitForCampaignLock(() => acquireCampaignLock('Profils du studio'), { timeoutMs: lockWaitS * 1000,
    ...(process.env.FLAME_LOCK_POLL_MS ? { pollMs: Number(process.env.FLAME_LOCK_POLL_MS) } : {}) })
  : await acquireCampaignLock('Profils du studio');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: process.env.FLAME_HEADED !== '1', // C83: no window unless FLAME_HEADED=1 is asked
    args: [
    '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', `--window-size=${vw},${vh}`,
  ] });
  report.browser = browser.version();
  report.headless = process.env.FLAME_HEADED !== '1';
  for (const id of cases) for (const profile of profiles) {
    const preset = id === 'piece' || id === 'buches' ? 'bois' : id;
    const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
    try {
      const page = await context.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      // Seed the same preference as the profile selector before the studio boots.
      const base = 'http://127.0.0.1:' + port;
      await page.route(base + '/seed-profile', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Profil</title>' }));
      await page.goto(base + '/seed-profile');
      await page.evaluate(async (id) => {
        const { saveStudioProfile } = await import('/src/app/studioProfiles.ts');
        saveStudioProfile(id, location.href);
      }, profile);
      const caseUrl = CASES[id].replace('tier=M', `tier=${tier}`);
      await page.goto(base + caseUrl);
      await page.bringToFront();
      // The approximated engine draws no decor: the page being ready is enough there.
      await page.waitForFunction((decor) => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready'
        && (!decor || window.__FLAME_CORE__.extraProps === undefined || window.__FLAME_CORE__.extraProps.children.length > 0),
        id === 'piece', { timeout: 240000 });
      if (fireLight) await page.evaluate((model) => window.__FLAME_CORE__.setFireLightModel?.(model), fireLight);
      if (heatHaze) await page.evaluate((mode) => window.__FLAME_CORE__.setHeatHazeMode?.(mode), heatHaze);
      const meta = await page.evaluate(() => {
        const c = window.__FLAME_CORE__, backend = c.renderer?.backend;
        const tsl = c.constructor.name === 'FlameCore' && backend?.isWebGPUBackend && backend.device;
        const canvas = c.canvas ?? document.querySelector('canvas');
        return { fireLight: c.fireLightModel ?? null, heatHaze: c.heatHazeGain ?? null, detailNoise: c.detailNoise ?? null, decor: c.extraProps?.children.length ?? 0,
          engine: c.engineId ?? (tsl ? 'tsl' : null), profile: c.renderProfile, preset: c.presetId, tier: c.gridTier, dims: c.solverForTools.grid.dims,
          grid: c.solverForTools.grid,
          canvas: canvas ? [canvas.width, canvas.height] : null,
          viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, backend: backend?.isWebGPUBackend ? 'WebGPU' : null,
          adapter: backend?.device?.adapterInfo?.description, visibility: document.visibilityState };
      });
      meta.estimatedSolverBytes = estimateSolverBytes(meta.grid.dims);
      delete meta.grid;
      assert.deepEqual([meta.preset, meta.profile, meta.engine, meta.tier, meta.visibility],
        [preset, profile, profile === 'approx' ? 'approx' : 'tsl', tier, 'visible']);
      if (profile !== 'approx') assert.equal(meta.backend, 'WebGPU');
      assert.ok(await page.evaluate(installStudioSampler));
      const loadBefore = os.loadavg();
      const raw = await page.evaluate(async ([w, m]) => {
        window.__C21_MEASURE__.begin({ warmupMs: w, measureMs: m });
        return window.__C21_MEASURE__.result();
      }, [warmupMs, measureMs]);
      const summary = summarizeStudio(raw);
      // C126: the gain in force once the window is over (0: no haze was drawn at its end).
      const heatHazeAfter = await page.evaluate(() => window.__FLAME_CORE__.heatHazeGain ?? null);
      const row = { case: id, ...meta, heatHazeAfter, loadBefore, loadAfter: os.loadavg(), ...summary, errors };
      await writeFile(join(out, id + '-' + profile + '.json'), JSON.stringify(raw));
      console.log(id, profile, meta.fireLight, `haze ${meta.heatHaze}`, JSON.stringify(summary.statistics), `simRatio=${summary.simSpeedRatio?.toFixed(3)}`, summary.invalidReasons);
      if (errors.length || !summary.valid) {
        report.rejected.push({ case: id, profile, reason: [...errors, ...summary.invalidReasons].join(', '), row });
      } else {
        report.runs.push(row);
      }
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  release();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
