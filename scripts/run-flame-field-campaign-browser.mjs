#!/usr/bin/env node
/** Explicit, sequential GPU phases against a server managed separately by Portly. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { canonicalJson, fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
import { FLAME_FIELD_CAMPAIGN_METHOD, FLAME_FIELD_CAMPAIGN_PHASES, evaluateFlameFieldCampaign } from './lib/flame-field-campaign.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function argument(name, fallback) {
  const index = process.argv.indexOf('--' + name);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error('Missing --' + name + ' value');
  return value;
}
const baseUrl = new URL(argument('url', 'http://127.0.0.1:5199'));
if (!['127.0.0.1', 'localhost', '[::1]'].includes(baseUrl.hostname)) throw new Error('Local development server required');
const stamp = new Date().toISOString().replaceAll(':', '-');
const outDir = resolve(argument('out', join(root, 'output/playwright/flame-field', stamp)));
const headless = process.argv.includes('--headless');

async function fingerprint() {
  const runtime = await fingerprintRuntimeSource(root);
  const paths = [
    'scripts/run-flame-field-campaign-browser.mjs', 'scripts/lib/flame-field-campaign.mjs',
    'scripts/fixtures/flame-field-gpu.html', 'scripts/fixtures/flame-field-probes.mjs',
    'scripts/fixtures/flame-domain-probes.mjs', 'scripts/fixtures/flame-shape-campaign.mjs',
    'scripts/fixtures/flame-calibration-probes.mjs',
    'scripts/fixtures/flame-optical-probes.mjs',
    'scripts/fixtures/flame-reconstruction-probes.mjs',
  ];
  const files = [];
  for (const path of paths) files.push({ path, sha256: sha256(await readFile(join(root, path))) });
  return { method: 'local-runtime-and-flame-fixtures-sha256-v1', value: sha256(canonicalJson({ runtime, files })), runtime, files };
}

await mkdir(outDir, { recursive: true });
const report = {
  schemaVersion: 1, method: FLAME_FIELD_CAMPAIGN_METHOD, startedAt: new Date().toISOString(),
  sourceBefore: await fingerprint(), sourceAfter: null, phases: [], errors: [],
  interpretation: {
    developmentSourcesOnly: true, desktopBuildAttested: false, perFrameReadback: false,
    fullFramePerformanceMeasured: false, windowsNvidiaGateSatisfied: false,
    timing: 'CPU encoding and queue completion wall time; not isolated GPU timestamps or FPS',
  },
};
let browser;
let context;
try {
  browser = await chromium.launch({ channel: 'chrome', headless,
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-features=TranslateUI'] });
  report.browser = { version: browser.version(), channel: 'chrome', headless };
  // One isolated page/device at a time. No application tabs or user scene are touched.
  for (const phase of FLAME_FIELD_CAMPAIGN_PHASES) {
    console.log('[flame-field-campaign] ' + phase.name);
    context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = [];
    const consoleLines = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('crash', () => errors.push('Renderer crashed'));
    page.on('console', message => {
      if (consoleLines.length < 100) consoleLines.push({ type: message.type(), text: message.text().slice(0, 1000), location: message.location() });
      if (message.type() === 'error') errors.push(message.text().slice(0, 1000));
    });
    const entry = { name: phase.name, errors, console: consoleLines, cleanup: null };
    report.phases.push(entry);
    try {
      entry.url = new URL('scripts/fixtures/flame-field-gpu.html' + phase.query, baseUrl).href;
      await page.goto(entry.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.waitForFunction(() => Boolean(window.flameCampaign), null, { timeout: 90_000 });
      entry.environment = await page.evaluate(() => ({
        userAgent: navigator.userAgent, secureContext: window.isSecureContext,
        capabilities: window.flameCampaign.runtime.capabilities,
      }));
      if (entry.environment.capabilities.adapterIsFallback !== false) throw new Error('Hardware WebGPU adapter unconfirmed');
      let timer;
      try {
        entry.report = await Promise.race([
          page.evaluate(async action => {
            if (action === 'field') return window.runFlameFieldProbes();
            if (action === 'bounds') return window.runFlameDomainProbes();
            const button = document.getElementById(action === 'shapes' ? 'shape-parity' : 'domain-matrix');
            button.click();
            while (button.disabled) await new Promise(done => setTimeout(done, 100));
            return JSON.parse(document.getElementById('report').textContent);
          }, phase.action),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Explicit phase timed out')), 180_000); }),
        ]);
      } finally { clearTimeout(timer); }
      errors.push(...await page.evaluate(() => window.flameCampaign.errors));
      await page.screenshot({ path: join(outDir, phase.name + '.png') });
    } finally {
      try {
        entry.cleanup = await page.evaluate(() => {
          const c = window.flameCampaign;
          if (!c) throw new Error('No initialized fixture to dispose');
          const options = c.engine.setFlameOptions({ enabled: false, activeBox: false });
          try { c.engine.dispose(); }
          finally { c.runtime.device.destroy(); }
          return { rollback: options.enabled === false && options.activeBox === false, disposed: c.engine.disposed === true };
        });
      } catch (error) { errors.push('Cleanup: ' + error.message); }
      await context.close();
      context = null;
      await writeFile(join(outDir, phase.name + '.json'), JSON.stringify(entry, null, 2) + '\n');
    }
    if (errors.length || entry.report?.result === 'FAIL') throw new Error('Failed phase: ' + phase.name);
  }
} catch (error) {
  report.errors.push(error.message);
} finally {
  try { if (context) await context.close(); if (browser) await browser.close(); }
  catch (error) { report.errors.push('Browser cleanup: ' + error.message); }
  try { report.sourceAfter = await fingerprint(); }
  catch (error) { report.errors.push('Final source fingerprint: ' + error.message); }
  report.completedAt = new Date().toISOString();
  report.outcome = evaluateFlameFieldCampaign(report);
  await writeFile(join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log('[flame-field-campaign] ' + JSON.stringify(report.outcome));
console.log('[flame-field-campaign] ' + join(outDir, 'report.json'));
process.exitCode = report.outcome.status === 'pass' ? 0 : report.outcome.status === 'no-go' ? 2 : 1;
