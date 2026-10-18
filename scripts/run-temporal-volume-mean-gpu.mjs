import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const out = 'artifacts/plan-codex-2026-10-16/2.1/numeric'; await mkdir(out, { recursive: true });
const report = { errors: [] }; let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
  await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');
  await page.waitForFunction(() => window.flameCampaign, null, { timeout: 120_000 });
  report.probe = await page.evaluate(async () => {
    const c = window.flameCampaign;
    try { return await (await import('/scripts/fixtures/temporal-volume-mean-probes.mjs')).probeTemporalVolumeMean(c); }
    finally { c.engine.dispose(); await c.engine.waitForPendingGpuTiming(5000); c.runtime.device.destroy(); }
  });
  assert.deepEqual(report.errors, []); report.result = 'PASS';
} catch (error) { report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1; }
finally { await browser?.close(); await writeFile(`${out}/report.json`, JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify(report));
