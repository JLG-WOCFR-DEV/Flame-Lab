#!/usr/bin/env node
/** Explicit readbacks at fixed simulated checkpoints, against a Portly-managed server. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { canonicalJson, fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
import { FLAME_CALIBRATION_METHOD, FLAME_CALIBRATION_KINDS, FLAME_CALIBRATION_VARIANTS,
  FLAME_CALIBRATION_CHECKPOINTS, evaluateFlameCalibration } from './lib/flame-calibration-campaign.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function argument(name, fallback) {
  const index = process.argv.indexOf('--' + name);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error('Missing --' + name + ' value');
  return value;
}
const baseUrl = new URL(argument('url', 'http://127.0.0.1:5199'));
if (!['localhost', '127.0.0.1', '[::1]'].includes(baseUrl.hostname)) throw new Error('Local server required');
const outDir = resolve(argument('out', join(root, 'output/playwright/flame-calibration', new Date().toISOString().replaceAll(':', '-'))));
const headless = process.argv.includes('--headless');
async function fingerprint() {
  const runtime = await fingerprintRuntimeSource(root);
  const paths = ['scripts/run-flame-calibration-browser.mjs', 'scripts/lib/flame-calibration-campaign.mjs',
    'scripts/fixtures/flame-field-gpu.html', 'scripts/fixtures/flame-calibration-probes.mjs',
    'scripts/fixtures/flame-shape-campaign.mjs', 'scripts/fixtures/flame-domain-probes.mjs',
    'scripts/fixtures/flame-field-probes.mjs', 'scripts/fixtures/flame-optical-probes.mjs',
    'scripts/fixtures/flame-reconstruction-probes.mjs'];
  const files = [];
  for (const path of paths) files.push({ path, sha256: sha256(await readFile(join(root, path))) });
  return { method: 'local-runtime-and-calibration-fixtures-sha256-v1',
    value: sha256(canonicalJson({ runtime, files })), runtime, files };
}
await mkdir(outDir, { recursive: true });
const report = { schemaVersion: 1, method: FLAME_CALIBRATION_METHOD, startedAt: new Date().toISOString(),
  sourceBefore: await fingerprint(), sourceAfter: null, cases: [], errors: [],
  interpretation: { developmentSourcesOnly: true, desktopBuildAttested: false, perFrameReadback: false,
    timing: 'CPU encoding and queue completion wall time after 12 warmup substeps and reset, excluding captures; not isolated GPU time or FPS',
    visualAcceptance: 'human review required', windowsNvidiaGateSatisfied: false,
    rawFields: 'little-endian decoded Float32, gzip archive, SHA-256 over uncompressed bytes' } };
let browser, context;
try {
  browser = await chromium.launch({ channel: 'chrome', headless,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'] });
  report.browser = { version: browser.version(), channel: 'chrome', headless };
  for (const kind of FLAME_CALIBRATION_KINDS) {
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const item = { kind, records: [], errors: [], cleanup: null };
    report.cases.push(item);
    page.on('pageerror', error => item.errors.push(error.message));
    page.on('crash', () => item.errors.push('Renderer crashed'));
    page.on('console', message => { if (message.type() === 'error') item.errors.push(message.text().slice(0, 1000)); });
    try {
      item.url = new URL('scripts/fixtures/flame-field-gpu.html', baseUrl).href;
      await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.waitForFunction(() => Boolean(window.flameCampaign), null, { timeout: 90_000 });
      const environment = await page.evaluate(() => ({ userAgent: navigator.userAgent, secureContext: isSecureContext,
        capabilities: window.flameCampaign.runtime.capabilities, grid: window.flameCampaign.grid }));
      item.environment = environment; item.grid = environment.grid;
      if (environment.capabilities.adapterIsFallback !== false) throw new Error('Hardware WebGPU adapter unconfirmed');
      for (const variant of FLAME_CALIBRATION_VARIANTS) {
        console.log('[flame-calibration] ' + kind + '/' + variant);
        await page.evaluate(async ({ kind, variant }) => window.prepareFlameCalibration(kind, variant), { kind, variant });
        await page.evaluate(() => window.advanceFlameCalibration(12));
        await page.evaluate(async ({ kind, variant }) => window.prepareFlameCalibration(kind, variant), { kind, variant });
        for (const step of FLAME_CALIBRATION_CHECKPOINTS) {
          await page.evaluate(step => window.advanceFlameCalibration(step), step);
          const record = await page.evaluate(() => window.captureFlameCalibration());
          const prefix = kind + '-' + variant + '-' + step.toString().padStart(3, '0');
          record.fields = {};
          for (const field of ['dye', 'flame']) {
            const bytes = Buffer.from(record.raw[field], 'base64');
            if (bytes.byteLength !== item.grid.reduce((a, b) => a * b, 1) * 4 * (field === 'dye' ? 4 : 1))
              throw new Error('Truncated ' + field + ' capture');
            const file = prefix + '-' + field + '.f32.gz';
            const compressed = gzipSync(bytes);
            await writeFile(join(outDir, file), compressed);
            record.fields[field] = { file, bytes: bytes.byteLength, sha256: sha256(bytes),
              archiveBytes: compressed.byteLength, archiveSha256: sha256(compressed) };
          }
          delete record.raw;
          const file = prefix + '.png';
          // Capture only the real engine canvas, with the same pixel dimensions throughout.
          const bytes = await page.locator('#volume').screenshot({ path: join(outDir, file) });
          record.image = { file, sha256: sha256(bytes) };
          item.records.push(record);
          await writeFile(join(outDir, kind + '.json'), JSON.stringify(item, null, 2) + '\n');
          if (record.stats.invalid > 0 || item.errors.length) throw new Error('Invalid checkpoint: ' + prefix);
        }
      }
      item.errors.push(...await page.evaluate(() => window.flameCampaign.errors));
    } finally {
      try {
        item.cleanup = await page.evaluate(() => {
          const c = window.flameCampaign;
          if (!c) throw new Error('No initialized fixture');
          const options = c.engine.setFlameOptions({ enabled: false, activeBox: false });
          try { c.engine.dispose(); } finally { c.runtime.device.destroy(); }
          return { rollback: options.enabled === false && options.activeBox === false, disposed: c.engine.disposed === true };
        });
      } catch (error) { item.errors.push('Cleanup: ' + error.message); }
      await context.close(); context = null;
      await writeFile(join(outDir, kind + '.json'), JSON.stringify(item, null, 2) + '\n');
    }
    if (item.errors.length) throw new Error('Failed fixture: ' + kind);
  }
} catch (error) { report.errors.push(error.message); }
finally {
  try { if (context) await context.close(); if (browser) await browser.close(); }
  catch (error) { report.errors.push('Browser cleanup: ' + error.message); }
  try { report.sourceAfter = await fingerprint(); }
  catch (error) { report.errors.push('Final source fingerprint: ' + error.message); }
  report.completedAt = new Date().toISOString();
  report.outcome = evaluateFlameCalibration(report);
  await writeFile(join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log('[flame-calibration] ' + JSON.stringify(report.outcome));
console.log('[flame-calibration] ' + join(outDir, 'report.json'));
process.exitCode = report.outcome.status === 'pass' ? 0 : 1;
