// C15: explicit startup observations, cold profile then same-page warm reload.
// Start the dedicated server with Portly. No volume readback or extra GPU context.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: {
  'base-url': { type: 'string', default: 'http://localhost:5215' },
  out: { type: 'string' },
  presets: { type: 'string', default: 'bois' },
  pages: { type: 'string', default: 'core,studio' },
  baseline: { type: 'boolean', default: false },
  'reduced-motion': { type: 'boolean', default: false },
} });
const out = resolve(values.out ?? `artifacts/refonte/C15/startup-${Date.now()}`);
await mkdir(out, { recursive: true });
const report = { method: 'c15-decoded-preview-two-raf-v1', startedAt: new Date().toISOString(),
  baseline: values.baseline, sharedMachine: true, viewport: { width: 1280, height: 900 },
  cacheProtocol: 'New Chromium profile/process per route/recipe; warm = same-page reload. OS/driver/Vite caches retained.',
  visibilityProtocol: 'Headed, native background throttling, bringToFront; visibility events retained.',
  timingProtocol: 'Navigation start to decoded atlas + two rAF (paint opportunity), then explicit screenshot. CPU phase wall durations, no GPU timestamps.',
  reducedMotion: values['reduced-motion'], cases: [], errors: [] };
let context;
try {
  for (const route of values.pages.split(',')) for (const preset of values.presets.split(',')) {
    assert.ok(['core', 'studio'].includes(route));
    assert.ok(['bougie', 'bois', 'torche', 'brasier', 'lance', 'fumee'].includes(preset));
    const profile = await mkdtemp(join(out, '.profile-'));
    try {
      context = await chromium.launchPersistentContext(profile, {
        headless: false, viewport: report.viewport, deviceScaleFactor: 1,
        reducedMotion: values['reduced-motion'] ? 'reduce' : 'no-preference',
        args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--window-position=0,0'],
        ignoreDefaultArgs: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
      });
      report.browser ??= context.browser().version();
      await context.addInitScript(() => {
        window.c15 = { errors: [], visibility: [{ at: performance.now(), state: document.visibilityState }], devices: 0, peak: 0 };
        document.addEventListener('visibilitychange', () => window.c15.visibility.push({ at: performance.now(), state: document.visibilityState }));
        addEventListener('error', (event) => window.c15.errors.push(event.message));
        addEventListener('unhandledrejection', (event) => window.c15.errors.push(String(event.reason)));
        const request = GPUAdapter.prototype.requestDevice;
        GPUAdapter.prototype.requestDevice = async function (...args) {
          const device = await request.apply(this, args);
          window.c15.peak = Math.max(window.c15.peak, ++window.c15.devices);
          const destroy = device.destroy.bind(device);
          let disposed = false;
          device.destroy = () => { if (!disposed) { disposed = true; window.c15.devices--; } destroy(); };
          return device;
        };
      });
      const page = context.pages()[0];
      page.setDefaultTimeout(60_000);
      for (const cache of ['cold', 'warm']) {
        const entry = { route, preset, tier: 'M', cache, errors: [] };
        report.cases.push(entry);
        const onError = (error) => entry.errors.push(error.message);
        page.on('pageerror', onError);
        const url = new URL(route === 'core' ? '/core.html' : '/', values['base-url']);
        url.search = new URLSearchParams({ preset, tier: 'M' });
        console.log(`[C15] ${route}/${preset}/${cache}`);
        await page.bringToFront();
        if (cache === 'cold') await page.goto(url.href, { waitUntil: 'domcontentloaded' });
        else await page.reload({ waitUntil: 'domcontentloaded' });
        if (!values.baseline) {
          await page.waitForFunction(() => performance.getEntriesByName('flame-preview:first-visible').length || window.c15.errors.length,
            null, { polling: 50 });
          assert.deepEqual(entry.errors, []);
          entry.preview = await page.evaluate(() => {
            const preview = document.querySelector('[data-flame-preview]');
            const image = preview?.querySelector('img');
            return { atMs: performance.getEntriesByName('flame-preview:first-visible')[0]?.startTime,
              preset: preview?.dataset.preset, decoded: image?.complete && image.naturalWidth === 2048,
              animationState: image?.getAnimations()[0]?.playState, visibility: document.visibilityState };
          });
          assert.equal(entry.preview.preset, preset);
          assert.equal(entry.preview.decoded, true);
          assert.equal(entry.preview.visibility, 'visible');
          assert.ok(entry.preview.atMs < 2000, `Aperçu à ${entry.preview.atMs} ms (cible < 2000).`);
          assert.equal(entry.preview.animationState, values['reduced-motion'] ? 'paused' : 'running');
          await page.screenshot({ path: join(out, `${route}-${preset}-${cache}-preview.png`) });
        }
        await page.waitForFunction(() => window.__FLAME_CORE__ || window.c15.errors.length,
          null, { polling: 50 });
        assert.deepEqual(entry.errors, []);
        await page.waitForFunction((route) => route === 'studio'
          ? document.querySelector('.studio')?.dataset.phase === 'ready'
          : document.getElementById('preview')?.hidden, route, { polling: 50 });
        entry.ready = await page.evaluate(() => ({ atMs: performance.now(),
          phases: { ...window.__FLAME_CORE__.startupTimings },
          measures: performance.getEntriesByType('measure').filter((e) => e.name.startsWith('flame-core:')).map((e) => e.toJSON()),
          visibility: window.c15.visibility, peakDevices: window.c15.peak, errors: window.c15.errors }));
        assert.equal(entry.ready.peakDevices, 1);
        assert.deepEqual(entry.ready.errors, []);
        assert.ok(entry.ready.visibility.every((e) => e.state === 'visible'));
        if (!values.baseline) {
          await page.waitForFunction(() => document.querySelector('[data-flame-preview]')?.dataset.state === 'hidden', null, { polling: 50 });
          entry.liveMs = await page.evaluate(() => performance.getEntriesByName('flame-preview:simulation-visible')[0]?.startTime);
          await page.screenshot({ path: join(out, `${route}-${preset}-${cache}-live.png`) });
        }
        page.off('pageerror', onError);
        await writeFile(join(out, 'startup.json'), JSON.stringify(report, null, 2) + '\n');
        console.log(`[C15] aperçu ${entry.preview?.atMs ?? 'absent'} ms ; prêt ${entry.ready.atMs.toFixed(1)} ms`);
      }
    } finally {
      await context?.close(); context = undefined;
      await rm(profile, { recursive: true, force: true });
    }
  }
} catch (error) {
  report.errors.push(error.stack ?? String(error)); process.exitCode = 1;
} finally {
  await context?.close();
  report.finishedAt = new Date().toISOString();
  await writeFile(join(out, 'startup.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ out, cases: report.cases.length, errors: report.errors }, null, 2));
