#!/usr/bin/env node
// Explicit local QA: isolated browser storage + simulated low-memory signal.
// No GPU field snapshots, no performance or physical qualification.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';

const out = resolve('artifacts/plan-codex-2026-10-16/1.1');
await mkdir(out, { recursive: true });
const report = { method: 'explicit-quality-vs-memory-fallback-v1',
  signal: 'navigator.deviceMemory = 1 (simulated)', checks: [], errors: [], performanceBaseline: false };
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 1, configurable: true });
    if (!sessionStorage.getItem('quality-preference-fixture')) {
      localStorage.setItem('flame-lab-volume-quality-v1', 'low');
      localStorage.removeItem('flame-lab-volume-quality-source-v1');
      sessionStorage.setItem('quality-preference-fixture', '1');
    }
  });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));
  page.setDefaultTimeout(120_000);
  const ready = quality => page.waitForFunction(expected => {
    const state = window.__FLAME_LAB_TEST_API__?.getState();
    return state?.status.phase === 'ready' && state?.quality === expected;
  }, quality, { timeout: 120_000 });
  const preference = () => page.evaluate(() => ({
    quality: localStorage.getItem('flame-lab-volume-quality-v1'),
    source: localStorage.getItem('flame-lab-volume-quality-source-v1'),
  }));
  await page.goto('http://127.0.0.1:5199/legacy.html?flameCampaign=quality-preference-qa', { waitUntil: 'domcontentloaded' });
  await ready('low');
  const skip = page.getByRole('button', { name: 'Passer', exact: true });
  if (await skip.count()) await skip.click();
  const retry = page.getByRole('button', { name: 'Essayer Fluide', exact: true });
  await retry.waitFor({ state: 'visible' });
  assert.deepEqual(await preference(), { quality: 'low', source: null });
  report.checks.push('legacy low ignored; actual memory heuristic falls back without writing provenance');
  await page.screenshot({ path: join(out, 'automatic-fallback.png') });
  await retry.click();
  await ready('safe');
  assert.equal(await retry.count(), 0);
  assert.deepEqual(await preference(), { quality: 'safe', source: 'user' });
  report.checks.push('retry reaches Fluide despite simulated memory signal and persists explicit choice');
  await page.screenshot({ path: join(out, 'explicit-fluide.png') });
  await page.getByLabel('Qualité du volume 3D', { exact: true }).selectOption('low');
  await ready('low');
  assert.deepEqual(await preference(), { quality: 'low', source: 'user' });
  await page.reload(); await ready('low');
  assert.equal(await retry.count(), 0);
  report.checks.push('explicit Économe survives reload without automatic-fallback notice');
  report.health = await page.evaluate(() => window.__FLAME_LAB_TEST_API__.getRuntimeHealth());
  assert.deepEqual(report.errors, []);
  report.result = 'PASS';
} catch (error) {
  report.result = 'FAIL'; report.failure = error.stack ?? String(error); process.exitCode = 1;
} finally {
  await browser?.close();
  await writeFile(join(out, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ result: report.result, checks: report.checks, failure: report.failure, out }));
