#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const out = resolve('artifacts/plan-codex-2026-10-16/1.3');
await mkdir(out, { recursive: true });
const report = { method: 'welcome-excluded-browser-baseline-autorun-v1', errors: [], windowsQualification: false };
let browser, page;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => report.errors.push(error.message));
  await page.goto('http://127.0.0.1:5199/legacy.html?flameBaseline=quick&quality=safe&iterations=1&warmup=0.5&soak=1&preserveFields=0',
    { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => window.__FLAME_LAB_BASELINE_ERROR__
    || window.__FLAME_LAB_TEST_API__?.getState().baselineReport, null, { timeout: 180_000 });
  report.autorunError = await page.evaluate(() => window.__FLAME_LAB_BASELINE_ERROR__ ?? null);
  assert.equal(report.autorunError, null);
  await page.waitForFunction(() => !window.__FLAME_LAB_TEST_API__.getState().baselineBusy);
  report.baseline = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getState().baselineReport);
  report.restoredEmitters = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getState().emitterScene.emitters.map(e => e.model.name));
  assert.equal(report.baseline.restoration.succeeded, true);
  assert.deepEqual(report.baseline.errors, []);
  assert.deepEqual(report.baseline.runtimeIssues, []);
  assert.deepEqual(report.restoredEmitters, ['Flamme au sol']);
  assert.equal(await page.locator('.volume-welcome').count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('flame-lab-welcome-seen-v1')), null);
  assert.deepEqual(report.errors, []);
  await page.screenshot({ path: join(out, 'baseline-default-restored.png') });
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
  await page?.screenshot({ path: join(out, 'baseline-failure.png') }).catch(() => {});
} finally {
  await browser?.close();
  await writeFile(join(out, 'baseline-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ result: report.result, outcome: report.baseline?.outcome,
  restored: report.restoredEmitters, failure: report.failure, out }));
