// Headless Chrome by default (FLAME_HEADED=1 for a window), normal studio entry point, fixed grid and adaptive rendering (C21 sampler).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { RENDER_PROFILE_IDS } from '../../src/core/renderProfiles.ts';
import { acquireCampaignLock } from './flame-server-guard.mjs';
import { installStudioSampler, summarizeStudio } from './studio-measurement.mjs';

const port = Number(process.argv[2]), out = process.argv[3];
assert.ok(Number.isInteger(port) && port >= 5200 && port <= 65535 && out, 'Usage: studio-profile-campaign.mjs <port Portly> <dossier>');
await mkdir(out, { recursive: true });
const report = { commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  host: os.cpus()[0].model, cores: os.cpus().length, memoryGiB: os.totalmem() / 2 ** 30, runs: [] };
const release = await acquireCampaignLock('Profils du studio');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: process.env.FLAME_HEADED !== '1', // C83: no window unless FLAME_HEADED=1 is asked
    args: [
    '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0', '--window-size=1280,900',
  ] });
  report.browser = browser.version();
  report.headless = process.env.FLAME_HEADED !== '1';
  for (const preset of ['bois', 'brasier']) for (const profile of RENDER_PROFILE_IDS) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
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
      await page.goto(base + '/?measure=1&tier=M&preset=' + preset);
      await page.bringToFront();
      await page.waitForFunction(() => window.__FLAME_CORE__?.isRunning && document.querySelector('.studio')?.dataset.phase === 'ready',
        null, { timeout: 120000 });
      const meta = await page.evaluate(() => {
        const c = window.__FLAME_CORE__, backend = c.renderer?.backend;
        const tsl = c.constructor.name === 'FlameCore' && backend?.isWebGPUBackend && backend.device;
        return { engine: c.engineId ?? (tsl ? 'tsl' : null), profile: c.renderProfile, preset: c.presetId, tier: c.gridTier, dims: c.solverForTools.grid.dims,
          viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, backend: backend?.isWebGPUBackend ? 'WebGPU' : null,
          adapter: backend?.device?.adapterInfo?.description, visibility: document.visibilityState };
      });
      assert.deepEqual([meta.preset, meta.profile, meta.engine, meta.tier, meta.visibility],
        [preset, profile, profile === 'approx' ? 'approx' : 'tsl', 'M', 'visible']);
      if (profile !== 'approx') assert.equal(meta.backend, 'WebGPU');
      assert.ok(await page.evaluate(installStudioSampler));
      const loadBefore = os.loadavg();
      const raw = await page.evaluate(async () => {
        window.__C21_MEASURE__.begin({ warmupMs: 5000, measureMs: 15000 });
        return window.__C21_MEASURE__.result();
      });
      const summary = summarizeStudio(raw);
      const row = { ...meta, loadBefore, loadAfter: os.loadavg(), ...summary, errors };
      report.runs.push(row);
      await writeFile(join(out, preset + '-' + profile + '.json'), JSON.stringify(raw));
      console.log(preset, profile, JSON.stringify(summary.statistics), summary.invalidReasons);
      assert.deepEqual(errors, []);
      assert.ok(summary.valid, summary.invalidReasons.join(', '));
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  release();
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
