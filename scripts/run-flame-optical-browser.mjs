#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { canonicalJson, fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
import { FLAME_OPTICAL_CAMPAIGN_METHOD, evaluateFlameOpticalCampaign } from './lib/flame-optical-campaign.mjs';
import { evaluateFlameReconstructionCampaign } from './lib/flame-reconstruction-campaign.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function argument(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return fallback;
  if (!process.argv[i + 1] || process.argv[i + 1].startsWith('--')) throw new Error('Missing --' + name);
  return process.argv[i + 1];
}
const base = new URL(argument('url', 'http://127.0.0.1:5199'));
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) throw new Error('Local server required');
const out = resolve(argument('out', join(root, 'output/playwright/flame-optics', new Date().toISOString().replaceAll(':', '-'))));
const reconstruction = argument('reconstruction', 'linear');
if (!['linear', 'quadratic'].includes(reconstruction)) throw new Error('Invalid reconstruction');
const compareReconstruction = process.argv.includes('--compare-reconstruction');
await mkdir(out, { recursive: true });
async function fingerprint() {
  const runtime = await fingerprintRuntimeSource(root), files = [];
  for (const path of ['scripts/run-flame-optical-browser.mjs', 'scripts/lib/flame-optical-campaign.mjs',
    'scripts/fixtures/flame-field-gpu.html', 'scripts/fixtures/flame-optical-probes.mjs',
    'scripts/fixtures/flame-calibration-probes.mjs', 'scripts/fixtures/flame-shape-campaign.mjs',
    'scripts/fixtures/flame-field-probes.mjs', 'scripts/fixtures/flame-domain-probes.mjs',
    'scripts/fixtures/flame-reconstruction-probes.mjs', 'scripts/lib/flame-reconstruction-campaign.mjs'])
    files.push({ path, sha256: sha256(await readFile(join(root, path))) });
  return { value: sha256(canonicalJson({ runtime, files })), runtime, files };
}
const report = { schemaVersion: 1, method: FLAME_OPTICAL_CAMPAIGN_METHOD, startedAt: new Date().toISOString(),
  sourceBefore: await fingerprint(), shapes: [], synthetic: {}, errors: [], cleanup: null,
  interpretation: { developmentSourcesOnly: true, desktopBuildAttested: false, perFrameReadback: false,
    windowsNvidiaGateSatisfied: false, physicalCalibration: false, fullFramePerformanceMeasured: false,
    reconstruction, compareReconstruction, renderTiming: 'Held-field complete renderer, one rAF tick per frame, GPU timestamp windows resolved explicitly after 30 frames; not running-app FPS' } };
let browser, context, page;
async function capture(name) {
  const record = await page.evaluate(async () => ({ ...await window.flameOptics.capture(),
    camera: window.flameCampaign.engine.getCameraPose() }));
  const file = name + '.png', bytes = await page.locator('#volume').screenshot({ path: join(out, file) });
  record.image = { file, sha256: sha256(bytes) };
  // Decode the received artifact; a presented WebGPU canvas can have discarded
  // its back buffer by the time a separate 2D canvas tries to inspect it.
  const { width, height, data } = utilsBundle.PNG.sync.read(bytes);
  let sum = 0, centerSum = 0, centerCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    const value = (data[i] + data[i + 1] + data[i + 2]) / 3;
    sum += value;
    const x = i / 4 % width, y = Math.floor(i / 4 / width);
    if (Math.abs(x - width / 2) < 16 && Math.abs(y - height / 2) < 16) { centerSum += value; centerCount++; }
  }
  Object.assign(record, { width, height, rgbaSha256: sha256(data), mean: sum / (width * height), centerMean: centerSum / centerCount });
  return record;
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: process.argv.includes('--headless'),
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'] });
  context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('crash', () => report.errors.push('Renderer crashed'));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text().slice(0, 1500)); });
  await page.goto(new URL('scripts/fixtures/flame-field-gpu.html', base).href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.flameCampaign && window.flameOptics), null, { timeout: 90_000 });
  report.environment = await page.evaluate(() => ({ userAgent: navigator.userAgent,
    capabilities: window.flameCampaign.runtime.capabilities, grid: window.flameCampaign.grid }));
  report.browser = browser.version();
  if (report.environment.capabilities.adapterIsFallback !== false) throw new Error('Hardware adapter unconfirmed');
  report.integrals = await page.evaluate(() => window.flameOptics.integrals());
  if (compareReconstruction) report.reconstructionProbes = await page.evaluate(() => window.flameReconstruction.probes());
  await page.evaluate(reconstruction => window.flameCampaign.engine.setFlameRenderOptions({ reconstruction }), reconstruction);
  for (const kind of ['torch', 'jet']) {
    console.log('[flame-optics] ' + kind);
    await page.evaluate(kind => window.flameOptics.prepare(kind), kind);
    const item = { kind, fieldsBefore: await page.evaluate(() => window.flameOptics.hashes()), records: [] };
    report.shapes.push(item);
    // Capture a real snapshot without lifetime channels, as the app currently does.
    await page.evaluate(async () => { window.opticalSnapshot = await window.flameCampaign.engine.captureFieldSnapshot(); });
    for (const [phase, enabled] of [['off-before', false], ['on', true], ['off-after', false]]) {
      await page.evaluate(enabled => window.flameCampaign.engine.setFlameRenderOptions({ enabled }), enabled);
      item.records.push({ phase, ...await capture(kind + '-' + phase) });
    }
    if (compareReconstruction) {
      item.comparisonImages = [];
      for (const mode of ['linear', 'quadratic']) {
        await page.evaluate(reconstruction => window.flameCampaign.engine.setFlameRenderOptions({ enabled: true, reconstruction }), mode);
        item.comparisonImages.push({ mode, ...await capture(kind + '-comparison-' + mode) });
      }
      item.renderBenchmark = await page.evaluate(() => window.flameReconstruction.benchmark());
      await page.evaluate(reconstruction => window.flameCampaign.engine.setFlameRenderOptions({ enabled: false, reconstruction }), reconstruction);
    }
    item.fieldsAfter = await page.evaluate(() => window.flameOptics.hashes());
    await page.evaluate(async () => {
      const e = window.flameCampaign.engine;
      e.setFlameRenderOptions({ enabled: true });
      await e.restoreFieldSnapshot(window.opticalSnapshot, 'stretch');
      delete window.opticalSnapshot;
    });
    item.records.push({ phase: 'restored-on', ...await capture(kind + '-restored-on') });
    await page.evaluate(() => window.flameCampaign.engine.setFlameRenderOptions({ enabled: false }));
    item.records.push({ phase: 'restored-off', ...await capture(kind + '-restored-off') });
  }
  console.log('[flame-optics] synthetic occupancy and emission');
  await page.evaluate(() => window.flameOptics.synthetic('absorption'));
  report.synthetic.absorption = [];
  for (const opacity of [0, 0.2, 0.5]) {
    await page.evaluate(opacity => window.flameOptics.seed(1, opacity), opacity);
    report.synthetic.absorption.push({ opacity, ...await capture('absorption-' + opacity) });
  }
  await page.evaluate(() => window.flameOptics.synthetic('emission'));
  report.synthetic.emission = [];
  for (const life of [0, 1]) {
    await page.evaluate(life => window.flameOptics.seed(life), life);
    report.synthetic.emission.push({ life, ...await capture('emission-' + life) });
  }
  if (compareReconstruction) report.fullSupportRenderBenchmark = await page.evaluate(() => window.flameReconstruction.benchmark());
  report.synthetic.resetOpticalActive = await page.evaluate(() => {
    const e = window.flameCampaign.engine; e.reset(); return e.uFlameOpticalActive.value;
  });
  report.errors.push(...await page.evaluate(() => window.flameCampaign.errors));
} catch (error) { report.errors.push(error.message); }
finally {
  try {
    if (page) report.cleanup = await page.evaluate(() => {
      const c = window.flameCampaign;
      if (!c) throw new Error('No initialized fixture');
      const render = c.engine.setFlameRenderOptions({ enabled: false });
      const field = c.engine.setFlameOptions({ enabled: false, activeBox: false });
      try { c.engine.dispose(); } finally { c.runtime.device.destroy(); }
      return { rollback: !render.enabled && !field.enabled && !field.activeBox, disposed: c.engine.disposed === true };
    });
  } catch (error) { report.errors.push('Cleanup: ' + error.message); }
  try { if (context) await context.close(); if (browser) await browser.close(); }
  catch (error) { report.errors.push('Browser cleanup: ' + error.message); }
  report.sourceAfter = await fingerprint(); report.completedAt = new Date().toISOString();
  report.outcome = evaluateFlameOpticalCampaign(report);
  if (compareReconstruction) report.reconstructionOutcome = evaluateFlameReconstructionCampaign(report);
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log('[flame-optics] ' + JSON.stringify(report.outcome));
console.log('[flame-optics] ' + join(out, 'report.json'));
if (compareReconstruction) console.log('[flame-reconstruction] ' + JSON.stringify(report.reconstructionOutcome));
process.exitCode = report.outcome.status !== 'pass' || report.reconstructionOutcome?.status === 'fail' ? 1
  : report.reconstructionOutcome?.status === 'no-go' ? 2 : 0;
